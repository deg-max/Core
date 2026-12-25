import model from './model-data.js';
import { createMap } from './map.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const SEASONS = {
  winter: ['Winter', 'Dec-Mar'], spring: ['Spring', 'Apr-Jun'], summer: ['Summer', 'Jul-Aug'],
  rut: ['Rut', 'Sept'], hunt: ['Hunting season', 'Oct-Nov'],
};
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  map: svg('<path d="M3 6l6-2.5 6 2.5 6-2.5v14L15 20l-6-2.5L3 20zM9 3.5v14M15 6v14"/>'),
  best: svg('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>'),
  log: svg('<path d="M5 3h11l3 3v15H5zM9 9h6M9 13h6M9 17h3"/>'),
  about: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500M12 7.600v.1"/>'),
  fit: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  locate: svg('<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
};
const KINDS = { elk: 'Saw elk', sign: 'Fresh sign', none: 'Looked, no elk' };

/* ---------- model grid ---------- */
async function loadGrid() {
  const r = await fetch('grid.bin');
  if (!r.ok) throw new Error('The land data did not download.');
  if (!window.DecompressionStream) throw new Error('This phone’s browser is too old. It needs iOS 16.4 or newer.');
  const raw = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const n = model.rows * model.cols, grid = {};
  [...model.layers, ...model.facts].forEach((name, i) => { grid[name] = raw.subarray(i * n, (i + 1) * n); });
  return grid;
}
const U = model.cell / 10;                                     // cell size in map units
const X0 = (model.west - 447000) / 10, Y0 = (5092700 - model.north) / 10;
const cellAt = (x, y) => {
  const c = Math.floor((x - X0) / U), r = Math.floor((y - Y0) / U);
  return c < 0 || r < 0 || c >= model.cols || r >= model.rows ? -1 : r * model.cols + c;
};
const spotXY = s => [X0 + (s.c + .5) * U, Y0 + (s.r + .5) * U];

// Map units <-> latitude/longitude: UTM zone 10 north, good to about a metre here.
const A = 6378137, F = 1 / 298.257222101, K0 = .9996, LON0 = -123 * Math.PI / 180, E2 = F * (2 - F), EP = E2 / (1 - E2);
const arc = p => A * ((1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256) * p - (3 * E2 / 8 + 3 * E2 ** 2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * p)
  + (15 * E2 ** 2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * p) - (35 * E2 ** 3 / 3072) * Math.sin(6 * p));
function toMap(lat, lon) {
  const p = lat * Math.PI / 180, s = Math.sin(p), c = Math.cos(p), t = Math.tan(p) ** 2, cc = EP * c * c;
  const n = A / Math.sqrt(1 - E2 * s * s), a = c * (lon * Math.PI / 180 - LON0);
  const e = 500000 + K0 * n * (a + (1 - t + cc) * a ** 3 / 6 + (5 - 18 * t + t * t + 72 * cc - 58 * EP) * a ** 5 / 120);
  const no = K0 * (arc(p) + n * Math.tan(p) * (a * a / 2 + (5 - t + 9 * cc + 4 * cc * cc) * a ** 4 / 24));
  return [(e - 447000) / 10, (5092700 - no) / 10];
}
function toLatLon(x, y) { // a few steps of correction are enough at this size
  let lat = 45.9, lon = -123.55;
  for (let i = 0; i < 6; i++) {
    const [px, py] = toMap(lat, lon);
    lat += (py - y) * 10 / 111150;
    lon += (x - px) * 10 / (111320 * Math.cos(lat * Math.PI / 180));
  }
  return [lat, lon];
}

/* ---------- state ---------- */
const now = new Date(), month = now.getMonth() + 1;
let season = month === 12 || month <= 3 ? 'winter' : month <= 6 ? 'spring' : month <= 8 ? 'summer' : month === 9 ? 'rut' : 'hunt';
let time = now.getHours() >= 9 && now.getHours() < 16 ? 'rest' : 'feed';
let picked = null, me = null, log = [], plot = model.plots[0].id;
try { const p = localStorage.getItem('elk-plot'); if (model.plots.some(q => q.id === p)) plot = p; } catch { /* use the first */ }
try { log = JSON.parse(localStorage.getItem('elk-log')) || []; } catch { /* start empty */ }
const saveLog = () => { try { localStorage.setItem('elk-log', JSON.stringify(log)); return true; } catch { toast('This phone would not save that.'); return false; } };
const key = () => `${season}-${time}`;
const thePlot = () => model.plots.find(q => q.id === plot);
const spots = () => model.spots[plot][key()];
const milesIn = m => `${(m / 1609.34).toFixed(1)} miles`;

/* ---------- heat layer ---------- */
const FINE = 3, heat = document.createElement('canvas');
heat.width = model.cols * FINE;
heat.height = model.rows * FINE;
// One hue, dark to bright, so brighter always means more likely.
const BANDS = [[60, 190, 98, 8, 105], [80, 236, 140, 20, 140], [90, 255, 190, 50, 172], [95, 255, 240, 150, 215]];
function paint(grid) {
  const src = grid[key()], w = heat.width, h = heat.height, ctx = heat.getContext('2d'), img = ctx.createImageData(w, h), d = img.data;
  const at = (r, c) => src[Math.min(model.rows - 1, Math.max(0, r)) * model.cols + Math.min(model.cols - 1, Math.max(0, c))];
  for (let y = 0; y < h; y++) {
    const fy = (y + .5) / FINE - .5, r = Math.floor(fy), ty = fy - r, mr = Math.floor(y / FINE);
    for (let x = 0; x < w; x++) {
      const fx = (x + .5) / FINE - .5, c = Math.floor(fx), tx = fx - c;
      if (!at(mr, Math.floor(x / FINE))) continue; // outside the tract
      const v = (at(r, c) * (1 - tx) + at(r, c + 1) * tx) * (1 - ty) + (at(r + 1, c) * (1 - tx) + at(r + 1, c + 1) * tx) * ty;
      let b = null;
      for (const q of BANDS) if (v > q[0]) b = q;
      if (b) d.set(b.slice(1), (y * w + x) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);
}

/* ---------- words ---------- */
const yards = m => { const y = m * 1.0936; return y < 100 ? `${Math.max(10, Math.round(y / 10) * 10)} yards` : y < 880 ? `${Math.round(y / 50) * 50} yards` : `${(m / 1609.34).toFixed(1)} miles`; };
const band = v => v > 95 ? 'Very likely ground' : v > 90 ? 'Likely ground' : v > 80 ? 'Good ground' : v > 60 ? 'Fair ground' : 'Less likely ground';
const area = s => `${s.name} area`.replace('Near ', '');
const side = s => s.side === 'middle' ? 'Middle of the plot' : `${s.side[0].toUpperCase()}${s.side.slice(1)} side`;
const timeText = () => time === 'feed' ? 'feeding' : 'resting';

// Plain reasons, from the same facts the score uses. good: true helps, false hurts, null is just a fact.
function reasons(i) {
  const g = name => grid[name][i], out = [], add = (good, text) => out.push({ good, text });
  const kind = g('kind'), edge = g('edge') * 5, creek = g('creek') * 10, road = g('road') * 10, walk = g('walk') * 100, slope = g('slope'), cut = g('cutYear') ? 1970 + g('cutYear') : 0;
  if (kind === 0) return [{ good: false, text: 'Water, buildings or road' }];
  if (kind === 2) {
    const what = cut >= 2005 ? `Opening logged about ${cut}` : 'Open ground';
    if (time === 'feed') {
      add(true, `${what}, so there is feed near the ground`);
      add(edge <= 130, edge <= 130 ? `Cover is close, about ${yards(edge)} away` : `Far from cover, about ${yards(edge)}`);
      const green = g('green');
      if (['winter', 'hunt'].includes(season)) add(green > 65, green > 65 ? 'Still green in the October satellite pass' : 'Looked mostly bare in the October satellite pass');
    } else add(false, `${what}, with little cover by day`);
  } else {
    add(time === 'rest' ? true : null, `Timber with ${g('canopy')}% cover overhead${g('height') ? `, about ${Math.round(g('height') * 3.28 / 5) * 5} feet tall` : ''}`);
    add(edge <= 300, edge <= 300 ? `Feed is close, about ${yards(edge)} away` : `Deep in the timber, ${yards(edge)} from feed`);
  }
  if (['winter', 'spring', 'summer'].includes(season)) {
    if (creek <= 200) add(true, `Creek about ${yards(creek)} away`);
    else if (creek >= 600) add(false, 'No mapped creek nearby');
  }
  if (season !== 'winter') add(road >= 150 ? true : false, road >= 150 ? `Nearest road or track about ${yards(road)} away` : `Road or track close by, about ${yards(road)}`);
  if (walk < 25000) add(season === 'hunt' ? walk > 5000 ? true : walk < 2500 ? false : null : null, `Roughly ${milesIn(walk)} of walking from the nearest gate`);
  add(slope < 25 ? true : slope > 40 ? false : null, `${slope < 15 ? 'Gentle' : slope < 30 ? 'Moderate' : 'Steep'} ground (${slope}% slope), about ${(Math.round(g('elev') * 5 * 3.28084 / 50) * 50).toLocaleString()} feet up`);
  return out;
}

/* ---------- screens ---------- */
let grid, map;
const route = () => { const r = location.hash.slice(1) || 'map'; return ['map', 'best', 'log', 'about'].includes(r) ? r : 'map'; };

function render() {
  const r = route();
  $('#map-screen').hidden = r !== 'map';
  $('#page').hidden = r === 'map';
  $('#tabs').innerHTML = [['map', 'Map'], ['best', 'Best areas'], ['log', 'My log'], ['about', 'How it works']]
    .map(([id, t]) => `<a href="#${id}" ${r === id ? 'aria-current="page"' : ''}>${ICON[id]}${t}</a>`).join('');
  if (r === 'map') renderMap();
  else ({ best: pageBest, log: pageLog, about: pageAbout })[r]();
}

function renderMap() {
  $('#season').innerHTML = Object.entries(SEASONS).map(([id, [n]]) => `<option value="${id}" ${id === season ? 'selected' : ''}>${n.replace(' season', '')}</option>`).join('');
  document.querySelectorAll('#controls [data-time]').forEach(b => b.setAttribute('aria-pressed', b.dataset.time === time));
  $('#legend-title').textContent = `Where elk likely ${time === 'feed' ? 'feed' : 'rest'}, ${SEASONS[season][1]}`;
  $('#plot').innerHTML = model.plots.map(q => `<option value="${q.id}" ${q.id === plot ? 'selected' : ''}>${q.name.replace(' plot', '')}</option>`).join('');
  const pins = spots().map((s, i) => {
    const [x, y] = spotXY(s);
    return { id: `spot:${i}`, x, y, cls: `spot ${picked?.spot === i ? 'on' : ''}`, html: `<b>${i + 1}</b>`, label: `Best area ${i + 1}, ${esc(area(s))}` };
  });
  model.plots.forEach(q => q.gates.forEach((t, i) => pins.push({ id: `gate:${q.id}/${i}`, x: t.at[0], y: t.at[1], cls: 'gate', html: '<b></b>', label: t.name })));
  log.forEach(l => pins.push({ id: `log:${l.id}`, x: l.x, y: l.y, cls: `mark ${l.kind}`, html: '<b></b>', label: KINDS[l.kind] }));
  if (picked && picked.spot == null) pins.push({ x: picked.x, y: picked.y, cls: 'here', html: '<b></b>' });
  if (me) pins.push({ x: me.x, y: me.y, cls: 'me', html: '<b></b>' });
  map.pins(pins);
  renderCard();
}

function renderCard() {
  if (!picked) { $('#card').innerHTML = ''; return; }
  const i = cellAt(picked.x, picked.y), v = i < 0 ? 0 : grid[key()][i], s = picked.spot != null ? spots()[picked.spot] : null;
  if (picked.gate) {
    const t = picked.gate;
    $('#card').innerHTML = `<div class="panel"><div class="top"><h2>${t.name}</h2><button data-act="close">Close</button></div>
      <p>From the landowner’s gate map. It doesn’t say which gates are meant for walking in or where to park, so call first: 503-738-6351.</p>
      <div class="buttons"><a class="button strong" href="https://maps.apple.com/?daddr=${t.lat},${t.lon}" target="_blank" rel="noopener">Directions</a><button data-act="copy" data-text="${t.lat}, ${t.lon}">Copy location</button></div></div>`;
    return;
  }
  if (!v) { $('#card').innerHTML = '<div class="panel"><div class="top"><h2>Outside both plots</h2><button data-act="close">Close</button></div><p>The scores only cover land inside the dashed lines.</p></div>'; return; }
  const [lat, lon] = toLatLon(picked.x, picked.y), where = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  $('#card').innerHTML = `<div class="panel"><div class="top"><div><h2>${s ? `${picked.spot + 1}. ${esc(area(s))}` : band(v)}</h2>
      <p>For ${timeText()}, rated above <strong>${Math.min(99, v - 1)}%</strong> of ${s ? 'this plot' : `the ${model.plots[grid.plot[i] - 1].name}`}</p></div><button data-act="close">Close</button></div>
    <ul class="why">${reasons(i).map(r => `<li class="${r.good === true ? 'yes' : r.good === false ? 'no' : ''}">${r.text}</li>`).join('')}</ul>
    <div class="buttons"><button class="strong" data-act="add">Log a find</button><button data-act="copy" data-text="${where}">Copy location</button></div></div>`;
}

function pageBest() {
  $('#page').innerHTML = `<h1>Best areas</h1><p class="lead"><strong>${thePlot().name}</strong>, ${thePlot().acres.toLocaleString()} acres. ${SEASONS[season][0]}, ${time === 'feed' ? 'dawn, dusk and night, when elk mostly feed' : 'daytime, when elk mostly rest'}.</p>
    <div class="times wide" role="group" aria-label="Time of day"><button data-time="feed" aria-pressed="${time === 'feed'}">Dawn, dusk, night</button><button data-time="rest" aria-pressed="${time === 'rest'}">Daytime</button></div>
    ${plotSwitch()}<ol class="spots">${spots().map((s, i) => `<li><button data-spot="${i}"><b class="num">${i + 1}</b><span><strong>${esc(area(s))}</strong>
      <span>${side(s)}, about ${s.elev.toLocaleString()} feet</span><span>${time === 'feed' ? `${s.open}% open${s.cut ? `, logged about ${s.cut}` : ''}` : `${100 - s.open}% timber${s.open > 5 ? `, with feed beside it${s.cut ? ` (logged about ${s.cut})` : ''}` : ''}`}, ${s.slope < 15 ? 'gentle' : s.slope < 30 ? 'moderate' : 'steep'} ground${s.creek <= 200 ? ', creek close by' : ''}${s.walk < 25000 ? `. Roughly ${milesIn(s.walk)} on foot from a gate` : ''}</span></span></button></li>`).join('')}</ol>
    <p class="hint">Each number marks the middle of a good area, at least half a mile from the next. Elk use the whole area, not that exact spot. Change the season on the map.</p>${access()}`;
}

const plotSwitch = () => `<div class="times wide" role="group" aria-label="Plot">${model.plots.map(q => `<button data-plot="${q.id}" aria-pressed="${q.id === plot}">${q.name.replace(' plot', '')}</button>`).join('')}</div>`;
function access() {
  return plot === 'saddle' ? `<h2>Getting in</h2><ul class="plain">
      <li><strong>Everyone needs a permit, even on foot.</strong> It is free and not limited in number, from <a href="https://nncpermits.com/PermitHome.aspx" target="_blank" rel="noopener">nncpermits.com</a>. This one runs to May 31, 2027.</li>
      <li><strong>Walk, bicycle or horse only right now.</strong> No e-bikes. Some marked roads open to vehicles in fall (October 17 to November 27 in 2026).</li>
      <li>Open from 1 hour before sunrise to 1 hour after sunset. No camping or fires.</li>
      <li>Stay out of active logging and posted closures.</li>
      <li><strong>Call before you go: 503-738-6351.</strong> The permit site still shows an old 2020 fire closure notice, so ask if it is dead, and which gate to use.</li></ul>
      <p class="hint">Checked December 24, 2026. The white squares on the map are gates.</p>`
    : `<h2>Getting in</h2><p class="hint">Access here is not confirmed. This owner uses permits and leases, so check with them before going in. The free permit for the Saddle Mountain plot does not cover this one.</p>`;
}

function pageLog() {
  const elk = log.filter(l => l.kind !== 'none'), none = log.filter(l => l.kind === 'none');
  const avg = a => Math.round(a.reduce((t, l) => t + l.score, 0) / a.length);
  $('#page').innerHTML = `<h1>My log</h1>
    ${log.length ? `<p class="lead">${elk.length ? `Where you found elk or sign, the map had rated the ground above <strong>${avg(elk)}%</strong> of its plot on average.` : 'No elk or sign logged yet.'}${none.length ? ` Where you found nothing, <strong>${avg(none)}%</strong>.` : ''}</p>
      <p class="hint">${log.length < 20 ? 'That is too few to judge the map. After 20 or more, a good map scores clearly higher where you found elk.' : 'A good map scores clearly higher where you found elk than where you found nothing.'}</p>
      <ul class="entries">${[...log].reverse().map(l => `<li><button data-log="${l.id}"><i class="dot ${l.kind}"></i><span><strong>${KINDS[l.kind]}</strong><span>${new Date(l.at).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}, rated above ${l.score}%</span>${l.note ? `<span>${esc(l.note)}</span>` : ''}</span></button><button class="del" data-act="delete" data-id="${l.id}">Delete</button></li>`).join('')}</ul>`
    : '<p class="lead">Nothing logged yet. Tap a place on the map, then “Log a find”.</p><p class="hint">Log the empty places too. Comparing them with the places you find elk is the only real test of this map.</p>'}
    <p class="hint">Your log stays on this phone.</p>`;
}

function pageAbout() {
  $('#page').innerHTML = `<h1>How it works</h1>
    <p class="lead">This is a prediction of good elk ground. It does not know where any elk is right now. Nobody we found has published tracking for elk on this land.</p>
    <h2>What it looks at</h2>
    <p>The map scores about 100,000 squares, each about 33 yards across, on:</p>
    <ul class="plain"><li><strong>Food.</strong> Young clearcuts grow feed. Dense timber shades it out.</li><li><strong>Cover nearby.</strong> Elk seldom feed far from trees, mostly within about 140 yards.</li><li><strong>Slope.</strong> They favor gentler country.</li><li><strong>Creeks.</strong> Used more from winter through July.</li><li><strong>Roads.</strong> Avoided from late summer through fall, even behind locked gates, likely because people walk and bike them.</li><li><strong>Gates.</strong> In hunting season on the Saddle Mountain plot, ground near a gate is marked down.</li></ul>
    <p>Each plot is ranked on its own, so 90% means better than 90% of that plot.</p>
    <h2>Which plot is better?</h2>
    <p>On this model, the Saddle Mountain plot. In winter, 40% of it lands in the top fifth of both plots combined, against 15% of the Jewell plot. Over half of it is open feed from recent logging. That compares ground, not herds.</p>
    <p>The core is a published elk model for western Oregon and Washington. Seasonal rules come from Coast Range and other elk studies.</p>
    <h2>How far to trust it</h2>
    <ul class="plain"><li><strong>Fairly solid:</strong> feeding near young cuts, gentle ground, distance from public roads.</li>
      <li><strong>Weaker:</strong> daytime resting areas, the rut, how much to weigh each season, and the gate rule. Part of that is judgment, not measurement.</li>
      <li><strong>Not proven here.</strong> Public elk sightings score very high (98), but so does open roadside ground nearby (93). So they don’t show that the map works.</li>
      <li><strong>Missing:</strong> small seeps, sprayed brush, active logging, hunting pressure on a given day, and which gates are shut.</li></ul>
    <h2>What’s known nearby</h2>
    <ul class="plain"><li><strong>Saddle Mountain, 1978.</strong> A study of the mountain next to the Saddle Mountain plot found large herds on the steep upper slopes in summer, and called red alder forest important winter range. It is old, but it is the closest study we found. The scores don’t use it.</li>
      <li><strong>Hunting results, 2025.</strong> Across the whole Saddle Mountain unit, state estimates put success at 22% in each controlled bull rifle season and 18% in general archery.</li>
      <li><strong>Hoof disease.</strong> The state’s 2020 map shows reported cases in Clatsop County. We found nothing newer.</li></ul>
    <h2>The land right now</h2>
    <p>The picture is from October 21, 2026. Logging is mapped through 2025, plus newer cuts found by comparing satellite pictures. Of those newer cuts, 69% match a clearcut notice filed with the state.</p>
    <h2>Before you go</h2>
    <ul class="plain"><li>Both plots are private timber land with different owners and different rules. See “Getting in” under Best areas for each one.</li>
      <li>Jewell Meadows next door has a refuge closed to entry all year, including some timber company land. <strong>That boundary is not drawn here.</strong></li>
      <li>This is the Saddle Mountain unit. Rifle bull hunting is by controlled tag only, not the general Coast season. Check the current state rules.</li></ul>
    <h2>Sources</h2>
    <p class="hint">Elk model: Rowland and others 2018, Wildlife Monographs 199. Local rules: Cole 1996 (Coast Range), Storlie 2006, Smith 2022 (Starkey). Access and gates: Lewis &amp; Clark Timberlands permit site. Rules and refuge: Oregon Department of Fish and Wildlife, checked December 24, 2026. Tree cover and logging: US Forest Service, LANDFIRE, Oregon Department of Forestry. Elevation: USGS. Boundary: Clatsop County tax lots, not survey-accurate. Roads and creeks: <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>. Picture: contains modified Copernicus Sentinel data 2026. Sightings: GBIF. Saddle Mountain: Alaback and Frenkel 1978.</p>`;
}

/* ---------- actions ---------- */
let toastTimer;
function toast(text) {
  $('#toast').textContent = text;
  $('#toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 4000);
}
function setPlot(id) {
  plot = id;
  picked = null;
  try { localStorage.setItem('elk-plot', id); } catch { /* not important */ }
  map.fit(id);
  render();
}
function pick(p, move) {
  picked = p;
  if (route() !== 'map') { location.hash = 'map'; }
  render();
  if (move) map.focus(p.x, p.y, $('#controls').offsetHeight, $('#card').offsetHeight + 8);
}
const pickSpot = i => { const [x, y] = spotXY(spots()[i]); pick({ x, y, spot: i }, true); };
const sheet = $('#sheet');
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });

const acts = {
  close: () => { picked = null; render(); },
  'zoom-in': () => map.zoom(1.6), 'zoom-out': () => map.zoom(1 / 1.6), fit: () => map.fit(plot),
  locate() {
    if (!navigator.geolocation) return toast('This phone can’t share its location here.');
    toast('Finding you…');
    navigator.geolocation.getCurrentPosition(p => {
      const [x, y] = toMap(p.coords.latitude, p.coords.longitude), i = cellAt(x, y);
      if (i < 0 || !grid[key()][i]) return toast('You are outside both plots.');
      me = { x, y };
      $('#toast').classList.remove('on');
      if (p.coords.accuracy > 60) toast(`Rough location, within about ${yards(p.coords.accuracy)}.`);
      pick({ x, y }, true);
    }, e => toast(e.code === 1 ? 'Location is turned off for this page.' : 'Could not find your location.'), { enableHighAccuracy: true, timeout: 20000 });
  },
  async copy(el) {
    try { await navigator.clipboard.writeText(el.dataset.text); toast(`Copied ${el.dataset.text}`); }
    catch { toast(el.dataset.text); }
  },
  add() {
    sheet.innerHTML = `<form data-form="log"><h2>What did you find?</h2>
      <div class="choices">${Object.entries(KINDS).map(([id, t], i) => `<label><input type="radio" name="kind" value="${id}" ${i ? '' : 'checked'}><span><i class="dot ${id}"></i>${t}</span></label>`).join('')}</div>
      <label class="field">Note (optional)<textarea name="note" rows="2" maxlength="300"></textarea></label>
      <div class="buttons"><button type="button" data-act="close-sheet">Cancel</button><button class="strong">Save</button></div></form>`;
    sheet.showModal();
  },
  'close-sheet': () => sheet.close(),
  delete(el) {
    if (!confirm('Delete this entry?')) return;
    log = log.filter(l => l.id !== el.dataset.id);
    saveLog();
    render();
  },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act],[data-time],[data-spot],[data-log],[data-plot]');
  if (!el) return;
  if (el.dataset.act) acts[el.dataset.act](el);
  else if (el.dataset.time) { time = el.dataset.time; if (picked?.spot != null) picked = null; paint(grid); render(); }
  else if (el.tagName === 'BUTTON' && el.dataset.plot) setPlot(el.dataset.plot);
  else if (el.dataset.spot) pickSpot(+el.dataset.spot);
  else { const l = log.find(q => q.id === el.dataset.log); if (l) pick({ x: l.x, y: l.y }, true); }
});
$('#plot').addEventListener('change', e => setPlot(e.target.value));
$('#season').addEventListener('change', e => { season = e.target.value; if (picked?.spot != null) picked = null; paint(grid); render(); });
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.dataset.form !== 'log' || !picked) return;
  const f = new FormData(e.target), i = cellAt(picked.x, picked.y);
  log.push({ id: Date.now().toString(36), x: picked.x, y: picked.y, kind: f.get('kind'), note: f.get('note').trim(), at: Date.now(), season, time, score: Math.min(99, grid[key()][i] - 1) });
  sheet.close();
  if (saveLog()) toast('Saved to your log.');
  picked = null;
  render();
});
addEventListener('hashchange', () => { $('#page').scrollTop = 0; render(); });

/* ---------- start ---------- */
$('[data-act="fit"]').innerHTML = ICON.fit;
$('[data-act="locate"]').innerHTML = ICON.locate;
grid = await loadGrid();
paint(grid);
map = createMap($('#map'), heat, { x: X0, y: Y0, w: model.cols * U }, model.plots, {
  onTap: (x, y) => pick({ x, y }),
  onPin(id) {
    const [type, ref] = id.split(':');
    if (type === 'spot') pickSpot(+ref);
    else if (type === 'gate') {
      const [q, i] = ref.split('/'), t = model.plots.find(z => z.id === q).gates[i];
      pick({ x: t.at[0], y: t.at[1], gate: t });
    }
    else { const l = log.find(q => q.id === ref); if (l) pick({ x: l.x, y: l.y }); }
  },
});
map.fit(plot);
render();
$('#boot')?.remove();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
