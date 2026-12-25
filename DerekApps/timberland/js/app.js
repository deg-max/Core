import {
  addSighting, buildVisits, onLand, classify, permitExpired,
  cameraOffline, isLate, checkPermit, normPlate, LIMITS,
} from './core.js';
import { TRACT, CAMERAS, cameraById } from './tract.js';
import { seedState, day } from './seed.js';
import { createMap } from './map.js';
import { createSimSource } from './source-sim.js'; // swap this line for a real camera feed

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/* ---------- saved data (this phone only) ---------- */
const KEY = 'timberland-demo';
let state = load() || seedState(Date.now());
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    return s?.version === 2 ? s : null;
  } catch { return null; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { toast('This phone would not save the change.'); }
}
const now = () => Date.now() + state.clockOffset;
const visits = () => buildVisits(state.sightings, state.reviews);
const land = () => onLand(visits(), now());

/* ---------- words and icons ---------- */
function ago(t) {
  const m = Math.max(0, Math.round((now() - t) / 60e3));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h${h < 6 && m % 60 ? ` ${m % 60} min` : ''} ago`;
  return `${Math.floor(h / 24)} days ago`;
}
const agoShort = t => {
  const m = Math.max(0, Math.round((now() - t) / 60e3));
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 2880 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
};
const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayOf = t => new Date(t).toDateString() === new Date(now()).toDateString() ? 'Today'
  : new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
const when = t => `${dayOf(t)}, ${clock(t)}`;
const dateText = d => new Date(d + 'T12:00').toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
const camName = id => esc(cameraById(id)?.name || 'Unknown camera');

const svg = (body, box = 24) => `<svg viewBox="0 0 ${box} ${box}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON = {
  permit: svg('<path d="M5 12.5l4.5 4.5L19 7.5" stroke-width="3.4"/>'),
  unknown: svg('<path d="M8.2 8.6a3.9 3.9 0 1 1 5.6 3.9c-1.2.6-1.8 1.3-1.8 2.7M12 19.2v.1" stroke-width="3.2"/>'),
  foot: svg('<circle cx="13" cy="4" r="2" fill="currentColor" stroke="none"/><path d="M12.5 8.5L11 14l3 2.6L15 21M11 14l-3.5 7M12.5 8.5L8.5 10v3M12.5 8.5l2.3 2.8 2.7.6"/>'),
  camera: svg('<path d="M3 8h4l2-2.5h6L17 8h4v11H3z"/><circle cx="12" cy="13" r="3.2"/>'),
  map: svg('<path d="M3 6l6-2.5 6 2.5 6-2.5v14L15 20l-6-2.5L3 20zM9 3.5v14M15 6v14"/>'),
  land: svg('<path d="M8 3l5 8H3zM8 11v10M17 8l4 7h-8zM17 15v6"/>'),
  permits: svg('<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M7 10h6M7 14h4M15.5 14l1.3 1.3 2.4-2.8"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  fit: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
};
const PICKUP = '<path d="M14 66V48l34-3 14-19h38l9 19h39c5 0 8 3 8 8v13h-11a14 14 0 0 0-28 0H60a14 14 0 0 0-28 0z"/><path class="glass" d="M66 31h15v14H56zM86 31h11l6 14H86z"/><circle cx="46" cy="68" r="10"/><circle cx="131" cy="68" r="10"/>';
const WALKER = '<circle cx="85" cy="16" r="8"/><path d="M79 27h12l8 19-5 3-6-11-1 16 9 24-8 3-9-23-9 23-8-3 9-26-1-13-5 11-6-3z"/>';

const plateTag = p => p ? `<span class="plate">${esc(p)}</span>` : '<span class="plate none">No plate read</span>';
const titleOf = v => v.kind === 'person' ? 'Person on foot' : v.plate ? plateTag(v.plate) : 'Plate not readable';
const plainTitle = v => v.kind === 'person' ? 'Person on foot' : v.plate || 'Plate not readable';
const badge = type => `<span class="badge ${type}">${ICON[type]}</span>`;
const reviewText = r => !r ? '' : r.status === 'sent' ? `Sent to patrol ${clock(r.at)} (demo)` : `Cleared ${clock(r.at)}`;
const whoLine = (v, c) => c.permit
  ? `${esc(c.permit.holder)}${c.type === 'unknown' ? ' · permit expired' : ''}`
  : v.kind === 'person' ? 'No plate to check' : `${c.label}${v.vehicle ? ` · ${esc(v.vehicle)}` : ''}`;

/* ---------- screens ---------- */
let focusId = null;       // visit picked out on the map
let calloutNote = '';
let permitQuery = '';
let lastTab = 'map';
let shownRoute = '';

const map = createMap($('#map'), {
  onPin: id => { location.hash = `sighting/${id}`; },
  onCamera: showCamera,
  onMore: () => { location.hash = 'land'; },
});
$('[data-act="zoom-fit"]').innerHTML = ICON.fit;
$('.legend').innerHTML = `<span>${badge('permit')}Permit</span><span>${badge('unknown')}Needs a look</span><span>${badge('foot')}On foot</span>`;

const route = () => {
  const [name, id] = (location.hash.slice(1) || 'map').split('/');
  return { name, id: id && decodeURIComponent(id) };
};

function render() {
  const r = route(), isTab = ['map', 'land', 'permits', 'cameras'].includes(r.name);
  if (isTab) lastTab = r.name;
  const isMap = r.name === 'map';
  $('#map-screen').hidden = !isMap;
  $('#page').hidden = isMap;
  $('#simulate').hidden = !(isMap || r.name === 'land');
  document.body.dataset.screen = r.name;
  const here = land();
  renderTabs(here);
  if (isMap) renderMap(here);
  else ({ land: pageLand, permits: pagePermits, cameras: pageCameras, sighting: pageSighting, permit: pagePermit }[r.name] || pageLand)(r.id, here);
  if (shownRoute !== location.hash) { $('#page').scrollTop = 0; shownRoute = location.hash; }
}

const head = (title, sub = '', back = '') => {
  $('#top').innerHTML = `${back ? `<button class="back" data-act="back" aria-label="Back">${ICON.back}</button>` : ''}
    <div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>
    <button class="demo-tag" data-act="about">Demo</button>`;
};

function renderTabs(here) {
  const look = here.filter(v => classify(v, state.permits).type !== 'permit' && !v.review && !v.maybeLeft).length;
  const tab = (id, icon, text, count) => `<a href="#${id}" ${lastTab === id ? 'aria-current="page"' : ''}>
    <i>${ICON[icon]}${count ? `<b aria-label="${count} need a look">${count}</b>` : ''}</i>${text}</a>`;
  $('#tabs').innerHTML = tab('map', 'map', 'Map') + tab('land', 'land', 'On the land', look) + tab('permits', 'permits', 'Permits') + tab('cameras', 'camera', 'Cameras');
}

function offlineGates() {
  return CAMERAS.filter(c => c.type === 'gate' && cameraOffline(state.cameras[c.id], now()));
}
function offlineNote() {
  const gates = offlineGates();
  if (!gates.length) return '';
  const names = gates.map(g => g.name).join(' and ');
  return `<a class="notice" href="#cameras"><strong>${names} ${gates.length > 1 ? 'are' : 'is'} offline.</strong> Vehicles passing there won’t show until it reconnects.</a>`;
}

function renderMap(here) {
  const off = CAMERAS.filter(c => cameraOffline(state.cameras[c.id], now())).length;
  head(TRACT.name, `${here.length} on ${TRACT.acres.toLocaleString()} acres${off ? ` · ${off} cam${off > 1 ? 's' : ''} offline` : ''}${state.clockOffset ? ` · clock +${Math.round(state.clockOffset / 3600e3)} h` : ''}`);
  const pins = here.map(v => {
    const c = classify(v, state.permits);
    return {
      id: v.id, cameraId: v.lastCam,
      cls: `${c.type} ${v.maybeLeft ? 'stale' : ''} ${v.review ? 'reviewed' : ''} ${v.id === focusId ? 'focus' : ''}`,
      label: esc(`${plainTitle(v)}, ${c.label}, last seen ${ago(v.lastAt)}${v.maybeLeft ? ', may have left' : ''}`),
      html: `<span class="dot">${ICON[c.type]}</span><small>${agoShort(v.lastAt)}</small>`,
    };
  });
  const cams = Object.fromEntries(CAMERAS.map(c => {
    const dead = cameraOffline(state.cameras[c.id], now());
    return [c.id, {
      cls: `${c.type} ${dead ? 'offline' : ''}`, label: `${c.name} camera${dead ? ', offline' : ''}`,
      html: `<span class="cam">${ICON.camera}</span><small>${c.name}</small>`,
    }];
  }));
  map.render(pins, cams, focusId);

  const v = focusId && visits().find(x => x.id === focusId);
  if (!v) { $('#callout').innerHTML = ''; return; }
  const c = classify(v, state.permits), stale = here.find(x => x.id === v.id)?.maybeLeft;
  $('#callout').innerHTML = `<div class="card ${c.type}">
    ${calloutNote ? `<p class="kicker">${calloutNote}</p>` : ''}
    <div class="row-main">${badge(c.type)}<div><h2>${titleOf(v)}</h2><p>${whoLine(v, c)}</p>
      <p>${v.outAt ? `Left ${ago(v.outAt)}` : `Last seen at ${camName(v.lastCam)}, ${ago(v.lastAt)}`}${stale ? ' · <strong>may have left</strong>' : ''}</p></div></div>
    <div class="buttons"><button data-act="close-callout">Close</button><a class="primary" href="#sighting/${esc(v.id)}">Open details</a></div></div>`;
}

function pageLand(_, here) {
  head('On the land now', here.length ? `${here.length} not seen leaving` : '');
  const row = v => {
    const c = classify(v, state.permits);
    return `<li class="item ${c.type} ${v.maybeLeft ? 'stale' : ''}">
      <button class="row-main" data-act="show" data-id="${esc(v.id)}">${badge(c.type)}
        <span class="grow"><strong class="title">${titleOf(v)}</strong><span>${whoLine(v, c)}</span>
        <span>${v.inAt ? `Came in at ${camName(v.inCam)}` : `Seen at ${camName(v.lastCam)}, entry missed`}</span>
        ${v.review ? `<span class="done">${reviewText(v.review)}</span>` : ''}</span>
        <time>${ago(v.inAt || v.lastAt)}</time></button>
      <div class="item-links"><button data-act="show" data-id="${esc(v.id)}">Show on map</button><a href="#sighting/${esc(v.id)}">Details</a></div></li>`;
  };
  const fresh = here.filter(v => !v.maybeLeft), stale = here.filter(v => v.maybeLeft);
  $('#page').innerHTML = offlineNote()
    + (fresh.length ? `<ul class="list">${fresh.map(row).join('')}</ul>` : '<p class="empty">Nobody has been seen coming in recently. Tap Simulate to make something happen.</p>')
    + (stale.length ? `<h2 class="group">May have left</h2><p class="hint">No exit was seen, but it has been over ${LIMITS.vehicleMaybeLeft / 3600e3} hours for a vehicle, or ${LIMITS.footMaybeLeft / 3600e3} for someone on foot.</p><ul class="list">${stale.map(row).join('')}</ul>` : '');
}

function photo(v, s) {
  const c = classify(v, state.permits);
  return `<figure class="photo"><svg viewBox="0 0 170 96" role="img" aria-label="Placeholder where the camera photo would go">
    <path class="hill" d="M0 58L22 40l14 12 22-26 20 24 18-14 26 22 20-18 28 20v38H0z"/><path class="ground" d="M0 78h170v18H0z"/>
    <g class="subject">${v.kind === 'person' ? WALKER : PICKUP}</g></svg>
    <figcaption><span>${camName(s.cameraId)}</span><span>${when(s.capturedAt)}</span></figcaption>
    <b class="photo-tag ${c.type}">Placeholder photo</b></figure>`;
}

function pageSighting(id, here) {
  const all = visits(), v = all.find(x => x.sightings.some(s => s.id === id));
  if (!v) {
    head('Sighting', '', true);
    $('#page').innerHTML = '<p class="empty">This sighting is no longer in the demo data.</p>';
    return;
  }
  const c = classify(v, state.permits), s = v.sightings.at(-1), current = here.find(x => x.id === v.id);
  head(c.type === 'permit' ? 'Permit holder' : 'Needs a look', '', true);
  const past = v.kind === 'vehicle' && v.plate ? all.filter(x => x !== v && x.key === v.key && x.lastAt < v.lastAt).reverse() : [];
  const where = v.outAt
    ? (v.markedLeft ? `Marked as left ${ago(v.outAt)}` : `Left by ${camName(v.outCam)}, ${ago(v.outAt)}`)
    : v.exitMissed ? 'Exit was not seen'
    : current?.maybeLeft ? 'May have left. No exit seen.' : current ? 'On the land' : 'Not seen for over a day';
  const status = v.review?.status, late = v.sightings.find(isLate);
  const draft = $('#note')?.value || '';

  $('#page').innerHTML = `
    ${photo(v, s)}
    <div class="id-line ${c.type}">${badge(c.type)}<div><h2>${titleOf(v)}</h2>
      <p>${c.label}${v.vehicle ? ` · ${esc(v.vehicle)}` : ''}</p></div></div>
    ${status ? `<p class="reviewed-line">${reviewText(v.review)}<button data-act="undo-review" data-id="${esc(v.id)}">Undo</button></p>` : ''}
    <div class="actions">
      <button class="primary" data-act="send" data-id="${esc(v.id)}" ${status === 'sent' ? 'disabled' : ''}>${status === 'sent' ? 'Sent to patrol' : 'Send to patrol'}</button>
      <button data-act="clear" data-id="${esc(v.id)}" ${status === 'cleared' ? 'disabled' : ''}>${status === 'cleared' ? 'Cleared' : 'Clear it'}</button>
      <button data-act="focus-note">Add a note</button>
    </div>
    <p class="hint">Demo only: sending to patrol does not message anyone.</p>
    ${late ? `<p class="notice"><strong>Arrived late.</strong> The camera saw this at ${clock(late.capturedAt)} but could not send it until ${clock(late.receivedAt)}.</p>` : ''}
    <dl class="facts">
      <div><dt>Now</dt><dd>${where}</dd></div>
      <div><dt>${v.kind === 'person' ? 'Spotted' : 'Came in'}</dt><dd>${v.inAt ? `${camName(v.inCam)}<br>${when(v.inAt)}` : 'Entry was not seen'}</dd></div>
      <div><dt>Last seen</dt><dd>${camName(v.lastCam)}<br>${when(v.lastAt)}</dd></div>
    </dl>
    ${current ? `<div class="buttons"><button data-act="show" data-id="${esc(v.id)}">Show on map</button><button data-act="mark-left" data-id="${esc(v.id)}">Mark as left</button></div>` : ''}

    ${v.kind === 'vehicle' ? `<h2 class="group">Matching permit</h2>
      ${c.permit ? permitCard(c.permit) : `<div class="panel"><p>${v.plate ? 'No permit lists this plate. It could be a visitor, a new truck or a typo.' : 'The camera could not read the plate.'}</p>
        ${v.plate ? `<a class="button" href="#permit/new:${encodeURIComponent(v.plate)}">Add a permit for this plate</a>` : ''}</div>`}
      <h2 class="group">Past visits</h2>
      ${past.length ? `<ul class="plain">${past.slice(0, 12).map(p => `<li><strong>${dayOf(p.inAt || p.lastAt)}</strong><span>${p.inAt ? `In ${clock(p.inAt)}, ${camName(p.inCam)}` : 'Entry not seen'}<br>${p.outAt ? (p.markedLeft ? `Marked as left ${clock(p.outAt)}` : `Out ${clock(p.outAt)}, ${camName(p.outCam)}`) : 'Exit not seen'}</span></li>`).join('')}</ul>`
        : `<p class="hint">${v.plate ? 'First time this plate has been seen.' : 'Can’t look up visits without a plate.'}</p>`}` : ''}

    <h2 class="group">Notes</h2>
    ${v.notes.length ? `<ul class="plain">${v.notes.map(n => `<li><strong>${clock(n.at)}</strong><span>${esc(n.text)}</span></li>`).join('')}</ul>` : ''}
    <form class="note-form" data-form="note" data-id="${esc(v.id)}"><label for="note">New note</label>
      <textarea id="note" rows="2" maxlength="500">${esc(draft)}</textarea><button>Save note</button></form>`;
}

function permitCard(p) {
  const expired = permitExpired(p, now());
  return `<a class="item permit-card" href="#permit/${encodeURIComponent(p.id)}">
    <span class="grow"><strong class="title">${esc(p.holder)}</strong>
    <span>${esc(p.use)} · ${esc(p.id)}</span>
    <span class="${expired ? 'expired' : ''}">${expired ? 'Expired' : 'Valid until'} ${dateText(p.validUntil)}</span>
    <span class="plates">${p.vehicles.map(v => plateTag(v.plate)).join('') || 'No vehicles yet'}</span></span></a>`;
}
function permitResults() {
  const q = permitQuery.trim().toLowerCase(), qp = normPlate(q);
  const hits = state.permits.filter(p => !q
    || [p.holder, p.id, p.use, ...p.vehicles.map(v => v.desc)].some(t => t.toLowerCase().includes(q))
    || (qp && p.vehicles.some(v => normPlate(v.plate).includes(qp))))
    .sort((a, b) => a.holder.localeCompare(b.holder));
  return hits.length ? hits.map(permitCard).join('') : `<p class="empty">No permit matches “${esc(permitQuery)}”.</p>`;
}
function pagePermits() {
  head('Permits', `${state.permits.length} on the list`);
  if ($('#permit-search')) { $('#permit-results').innerHTML = permitResults(); return; }
  $('#page').innerHTML = `<div class="search"><label for="permit-search">Search by name or plate</label>
    <input id="permit-search" type="search" autocomplete="off" autocapitalize="off" value="${esc(permitQuery)}"></div>
    <a class="button primary wide" href="#permit/new">Add a permit</a><div id="permit-results">${permitResults()}</div>`;
}

const USES = ['Hunting', 'Fishing', 'Firewood', 'Hiking', 'Contractor', 'Other'];
function pagePermit(id = 'new') {
  if ($('#page form[data-form="permit"]')?.dataset.id === id) return; // never redraw over typing
  const isNew = id.startsWith('new'), p = isNew ? null : state.permits.find(x => x.id === id);
  if (!isNew && !p) { head('Permit', '', true); $('#page').innerHTML = '<p class="empty">This permit is not on the list.</p>'; return; }
  const next = new Date(now());
  next.setFullYear(next.getFullYear() + 1);
  const d = p || { holder: '', use: 'Hunting', validUntil: day(next), vehicles: [{ plate: id.slice(4), desc: '' }] };
  head(isNew ? 'Add a permit' : 'Edit permit', isNew ? '' : esc(p.id), true);
  const car = i => `<fieldset><legend>Vehicle ${i + 1}${i ? ' (optional)' : ''}</legend>
    <label>Plate<input name="plate${i}" maxlength="12" autocomplete="off" autocapitalize="characters" value="${esc(d.vehicles[i]?.plate)}"></label>
    <label>Description<input name="desc${i}" maxlength="60" autocomplete="off" value="${esc(d.vehicles[i]?.desc)}"></label></fieldset>`;
  $('#page').innerHTML = `<form class="permit-form" data-form="permit" data-id="${esc(id)}" novalidate>
    <label>Permit holder<input name="holder" maxlength="80" autocomplete="off" value="${esc(d.holder)}"></label>
    <label>Used for<select name="use">${USES.map(u => `<option ${u === d.use ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
    <label>Valid until<input name="validUntil" type="date" value="${esc(d.validUntil)}"></label>
    ${car(0)}${car(1)}<p class="form-error" role="alert"></p><button class="primary wide">Save permit</button></form>`;
}

const bars = n => `<span class="bars" aria-hidden="true">${[1, 2, 3, 4].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
const SIGNAL = ['No signal', 'Very weak', 'Weak', 'Good', 'Strong'];
function cameraFacts(c) {
  const st = state.cameras[c.id], dead = cameraOffline(st, now()), low = st.battery <= 20;
  return `<dl class="facts cam-facts">
    <div class="${low ? 'warn' : ''}"><dt>Battery</dt><dd><span class="batt"><i style="width:${st.battery}%"></i></span>${st.battery}%${low ? ' low' : ''}</dd></div>
    <div><dt>Signal</dt><dd>${bars(dead ? 0 : st.signal)}${dead ? 'No signal' : SIGNAL[st.signal]}</dd></div>
    <div class="${dead ? 'warn' : ''}"><dt>Last check-in</dt><dd>${ago(st.lastCheckIn)}</dd></div></dl>`;
}
function pageCameras() {
  const dead = c => cameraOffline(state.cameras[c.id], now());
  const off = CAMERAS.filter(dead).length;
  head('Cameras', off ? `${off} of ${CAMERAS.length} offline` : `All ${CAMERAS.length} online`);
  $('#page').innerHTML = `<ul class="list">${[...CAMERAS].sort((a, b) => dead(b) - dead(a)).map(c => `<li class="item camera ${dead(c) ? 'dead' : ''}">
    <div class="cam-head"><strong class="title">${c.name}</strong><span class="state">${dead(c) ? 'Offline' : 'Online'}</span></div>
    <p>${c.type === 'gate' ? 'Gate camera, records direction' : 'Walk-in trail camera'}</p>${cameraFacts(c)}</li>`).join('')}</ul>`;
}

/* ---------- sheets and messages ---------- */
const sheet = $('#sheet');
function openSheet(html) {
  sheet.innerHTML = html;
  if (!sheet.open) sheet.showModal();
}
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });

function showCamera(id) {
  const c = cameraById(id), dead = cameraOffline(state.cameras[id], now());
  openSheet(`<h2>${c.name}</h2><p>${c.type === 'gate' ? 'Gate camera, records direction' : 'Walk-in trail camera'} · ${dead ? 'Offline' : 'Online'}</p>${cameraFacts(c)}<button data-act="close-sheet">Close</button>`);
}
function showSimulate() {
  const cars = land().filter(v => v.kind === 'vehicle' && v.plate);
  openSheet(`<h2>Simulate</h2>
    <button class="sim" data-sim="enterUnknown">${badge('unknown')}Unknown vehicle comes in</button>
    <button class="sim" data-sim="enterPermit" ${source.sim.canEnterPermit() ? '' : 'disabled'}>${badge('permit')}Permit holder comes in</button>
    <button class="sim" data-sim="person">${badge('foot')}Person on foot appears</button>
    <button class="sim" data-sim="leave" ${cars.length ? '' : 'disabled'}><span class="badge plain">${ICON.back}</span>${cars.length ? 'A vehicle leaves' : 'No vehicle is on the land to leave'}</button>
    <h3>Weak signal and time</h3>
    <button class="sim small" data-sim="late">Late sighting arrives from 3 hours ago</button>
    <button class="sim small" data-sim="goOffline" ${source.sim.canGoOffline() ? '' : 'disabled'}>A gate camera drops offline</button>
    <button class="sim small" data-sim="skip">Jump ahead 6 hours</button>
    <button data-act="close-sheet">Close</button>`);
}
function showLeaving() {
  const cars = land().filter(v => v.kind === 'vehicle' && v.plate);
  openSheet(`<h2>Which vehicle leaves?</h2>${cars.map(v => {
    const c = classify(v, state.permits);
    return `<button class="sim" data-leave="${esc(v.id)}">${badge(c.type)}<span>${plateTag(v.plate)}<small>${whoLine(v, c)}</small></span></button>`;
  }).join('')}<button data-act="simulate">Back</button>`);
}
function showAbout() {
  openSheet(`<h2>This is a demo</h2><p>The map is real ground, but the tract name, cameras, plates, permits and people are all made up. Nothing here messages anyone. Your changes are saved on this phone only.</p>
    <p>A pin shows where something was <strong>last seen</strong>, not where it is now. Red means it needs a look, not that anyone did something wrong.</p>
    <p class="hint">Boundary: Clatsop County tax lots. Roads and creeks: © OpenStreetMap contributors. Terrain: USGS. Not survey-accurate.</p>
    <button data-act="reset">Start the demo over</button><button class="primary" data-act="close-sheet">Close</button>`);
}
let toastTimer;
function toast(text) {
  $('#toast').textContent = text;
  $('#toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 4500);
}

const focusMap = cameraId => map.focus(cameraId, $('#callout').offsetHeight + 80);

/* ---------- camera feed ---------- */
const source = createSimSource({ now, peek: () => ({ cameras: state.cameras, permits: state.permits, land: land() }) });
function onSighting(s) {
  if (state.sightings.some(x => x.id === s.id)) return;
  state.sightings = addSighting(state.sightings, s);
  const cam = state.cameras[s.cameraId];
  if (cam) cam.lastCheckIn = Math.max(cam.lastCheckIn, s.receivedAt);
  save();
  const v = visits().find(x => x.sightings.some(y => y.id === s.id));
  if (!v) return;
  const c = classify(v, state.permits), name = cameraById(s.cameraId)?.name || 'a camera';
  if (s.direction === 'out') {
    if (focusId === v.id) focusId = null;
    toast(`${plainTitle(v)} left by ${name}.`);
  } else {
    focusId = v.id;
    calloutNote = isLate(s) ? 'Late sighting just arrived' : 'New sighting';
    if (route().name !== 'map') toast(`${c.type === 'permit' ? 'Permit holder' : c.type === 'foot' ? 'Person on foot' : 'Unknown vehicle'} seen at ${name}.`);
  }
  render();
  if (route().name === 'map') focusMap(s.cameraId);
}
function onCamera(c) {
  state.cameras[c.id] = c;
  save();
}

/* ---------- taps ---------- */
// Reviews attach to the visit's newest sighting.
function review(visitId, change) {
  const v = visits().find(x => x.id === visitId);
  if (!v) return;
  const id = v.sightings.at(-1).id;
  state.reviews[id] = { ...state.reviews[id], ...change(state.reviews[id] || {}) };
  save();
  render();
}
const acts = {
  simulate: showSimulate,
  about: showAbout,
  'close-sheet': () => sheet.close(),
  'close-callout': () => { focusId = null; render(); },
  'zoom-in': () => map.zoom(1.5),
  'zoom-out': () => map.zoom(1 / 1.5),
  'zoom-fit': () => map.fit(),
  back: () => { if (wentSomewhere) history.back(); else location.hash = lastTab; },
  show(id) {
    const v = visits().find(x => x.id === id);
    if (!v) return;
    focusId = id;
    calloutNote = '';
    location.hash = 'map';
    render();
    focusMap(v.lastCam);
  },
  send(id) {
    review(id, () => ({ status: 'sent', at: now() }));
    toast('Marked as sent to patrol. Demo only: nobody was messaged.');
  },
  clear(id) {
    review(id, () => ({ status: 'cleared', at: now() }));
    toast('Cleared. It stays on the list until it leaves.');
  },
  'undo-review'(id) {
    const v = visits().find(x => x.id === id);
    for (const s of v?.sightings || []) if (state.reviews[s.id]) delete state.reviews[s.id].status;
    save();
    render();
  },
  'mark-left'(id) {
    if (focusId === id) focusId = null;
    review(id, () => ({ leftAt: now() }));
    toast('Marked as left and taken off the list.');
  },
  'focus-note': () => { $('#note').scrollIntoView({ block: 'center' }); $('#note').focus({ preventScroll: true }); },
  reset() {
    if (!confirm('Start over? This erases your permits, notes and sightings from this demo.')) return;
    state = seedState(Date.now());
    focusId = null;
    save();
    sheet.close();
    $('#page').innerHTML = '';
    location.hash = 'map';
    render();
    map.fit();
  },
};
const sims = {
  leave: showLeaving,
  goOffline() {
    const gate = source.sim.goOffline();
    sheet.close();
    toast(`${gate.name} dropped offline. Vehicles passing there won’t show.`);
    render();
  },
  skip() {
    state.clockOffset += 6 * 3600e3;
    source.sim.checkIn();
    save();
    sheet.close();
    toast('Jumped ahead 6 hours.');
    render();
  },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act],[data-sim],[data-leave]');
  if (!el || el.disabled) return;
  if (el.dataset.act) acts[el.dataset.act]?.(el.dataset.id);
  else if (el.dataset.leave) {
    const v = visits().find(x => x.id === el.dataset.leave);
    sheet.close();
    if (v) source.sim.leave(v);
  } else if (sims[el.dataset.sim]) sims[el.dataset.sim]();
  else { sheet.close(); source.sim[el.dataset.sim](); }
});
document.addEventListener('input', e => {
  if (e.target.id !== 'permit-search') return;
  permitQuery = e.target.value;
  $('#permit-results').innerHTML = permitResults();
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target;
  if (form.dataset.form === 'note') {
    const text = $('#note').value.trim();
    if (!text) return;
    $('#note').value = '';
    review(form.dataset.id, r => ({ notes: [...(r.notes || []), { at: now(), text }] }));
    toast('Note saved.');
  } else if (form.dataset.form === 'permit') {
    const f = Object.fromEntries(new FormData(form)), old = form.dataset.id;
    const isNew = old.startsWith('new');
    const nextNo = 1 + Math.max(1000, ...state.permits.map(p => +p.id.split('-')[1] || 0));
    const result = checkPermit({
      id: isNew ? `HP-${nextNo}` : old, holder: f.holder, use: f.use, validUntil: f.validUntil,
      vehicles: [{ plate: f.plate0, desc: f.desc0 }, { plate: f.plate1, desc: f.desc1 }],
    }, state.permits);
    if (result.error) { form.querySelector('.form-error').textContent = result.error; return; }
    state.permits = isNew ? [...state.permits, result.permit] : state.permits.map(p => p.id === old ? result.permit : p);
    save();
    toast('Permit saved.');
    acts.back();
  }
});

let wentSomewhere = false;
addEventListener('hashchange', () => { wentSomewhere = true; render(); });
// Keep "how long ago" fresh, but leave forms and half-written notes alone.
setInterval(() => { if (['map', 'land', 'cameras'].includes(route().name)) render(); }, 30e3);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  source.sim.checkIn();
  if (['map', 'land', 'cameras'].includes(route().name)) render();
});

source.start({ onSighting, onCamera });
save();
render();
$('#boot')?.remove();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
