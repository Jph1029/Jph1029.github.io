'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const D = window.TREE_DATA;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (n, d = 0) => n.toLocaleString('zh-TW', { maximumFractionDigits: d, minimumFractionDigits: d });

/* ---------- 資料 ---------- */
const H_MAX = 35, GIRTH_MAX = 800; // 超出視為登錄異常

// 樹形分類：只決定 3D 外觀。依序比對，第一個符合者勝出，可依專業判斷調整。
const FORM_RULES = [
  ['dead', /枯木/],
  ['palm', /椰|棕櫚|海棗|蒲葵|旅人蕉|林投|白鳥蕉/],
  ['round', /竹柏|羅漢松|垂榕/],
  ['cone', /松|杉|柏|木麻黃|肖楠/],
  ['tier', /欖仁|木棉|黑板樹/],
  ['broad', /榕|菩提樹|鳳凰木|茄苳|樟|盾柱木|橡膠樹|紫檀|合歡/],
  ['round', /./],
];
// 冠幅 / 樹高：示意用，資料中沒有冠幅
const CROWN = { palm: .5, cone: .36, tier: .62, broad: .85, round: .58 };
const formOf = D.species.map(s => FORM_RULES.find(r => r[1].test(s))[0]);

const trees = D.rows.map(([x, y, h, girth, sp, pl, park, daan, co2], i) => {
  const hOk = h > 0 && h <= H_MAX, gOk = girth > 0 && girth <= GIRTH_MAX;
  const dbh = gOk ? girth / Math.PI : null; // cm
  const H = hOk ? h : 10;
  const form = formOf[sp];
  return {
    pos: [x, y], h, hOk, gOk, girth, dbh, sp, pl, park, co2, form, H,
    area: daan ? '大安區' : '萬華區',
    carbon: hOk && gOk ? D.k[sp] * (dbh / 100) ** 2 * .79 * h : null,
    w: form === 'dead' ? 0 : Math.max(1.6, Math.min(18, H * CROWN[form])),
    r: (dbh ?? 15) / 200,
    rnd: (i * 0.618034) % 1,
  };
});

/* ---------- 程序化樹形（單位高度 1，底部在 z=0） ---------- */
function meshFrom(tris, shade) {
  const P = [], N = [], C = [];
  for (const t of tris) {
    const [a, b, c] = t, u = b.map((v, i) => v - a[i]), v = c.map((q, i) => q - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    for (const p of t) { P.push(...p); N.push(n[0] / l, n[1] / l, n[2] / l); const s = shade(p[2]); C.push(s, s, s); }
  }
  const at = (a, size) => ({ value: new Float32Array(a), size });
  return { topology: 'triangle-list', attributes: { positions: at(P, 3), normals: at(N, 3), colors: at(C, 3), texCoords: at(new Array(P.length / 3 * 2).fill(0), 2) } };
}
// 迴轉體：profile = [[半徑, z], …] 由下往上；wob 讓輪廓不規則
function lathe(profile, seg, wob = 0, seed = 1) {
  const pt = (j, i) => {
    const [r, z] = profile[j], a = (i % seg) / seg * 2 * Math.PI + j * .35;
    const n = 1 + wob * Math.sin((i % seg) * 2.4 * seed + j * 1.9);
    return [r * n * Math.cos(a), r * n * Math.sin(a), z];
  };
  const T = [];
  for (let j = 0; j < profile.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = pt(j, i), b = pt(j, i + 1), c = pt(j + 1, i + 1), d = pt(j + 1, i);
    if (profile[j][0] > 0) T.push([a, b, c]);
    if (profile[j + 1][0] > 0) T.push([a, c, d]);
  }
  return T;
}
const ball = (x, y, z, r, rz, seed) => lathe([[0, -1], [.75, -.66], [1, 0], [.72, .66], [0, 1]], 7, .1, seed)
  .map(t => t.map(p => [p[0] * r + x, p[1] * r + y, p[2] * rz + z]));
const dim = (z0, z1) => z => .62 + .38 * Math.max(0, Math.min(1, (z - z0) / (z1 - z0))); // 樹冠下緣較暗

const CROWN_MESH = {
  broad: meshFrom([...ball(0, 0, .68, .36, .31, 1), ...ball(.26, .06, .6, .24, .22, 2), ...ball(-.2, .22, .58, .25, .22, 3), ...ball(-.12, -.27, .6, .23, .21, 4)], dim(.38, .85)),
  round: meshFrom([...ball(0, 0, .6, .42, .3, 1), ...ball(.12, -.08, .78, .3, .22, 2)], dim(.3, .85)),
  cone: meshFrom(lathe([[0, .14], [.5, .18], [.3, .44], [.38, .45], [.2, .7], [.25, .71], [0, 1]], 8, .07), dim(.12, .8)),
  tier: meshFrom([[.3, .5], [.52, .42], [.7, .31], [.87, .19]].flatMap(([z, r], k) => lathe([[0, z], [r, z + .02], [r * .5, z + .1], [0, z + .15]], 8, .12, k + 1)), dim(.25, .9)),
  palm: meshFrom(Array.from({ length: 9 }, (_, i) => {
    const a = i / 9 * 2 * Math.PI, at = (r, z, o) => [r * Math.cos(a) - o * Math.sin(a), r * Math.sin(a) + o * Math.cos(a), z];
    const c = [0, 0, .9], l = at(.26, .97, .075), r = at(.26, .97, -.075), m = at(.26, 1, 0), e = at(.5, .78, 0);
    return [[c, m, l], [c, r, m], [m, e, l], [m, r, e], [c, l, r], [l, e, r]];
  }).flat(), dim(.75, 1)),
};
const TRUNK_MESH = meshFrom(lathe([[1.25, 0], [1, .12], [.6, 1]], 6), () => 1);
const TRUNK_H = { palm: .92, cone: .5, tier: .88, broad: .55, round: .5, dead: .85 };

/* ---------- 顏色 ---------- */
const RAMP = [[205, 226, 160], [139, 196, 128], [72, 156, 103], [30, 109, 82], [10, 60, 57]];
const GREY = [176, 182, 178];
const NATURAL = { broad: [62, 128, 78], round: [96, 154, 84], cone: [44, 104, 88], tier: [128, 172, 84], palm: [112, 158, 92] };
const CLASSES = {
  height: { get: t => t.hOk ? t.h : null, cuts: [6, 9, 12, 16], unit: '公尺', d: 0 },
  dbh: { get: t => t.dbh, cuts: [15, 30, 45, 60], unit: '公分', d: 0 },
  carbon: { get: t => t.carbon, cuts: [.03, .1, .25, .6], unit: '公噸（推定）', d: 2 },
};
function colorOf(t) {
  if (S.color === 'natural') { const j = .86 + t.rnd * .28; return NATURAL[t.form].map(v => Math.min(255, v * j)); }
  const c = CLASSES[S.color], v = c.get(t);
  return v == null ? GREY : RAMP[c.cuts.filter(q => v >= q).length];
}

/* ---------- 狀態與圖層 ---------- */
const START = '大安區'; // 開啟頁面時的預設範圍
const S = { area: START, metric: 'total', color: 'natural', hMin: 0, hMax: H_MAX, species: new Set(), near: true, picked: null };
const anim = { grow: calm ? 1 : 0, rise: calm ? 1 : 0 };
const NEAR_ZOOM = 14.6;
let shown = [], byForm = {}, map, overlay, orbiting = false;

const inArea = t => t.area === S.area;
const passSource = t => t.park ? $('#srcPark').checked : $('#srcStreet').checked;
const passHeight = t => (S.hMin === 0 && S.hMax === H_MAX) || (t.hOk && t.h >= S.hMin && t.h <= S.hMax);
const passSpecies = t => !S.species.size || S.species.has(t.sp);

function drawTrees() {
  if (!overlay) return;
  if (S.area === 'city') return overlay.setProps({ layers: [] });
  const { SimpleMeshLayer, ScatterplotLayer } = deck;
  const common = {
    pickable: true, autoHighlight: true, highlightColor: [217, 72, 28, 130],
    getPosition: t => t.pos, sizeScale: Math.max(anim.grow, .001),
    material: { ambient: .62, diffuse: .55, shininess: 8, specularColor: [20, 25, 20] },
  };
  const layers = S.near ? [
    new SimpleMeshLayer({ ...common, id: 'trunk', data: shown, mesh: TRUNK_MESH, getColor: [124, 98, 76], getScale: t => [t.r, t.r, t.H * TRUNK_H[t.form]] }),
    ...Object.keys(CROWN_MESH).map(f => new SimpleMeshLayer({
      ...common, id: 'crown-' + f, data: byForm[f] || [], mesh: CROWN_MESH[f],
      getColor: colorOf, getOrientation: t => [0, t.rnd * 360, 0], getScale: t => [t.w, t.w, t.H],
      updateTriggers: { getColor: S.color },
    })),
  ] : [new ScatterplotLayer({
    id: 'dots', data: shown, pickable: true, getPosition: t => t.pos, getRadius: t => t.w / 2, radiusMinPixels: 1.6,
    getFillColor: t => t.form === 'dead' ? GREY : colorOf(t), updateTriggers: { getFillColor: S.color },
  })];
  if (S.picked) {
    const t = S.picked;
    if (S.near && CROWN_MESH[t.form]) layers.push(new SimpleMeshLayer({
      ...common, pickable: false, id: 'picked', data: [t], mesh: CROWN_MESH[t.form], getColor: [235, 96, 48],
      getOrientation: [0, t.rnd * 360, 0], getScale: [t.w * 1.04, t.w * 1.04, t.H * 1.02],
    }));
    layers.push(new ScatterplotLayer({ // 圓環永遠畫在最上層，被建物遮住時仍找得到
      id: 'ring', data: [t], getPosition: d => d.pos, getRadius: Math.max(t.w * .62, 2), radiusMinPixels: 7,
      filled: false, stroked: true, getLineColor: [217, 72, 28], lineWidthUnits: 'pixels', getLineWidth: 3, parameters: { depthCompare: 'always' },
    }));
  }
  overlay.setProps({ layers });
}

function grow() {
  gsap.killTweensOf(anim, 'grow');
  if (calm) { anim.grow = 1; return drawTrees(); }
  anim.grow = 0;
  gsap.to(anim, { grow: 1, duration: 1.6, ease: 'back.out(1.3)', onUpdate: drawTrees });
}

function refresh() {
  const base = trees.filter(t => inArea(t) && passSource(t));
  shown = base.filter(t => passHeight(t) && passSpecies(t));
  byForm = Object.groupBy ? Object.groupBy(shown, t => t.form) : shown.reduce((o, t) => ((o[t.form] ??= []).push(t), o), {});
  if (S.picked && !shown.includes(S.picked)) pick(null);
  drawTrees();
  renderStats();
  renderHist(base.filter(passSpecies));
  renderSpecies(base.filter(passHeight));
}

/* ---------- 面板 ---------- */
const median = a => a.length ? a.sort((x, y) => x - y)[a.length >> 1] : null;
const press = (sel, btn) => $$(sel + ' button').forEach(b => b.setAttribute('aria-pressed', b === btn));

function renderStats() {
  const el = $('#stats');
  el.textContent = '';
  const big = document.createElement('strong');
  big.textContent = `${fmt(shown.length)} 棵`;
  const kinds = new Set(shown.map(t => t.sp)).size, h = median(shown.filter(t => t.hOk).map(t => t.h));
  const c = shown.filter(t => t.carbon != null), sum = c.reduce((s, t) => s + t.carbon, 0);
  el.append(big, shown.length
    ? `${kinds} 種，樹高中位數 ${h == null ? '無資料' : fmt(h, 1) + ' 公尺'}。碳量重算約 ${fmt(sum)} 公噸（推定，${fmt(c.length)} 棵可計算）。`
    : '沒有符合條件的樹。放寬樹高範圍，或清除樹種選取。');
}

function renderHist(list) {
  const bins = new Array(H_MAX).fill(0);
  list.forEach(t => { if (t.hOk) bins[Math.min(H_MAX - 1, Math.floor(t.h))]++; });
  const top = Math.max(...bins, 1);
  $('#hist svg').innerHTML = bins.map((n, i) => {
    const h = n ? Math.max(1, n / top * 60) : 0, on = i + 1 > S.hMin && i < S.hMax;
    return `<rect x="${i * 10 + .75}" y="${64 - h}" width="8.5" height="${h}" fill="${on ? '#2d6a4f' : '#c9dccd'}"/>`;
  }).join('');
  $('#hLabel').textContent = `${S.hMin} 至 ${S.hMax} 公尺`;
}

function renderSpecies(list) {
  const n = new Map();
  list.forEach(t => n.set(t.sp, (n.get(t.sp) || 0) + 1));
  const q = $('#q').value.trim().replace(/台/g, '臺');
  const rows = [...n].sort((a, b) => b[1] - a[1]), top = rows[0]?.[1] || 1;
  const ul = $('#species');
  ul.textContent = '';
  for (const [sp, c] of rows.filter(r => D.species[r[0]].includes(q))) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.sp = sp;
    b.style.setProperty('--w', c / top * 100 + '%');
    b.setAttribute('aria-pressed', S.species.has(sp));
    b.append(D.species[sp], Object.assign(document.createElement('span'), { textContent: fmt(c) }));
    ul.append(Object.assign(document.createElement('li'), {}));
    ul.lastChild.append(b);
  }
  if (!ul.children.length) ul.textContent = '這個範圍沒有符合的樹種。';
  $('#clearSp').hidden = !S.species.size;
}

function renderLegend() {
  const c = CLASSES[S.color], el = $('#legend');
  if (!c) { el.textContent = '依樹形配色，不代表數值。'; return; }
  const lab = ['<' + c.cuts[0], ...c.cuts.map((v, i) => i < 3 ? `${v}–${c.cuts[i + 1]}` : '≥' + v)];
  el.innerHTML = `<div class="ramp">${RAMP.map((r, i) => `<span style="--c:rgb(${r})">${lab[i].replace('<', '&lt;')}</span>`).join('')}</div>單位：${c.unit}。灰色表示無法計算。`;
}

function renderRanking() {
  const f = D.districts.features.map(x => x.properties), val = p => S.metric === 'total' ? p.street + p.park : p[S.metric];
  const top = Math.max(...f.map(val));
  const ol = $('#ranking');
  ol.textContent = '';
  f.sort((a, b) => val(b) - val(a)).forEach(p => {
    const li = document.createElement('li'), b = document.createElement('button'), has = p.name === '大安區' || p.name === '萬華區';
    b.type = 'button';
    if (has) b.className = 'has';
    b.style.setProperty('--w', val(p) / top * 100 + '%');
    b.append(p.name, Object.assign(document.createElement('span'), { textContent: fmt(val(p)) }));
    b.onclick = () => has ? setArea(p.name) : focusDistrict(p.name);
    li.append(b);
    ol.append(li);
  });
}

/* ---------- 樹籤 ---------- */
function pick(t) {
  S.picked = t;
  const tag = $('#tag');
  tag.hidden = !t;
  if (t) {
    tag.querySelector('h2').textContent = D.species[t.sp];
    tag.querySelector('.where').textContent = `${t.area} ${D.places[t.pl]}，${t.park ? '公園樹' : '行道樹'}`;
    const rows = [
      ['樹高', t.h > 0 ? `${fmt(t.h, 1)} 公尺` : '無紀錄'],
      ['胸圍', t.girth > 0 ? `${fmt(t.girth, 1)} 公分` : '無紀錄'],
      ['胸徑（胸圍÷π）', t.dbh ? `${fmt(t.dbh, 1)} 公分` : '無法計算'],
      ['碳量重算（推定）', t.carbon != null ? `${fmt(t.carbon, 3)} 公噸` : '無法計算'],
      ['原圖台碳匯值', t.co2 != null ? String(t.co2) : '無'],
    ];
    const dl = tag.querySelector('dl');
    dl.textContent = '';
    rows.forEach(([a, b]) => dl.append(Object.assign(document.createElement('dt'), { textContent: a }), Object.assign(document.createElement('dd'), { textContent: b })));
    const bad = [!t.hOk && '樹高', !t.gOk && '胸圍'].filter(Boolean);
    const flag = tag.querySelector('.flag');
    flag.hidden = !bad.length;
    flag.textContent = `${bad.join('、')}紀錄異常，模型以示意尺寸顯示。`;
    $('#onlyThis').textContent = `只看${D.species[t.sp]}`;
    $('#onlyThis').hidden = S.species.size === 1 && S.species.has(t.sp);
    drawFigure(t, tag.querySelector('svg'));
  }
  drawTrees();
}

// 樹與 1.7 m 行人的等比例對照
function drawFigure(t, svg) {
  const k = 112 / Math.max(t.H, 6), g = 122, h = t.H * k, w = t.w * k, r = Math.max(1.2, t.r * k), c = 100;
  const fill = t.form === 'dead' ? 'none' : `rgb(${colorOf(t).map(Math.round)})`;
  const crown = {
    cone: `<path d="M${c} ${g - h}L${c + w / 2} ${g - h * .16}H${c - w / 2}Z"/>`,
    palm: [-1, -.55, .55, 1].map(d => `<path d="M${c} ${g - h * .92}q${d * w * .3} ${-h * .1} ${d * w * .5} ${h * .12}q${-d * w * .25} ${-h * .1} ${-d * w * .5} ${-h * .12}"/>`).join(''),
    tier: [[.3, .5], [.52, .42], [.7, .31], [.87, .19]].map(([z, q]) => `<ellipse cx="${c}" cy="${g - h * (z + .06)}" rx="${w * q}" ry="${h * .07}"/>`).join(''),
  }[t.form] ?? `<ellipse cx="${c}" cy="${g - h * .66}" rx="${w / 2}" ry="${h * .34}"/>`;
  const p = 1.7 * k, px = Math.min(225, c + w / 2 + 24);
  svg.setAttribute('aria-label', `樹高 ${t.H} 公尺，與 1.7 公尺行人的等比例對照`);
  svg.innerHTML = `<path d="M0 ${g}H240" stroke="#8fae99"/><rect x="${c - r}" y="${g - h * TRUNK_H[t.form]}" width="${r * 2}" height="${h * TRUNK_H[t.form]}" fill="#7c624c"/><g fill="${fill}">${crown}</g>
    <g fill="#17352a"><circle cx="${px}" cy="${g - p * .9}" r="${p * .1}"/><rect x="${px - p * .13}" y="${g - p * .78}" width="${p * .26}" height="${p * .78}" rx="${p * .1}"/></g>`;
}

/* ---------- 鏡頭 ---------- */
const mobile = () => innerWidth <= 720;
const pad = () => mobile() ? { left: 0, top: 0, right: 0, bottom: innerHeight * .4 } : { left: 320, top: 0, right: 0, bottom: 0 };
function go(o) { stopOrbit(); map[calm ? 'jumpTo' : 'flyTo']({ padding: pad(), duration: 3200, essential: false, ...o }); }

const SPOTS = {
  '大安區': ['大安森林公園', '仁愛路三段', '敦化南路二段', '辛亥路一段', '敦安公園'],
  '萬華區': ['青年公園', '艋舺公園', '艋舺大道', '環河南路三段', '糖廍文化園區'],
};
function spotCenter(name, area) {
  const i = D.places.indexOf(name), l = trees.filter(t => t.pl === i && t.area === area);
  return [median(l.map(t => t.pos[0])), median(l.map(t => t.pos[1]))];
}
const spotView = (name, area) => ({ center: spotCenter(name, area), zoom: 16.5, pitch: 64, bearing: /[路道]/.test(name) ? 72 : -24 });
const visit = (name, area) => go(spotView(name, area));

function focusDistrict(name) {
  const f = D.districts.features.find(x => x.properties.name === name), r = f.geometry.coordinates[0];
  go({ center: [0, 1].map(i => r.reduce((s, p) => s + p[i], 0) / r.length), zoom: 11.8, pitch: 55, bearing: -12, duration: 1600 });
}
const CITY = { center: [121.56, 25.075], zoom: mobile() ? 9.5 : 10.7, pitch: 52, bearing: -12 };

function setArea(area) {
  S.area = area;
  S.species.clear();
  $('#q').value = '';
  pick(null);
  press('#areas', $(`#areas [data-area="${area}"]`));
  const city = area === 'city';
  $('#cityView').hidden = !city;
  $('#treeView').hidden = $('#views').hidden = city;
  map.setLayoutProperty('prisms', 'visibility', city ? 'visible' : 'none');
  map.setFilter('border', ['==', ['get', 'name'], city ? '' : area]);
  if (city) {
    drawTrees();
    if (!calm) gsap.fromTo(anim, { rise: 0 }, { rise: 1, duration: 1.8, ease: 'power3.out', onUpdate: drawPrisms });
    return go(CITY);
  }
  $('#spots').replaceChildren(...SPOTS[area].map(n => Object.assign(document.createElement('button'), { type: 'button', textContent: n, onclick: () => visit(n, area) })));
  refresh();
  visit(SPOTS[area][0], area);
}

function stopOrbit() { orbiting = false; $('#orbit').setAttribute('aria-pressed', false); }
function orbit() { if (!orbiting) return; map.setBearing(map.getBearing() + .12); requestAnimationFrame(orbit); }

/* ---------- 行政區柱體 ---------- */
function drawPrisms() {
  const v = S.metric === 'total' ? ['+', ['get', 'street'], ['get', 'park']] : ['get', S.metric];
  map.setPaintProperty('prisms', 'fill-extrusion-height', ['*', v, .15 * anim.rise]);
  map.setPaintProperty('prisms', 'fill-extrusion-color', ['interpolate', ['linear'], v, 600, 'rgb(205,226,160)', 6000, 'rgb(139,196,128)', 11000, 'rgb(72,156,103)', 22000, 'rgb(30,109,82)']);
}

/* ---------- 底圖白模化 ---------- */
function restyle() {
  const set = (id, k, v) => map.getLayer(id) && map.setPaintProperty(id, k, v);
  for (const l of map.getStyle().layers) {
    const sl = l['source-layer'];
    if (l.type === 'background') set(l.id, 'background-color', '#e6f2e6');
    else if (sl === 'water' && l.type === 'fill') set(l.id, 'fill-color', '#bcd8de');
    else if (sl === 'waterway' && l.type === 'line') set(l.id, 'line-color', '#bcd8de');
    else if (sl === 'park' || sl === 'landcover') set(l.id, 'fill-color', '#d3e8d2');
    else if (sl === 'landuse') set(l.id, 'fill-color', '#e6f2e6');
    else if (sl === 'building' || /shield/.test(l.id)) map.setLayoutProperty(l.id, 'visibility', 'none');
    else if (l.type === 'symbol') {
      map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:zh-Hant'], ['get', 'name']]);
      set(l.id, 'text-color', '#4d6b5e');
      set(l.id, 'text-halo-color', '#f4faf4');
    }
  }
}

window.gsap?.ticker.lagSmoothing(0); // 掉幀時動畫仍依實際時間完成

/* ---------- 啟動 ---------- */
function notice(msg) { $('#notice').textContent = msg; $('#notice').hidden = !msg; }

function start() {
  renderRanking();
  refresh(); // 底圖載入前先顯示面板數字
  map = new maplibregl.Map({
    container: 'map', style: 'https://tiles.openfreemap.org/styles/positron', ...spotView(SPOTS[START][0], START),
    maxPitch: 82, minZoom: 9, maxZoom: 20, canvasContextAttributes: { antialias: true }, attributionControl: { compact: true },
  });
  map.setPadding(pad());
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl(), 'bottom-left');
  const slow = setTimeout(() => notice('底圖載入較慢。請確認網路連線，或重新整理頁面。'), 15000);

  notice('正在載入底圖');
  map.once('style.load', () => {
    clearTimeout(slow);
    notice('');
    restyle();
    map.setLight({ anchor: 'map', position: [1.2, 220, 40], color: '#ffffff', intensity: .16 });
    map.addLayer({
      id: 'bldg3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
      filter: ['!=', ['get', 'hide_3d'], true],
      paint: { 'fill-extrusion-color': '#ffffff', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 1 },
    });
    map.addSource('districts', { type: 'geojson', data: D.districts });
    map.addLayer({ id: 'border', type: 'line', source: 'districts', filter: ['==', ['get', 'name'], ''], paint: { 'line-color': '#2d6a4f', 'line-width': 2, 'line-dasharray': [3, 2] } });
    map.addLayer({ id: 'prisms', type: 'fill-extrusion', source: 'districts', paint: { 'fill-extrusion-opacity': .92 } });
    drawPrisms();

    overlay = new deck.MapboxOverlay({
      interleaved: true, layers: [],
      effects: [new deck.LightingEffect({
        ambient: new deck.AmbientLight({ color: [255, 255, 255], intensity: 1.05 }),
        sun: new deck.DirectionalLight({ color: [255, 248, 230], intensity: .95, direction: [2, 3, -4] }),
      })],
      getTooltip: ({ object: t }) => t && t.pos && { text: `${D.species[t.sp]}　${t.hOk ? fmt(t.h, 1) + ' 公尺' : '樹高異常'}`, style: { background: '#17352a', color: '#fff', padding: '5px 10px', borderRadius: '3px', fontSize: '14px' } },
      onClick: ({ object }) => { if (S.area !== 'city') pick(object && object.pos ? object : null); },
    });
    map.addControl(overlay);

    const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false });
    map.on('mousemove', 'prisms', e => {
      const p = e.features[0].properties, has = p.name === '大安區' || p.name === '萬華區';
      map.getCanvas().style.cursor = has ? 'pointer' : '';
      tip.setLngLat(e.lngLat).setText(`${p.name}：行道樹 ${fmt(p.street)}，公園樹 ${fmt(p.park)}。${has ? '點一下看每棵樹' : '只有總數'}`).addTo(map);
    });
    map.on('mouseleave', 'prisms', () => { tip.remove(); map.getCanvas().style.cursor = ''; });
    map.on('click', 'prisms', e => {
      const n = e.features[0].properties.name;
      if (n === '大安區' || n === '萬華區') { tip.remove(); setArea(n); }
    });
    map.on('zoom', () => {
      const near = map.getZoom() >= NEAR_ZOOM;
      if (near === S.near) return;
      S.near = near;
      near ? grow() : drawTrees();
    });
    ['mousedown', 'touchstart', 'wheel'].forEach(e => map.on(e, stopOrbit));
    if (mobile()) map.once('idle', () => $('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')); // 圖資標示收成 (i) 按鈕
    bind();
    setArea(START);
    grow();
  });
}

function bind() {
  $$('#areas button').forEach(b => b.onclick = () => setArea(b.dataset.area));
  $$('#metric button').forEach(b => b.onclick = () => { S.metric = b.dataset.m; press('#metric', b); drawPrisms(); renderRanking(); });
  $$('#colors button').forEach(b => b.onclick = () => { S.color = b.dataset.c; press('#colors', b); renderLegend(); pick(S.picked); });
  ['#srcStreet', '#srcPark'].forEach(s => $(s).onchange = refresh);
  $('#bldg').onchange = e => map.setLayoutProperty('bldg3d', 'visibility', e.target.checked ? 'visible' : 'none');
  $('#hMin').oninput = e => { S.hMin = Math.min(+e.target.value, S.hMax - 1); e.target.value = S.hMin; refresh(); };
  $('#hMax').oninput = e => { S.hMax = Math.max(+e.target.value, S.hMin + 1); e.target.value = S.hMax; refresh(); };
  $('#q').oninput = refresh;
  $('#species').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    const sp = +b.dataset.sp;
    S.species.delete(sp) || S.species.add(sp);
    const y = $('#species').scrollTop;
    refresh();
    $('#species').scrollTop = y;
    $(`#species [data-sp="${sp}"]`)?.focus({ preventScroll: true });
  };
  $('#clearSp').onclick = () => { S.species.clear(); refresh(); };
  $('#onlyThis').onclick = () => { S.species = new Set([S.picked.sp]); refresh(); pick(S.picked); };
  $('#closeTag').onclick = () => pick(null);
  const VIEW = { top: { pitch: 0, zoom: 16 }, tilt: { pitch: 62, zoom: 16.5 }, walk: { pitch: 80, zoom: 19.2 } };
  $$('#views [data-v]').forEach(b => b.onclick = () => go({ ...VIEW[b.dataset.v], center: S.picked ? S.picked.pos : map.getCenter(), duration: 1800 }));
  $('#orbit').onclick = () => { orbiting = !orbiting; $('#orbit').setAttribute('aria-pressed', orbiting); orbit(); };
  $('#fold').onclick = () => { const f = $('#panel').classList.toggle('folded'); $('#fold').setAttribute('aria-expanded', !f); $('#fold').textContent = f ? '展開面板' : '收合面板'; };
  addEventListener('keydown', e => { if (e.key === 'Escape') pick(null); });
  renderLegend();
}

if (!window.maplibregl || !window.deck || !window.gsap) notice('3D 元件沒有載入。請確認網路連線後重新整理。');
else if (!D) notice('找不到 tree3d-data.js。請先執行 python3 build_tree3d.py。');
else try { start(); } catch (e) { console.error(e); notice('這個瀏覽器無法啟用 WebGL2，請改用新版 Chrome、Edge、Firefox 或 Safari。'); }
