// Pan and zoom for three stacked layers: satellite picture, elk score, and lines, with pins on top.
// Map units are 10 metres. x grows east, y grows south, from UTM 447000, 5092700.
import land from './lines-data.js';

const PAD = { top: 128, bottom: 64, side: 20 }, MAX_ZOOM = 12;

export function createMap(root, heat, heatBox, plots, { onTap, onPin }) {
  const outlines = plots.map(q => q.boundary.map(p => p.join(',')).join(' '));
  root.innerHTML = `<img class="sat" src="satellite.jpg" alt="" draggable="false"><div class="heat"></div>
    <svg class="lines" aria-hidden="true"><g>
      <path class="creek" d="${land.creeks}"/><path class="spur" d="${land.tracks}"/>
      <path class="main-case" d="${land.mainlines}"/><path class="main" d="${land.mainlines}"/>
      <path class="hwy-case" d="${land.highways}"/><path class="hwy" d="${land.highways}"/>
      ${outlines.map(o => `<polygon class="bound-case" points="${o}"/>`).join('')}${outlines.map((o, i) => `<polygon class="bound" data-plot="${plots[i].id}" points="${o}"/>`).join('')}</g></svg>
    <div class="pins"></div><div class="scale"><i></i><span></span></div>`;
  root.querySelector('.heat').append(heat);
  const g = root.querySelector('g'), layer = root.querySelector('.pins'), sat = root.querySelector('.sat');
  const boxOf = pts => {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const all = boxOf(plots.flatMap(q => q.boundary)); // how far the map can be dragged and zoomed out
  let b = all;                                        // what "fit" shows
  const [tx, ty, tw] = land.picture;
  let view = null, moved = false, queued = false;

  const size = () => ({ w: root.clientWidth, h: root.clientHeight });
  function fitView(b2 = b) {
    const b = b2;
    const { w, h } = size();
    const k = Math.max(.05, Math.min((w - PAD.side * 2) / (b.x1 - b.x0), (h - PAD.top - PAD.bottom) / (b.y1 - b.y0)));
    return { k, x: w / 2 - k * (b.x0 + b.x1) / 2, y: PAD.top + (h - PAD.top - PAD.bottom) / 2 - k * (b.y0 + b.y1) / 2 };
  }
  function draw() {
    queued = false;
    if (!view) return;
    const { k, x, y } = view;
    sat.style.transform = `translate(${x + k * tx}px, ${y + k * ty}px) scale(${k * tw / 2700})`;
    heat.style.transform = `translate(${x + k * heatBox.x}px, ${y + k * heatBox.y}px) scale(${k * heatBox.w / heat.width})`;
    g.setAttribute('transform', `translate(${x} ${y}) scale(${k})`);
    for (const el of layer.children) el.style.transform = `translate(${x + k * el.dataset.x}px, ${y + k * el.dataset.y}px)`;
    const mile = 160.93 * k, m = [5, 2, 1, .5, .25].find(n => n * mile < 110) || .1;
    root.querySelector('.scale i').style.width = `${m * mile}px`;
    root.querySelector('.scale span').textContent = `${m} mi`;
  }
  const place = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  function setView(v) {
    const { w, h } = size(), fit = fitView(all), b = all;
    const k = Math.min(fit.k * MAX_ZOOM, Math.max(fit.k * .8, v.k));
    const hold = (p, lo, hi, s) => Math.min(s * .7 - k * lo, Math.max(s * .3 - k * hi, p));
    view = { k, x: hold(v.x, b.x0, b.x1, w), y: hold(v.y, b.y0, b.y1, h) };
    moved = true;
    place();
  }
  function zoomAt(px, py, f) {
    const fit = fitView(all).k, k = Math.min(fit * MAX_ZOOM, Math.max(fit * .8, view.k * f)), r = k / view.k;
    setView({ k, x: px - (px - view.x) * r, y: py - (py - view.y) * r });
  }

  const touches = new Map();
  let travel = 0, pinched = false;
  const local = e => { const r = root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  root.addEventListener('pointerdown', e => {
    if (!touches.size) { travel = 0; pinched = false; }
    touches.set(e.pointerId, local(e));
    if (touches.size > 1) pinched = true;
  });
  root.addEventListener('pointermove', e => {
    const was = touches.get(e.pointerId);
    if (!was || !view) return;
    const at = local(e);
    travel += Math.hypot(at[0] - was[0], at[1] - was[1]);
    if (travel < 8 && touches.size === 1) return;
    if (!root.hasPointerCapture(e.pointerId)) root.setPointerCapture(e.pointerId);
    if (touches.size === 1) setView({ ...view, x: view.x + at[0] - was[0], y: view.y + at[1] - was[1] });
    else {
      const other = [...touches].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(was[0] - other[0], was[1] - other[1]) || 1;
      zoomAt((at[0] + other[0]) / 2, (at[1] + other[1]) / 2, Math.hypot(at[0] - other[0], at[1] - other[1]) / before);
    }
    touches.set(e.pointerId, at);
  });
  for (const type of ['pointerup', 'pointercancel']) root.addEventListener(type, e => touches.delete(e.pointerId));
  root.addEventListener('click', e => {
    if (travel >= 8 || pinched || !view) return;
    const pin = e.target.closest('[data-pin]');
    if (pin) return onPin(pin.dataset.pin);
    const [px, py] = local(e);
    onTap((px - view.x) / view.k, (py - view.y) / view.k);
  });
  root.addEventListener('wheel', e => { e.preventDefault(); if (view) zoomAt(...local(e), Math.exp(-e.deltaY * .0015)); }, { passive: false });
  new ResizeObserver(() => {
    if (!root.clientWidth) return;
    if (moved && view) setView(view); else { view = fitView(); place(); }
  }).observe(root);

  return {
    pins(list) { // [{ id, x, y, cls, html, label }]
      layer.innerHTML = list.map(p => p.id
        ? `<button class="pin ${p.cls}" data-pin="${p.id}" data-x="${p.x}" data-y="${p.y}" aria-label="${p.label}">${p.html}</button>`
        : `<span class="pin ${p.cls}" data-x="${p.x}" data-y="${p.y}">${p.html}</span>`).join('');
      draw();
    },
    // top, bottom: pixels hidden by the controls and the card.
    focus(x, y, top = 0, bottom = 0, zoom = 3) {
      const { w, h } = size(), k = Math.max(view?.k || 0, fitView(all).k * zoom);
      if (w) setView({ k, x: w / 2 - k * x, y: Math.max(top + 30, (top + h - bottom) / 2) - k * y });
    },
    fit(id) {
      b = id ? boxOf(plots.find(q => q.id === id).boundary) : all;
      for (const o of root.querySelectorAll('.bound')) o.classList.toggle('quiet', !!id && o.dataset.plot !== id);
      moved = false;
      if (root.clientWidth) { view = fitView(); place(); }
    },
    zoom(f) { const { w, h } = size(); zoomAt(w / 2, h / 2, f); },
  };
}
