"""從現有 folium 圖台 (map / park_tree_map / street_tree_map / Stree / Ptree) 抽出資料，
輸出 tree3d-data.js 供 tree3d.html 使用。

用法: python3 build_tree3d.py   （只需標準函式庫）
"""
import html, json, math, re, statistics as st
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).parent
DEC = json.JSONDecoder()


def features(name):
    s = html.unescape((HERE / f"{name}.html").read_text(encoding="utf-8"))
    m = re.search(r"geo_json_\w+_add\((?=\{)", s)
    return DEC.raw_decode(s, m.end())[0]["features"]


def simplify(pts, tol):
    """Douglas-Peucker；行政區界只用於全市尺度顯示。"""
    if len(pts) < 3:
        return pts
    (x0, y0), (x1, y1) = pts[0], pts[-1]
    L = math.hypot(x1 - x0, y1 - y0)
    def dist(p):
        if L == 0:
            return math.hypot(p[0] - x0, p[1] - y0)
        return abs((x1 - x0) * (y0 - p[1]) - (x0 - p[0]) * (y1 - y0)) / L
    i = max(range(1, len(pts) - 1), key=lambda j: dist(pts[j]))
    if dist(pts[i]) <= tol:
        return [pts[0], pts[-1]]
    return simplify(pts[: i + 1], tol)[:-1] + simplify(pts[i:], tol)


raw = [f for n in ("map", "park_tree_map", "street_tree_map") for f in features(n)]

# 原碳匯欄位 = k(樹種) x 胸徑^2 x 0.79 x 樹高，但原檔代入的「胸高直徑」其實是樹高。
# 因此先用樹高反推作者採用的樹種係數 k，網頁端再以 胸圍/pi 重算。
ks = defaultdict(list)
for f in raw:
    p = f["properties"]
    if "碳匯_CO2_kg" in p:
        assert p["胸高直徑"] == p["樹高"], "欄位已修正？請改寫係數反推方式"
        ks[p["樹種名稱"].strip()].append(p["碳匯_CO2_kg"] / ((p["樹高"] / 100) ** 2 * 0.79 * p["樹高"]))
k_by_sp = {s: round(st.median(v), 4) for s, v in ks.items()}
k_default = Counter(round(k, 3) for k in k_by_sp.values()).most_common(1)[0][0]

species, places, rows = {}, {}, []
for f in raw:
    p, (x, y) = f["properties"], f["geometry"]["coordinates"]
    park = p["來源"] == "公園樹"
    place = (p["公園名稱"] if park else p["路段位置"]) or "未註明"
    rows.append([
        round(x, 6), round(y, 6), round(p["樹高"], 1), round(p["樹胸圍"], 1),
        species.setdefault(p["樹種名稱"].strip(), len(species)),
        places.setdefault(place.strip(), len(places)),
        int(park), int(p["行政區"] == "大安區"), p.get("碳匯_CO2_kg"),
    ])
assert len(rows) == 7352 + 5674 + 13613

park_n = {f["properties"]["PTNAME"]: f["properties"]["counts"] for f in features("Ptree")}
districts = []
for f in features("Stree"):
    n = f["properties"]["PTNAME"]
    ring = [[round(a, 5) for a in pt[:2]] for pt in simplify(f["geometry"]["coordinates"][0], 8e-5)]
    districts.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
                      "properties": {"name": n.replace("臺北市", ""), "street": f["properties"]["counts"], "park": park_n[n]}})

out = {"rows": rows, "species": list(species), "places": list(places),
       "k": [k_by_sp.get(s, k_default) for s in species],
       "kKnown": [int(s in k_by_sp) for s in species],
       "districts": {"type": "FeatureCollection", "features": districts}}
dst = HERE / "tree3d-data.js"
dst.write_text("window.TREE_DATA=" + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")

# 自我檢查：用係數與樹高應能還原原始碳匯總量（證明公式反推正確）
old = sum(r[8] for r in rows if r[8] is not None)
back = sum(out["k"][r[4]] * (r[2] / 100) ** 2 * 0.79 * r[2] for r in rows if r[8] is not None)
assert abs(back - old) / old < 0.01, (back, old)
new = sum(out["k"][r[4]] * (r[3] / math.pi / 100) ** 2 * 0.79 * r[2] for r in rows if r[8] is not None and r[2] <= 35 and r[3] <= 800)
print(f"{len(rows)} 棵, {len(species)} 種 → {dst.name} {dst.stat().st_size/1e6:.2f} MB；大安區碳量 原值 {old:.1f} / 以胸圍重算 {new:.1f}；預設係數 {k_default}")
print("原值（排除樹高>35 m）", round(sum(r[8] for r in rows if r[8] is not None and r[2] <= 35 and r[3] <= 800), 1))
