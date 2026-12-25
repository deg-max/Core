// Pan, zoom and pins. Land is drawn in SVG; pins are real buttons on top so they stay
// finger-sized at every zoom level.
import { TRACT, BOUNDARY, CAMERAS, PLACES, tractSvg } from './tract.js';

const PAD = { top: 92, bottom: 104, side: 34 };
const MAX_ZOOM = 9;

export function createMap(root, { onPin, onCamera, onMore }) {
  root.innerHTML = `<svg class="map-svg" aria-hidden="true"><g>${tractSvg()}</g></svg><div class="map-pins"></div><div class="map-scale"><i></i><span></span></div>`;
  const g = root.querySelector('g'), layer = root.querySelector('.map-pins');
  let view = null, far = true, last = null, touched = false;

  const xs = BOUNDARY.map(p => p[0]), ys = BOUNDARY.map(p => p[1]);
  const bounds = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  function fitView() {
    const { width: w, height: h } = root.getBoundingClientRect();
    const k = Math.max(0.05, Math.min((w - PAD.side * 2) / (bounds.x1 - bounds.x0), (h - PAD.top - PAD.bottom) / (bounds.y1 - bounds.y0)));
    return {
      k,
      x: w / 2 - k * (bounds.x0 + bounds.x1) / 2,
      y: PAD.top + (h - PAD.top - PAD.bottom) / 2 - k * (bounds.y0 + bounds.y1) / 2,
    };
  }
  // Draw at most once per screen refresh, however fast touches arrive.
  let queued = false;
  function place() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; draw(); });
  }
  function draw() {
    if (!view) return;
    // Zoomed out, cameras shrink and lose their names so sightings stand out.
    const isFar = view.k < fitView().k * 1.5;
    if (isFar !== far) {
      far = isFar;
      root.classList.toggle('far', far);
      if (last) return api.render(...last);
    }
    const miles = [5, 2, 1, 0.5, 0.25].find(m => m * TRACT.unitsPerMile * view.k < 110) || 0.1;
    root.querySelector('.map-scale i').style.width = `${miles * TRACT.unitsPerMile * view.k}px`;
    root.querySelector('.map-scale span').textContent = `${miles} mi`;
    g.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
    for (const el of layer.children)
      el.style.transform = `translate(${view.x + view.k * el.dataset.x + +el.dataset.dx}px, ${view.y + view.k * el.dataset.y + +el.dataset.dy}px)`;
  }
  function setView(v) {
    touched = true;
    const { width: w, height: h } = root.getBoundingClientRect(), fit = fitView();
    const k = Math.min(fit.k * MAX_ZOOM, Math.max(fit.k * 0.8, v.k));
    // Keep some of the tract on screen, however far it is dragged.
    const hold = (p, lo, hi, size) => Math.min(size * 0.7 - k * lo, Math.max(size * 0.3 - k * hi, p));
    view = { k, x: hold(v.x, bounds.x0, bounds.x1, w), y: hold(v.y, bounds.y0, bounds.y1, h) };
    place();
  }
  const zoomAt = (px, py, f) => {
    const k = Math.min(fitView().k * MAX_ZOOM, Math.max(fitView().k * 0.8, view.k * f));
    const r = k / view.k;
    setView({ k, x: px - (px - view.x) * r, y: py - (py - view.y) * r });
  };

  const touches = new Map();
  let moved = 0;
  const local = e => { const r = root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  root.addEventListener('pointerdown', e => {
    if (!touches.size) moved = 0;
    touches.set(e.pointerId, local(e));
  });
  root.addEventListener('pointermove', e => {
    const was = touches.get(e.pointerId);
    if (!was || !view) return;
    const at = local(e);
    moved += Math.hypot(at[0] - was[0], at[1] - was[1]);
    if (moved < 7 && touches.size === 1) return;
    if (!root.hasPointerCapture(e.pointerId)) root.setPointerCapture(e.pointerId);
    if (touches.size === 1) {
      setView({ ...view, x: view.x + at[0] - was[0], y: view.y + at[1] - was[1] });
    } else {
      const other = [...touches].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(was[0] - other[0], was[1] - other[1]) || 1;
      zoomAt((at[0] + other[0]) / 2, (at[1] + other[1]) / 2, Math.hypot(at[0] - other[0], at[1] - other[1]) / before);
    }
    touches.set(e.pointerId, at);
  });
  for (const type of ['pointerup', 'pointercancel'])
    root.addEventListener(type, e => touches.delete(e.pointerId));
  root.addEventListener('wheel', e => {
    e.preventDefault();
    if (view) zoomAt(...local(e), Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });
  layer.addEventListener('click', e => {
    const el = e.target.closest('[data-pin],[data-cam],[data-more]');
    if (!el || moved > 7) return;
    if (el.dataset.pin) onPin(el.dataset.pin);
    else if (el.dataset.cam) onCamera(el.dataset.cam);
    else onMore();
  });
  new ResizeObserver(() => {
    if (!root.clientWidth) return;
    // Keep the whole tract in view through a resize, unless it has been moved.
    if (touched) setView(view); else { view = fitView(); place(); }
  }).observe(root);

  // Sightings sit in an arc beside their camera.
  function slots(cam) {
    const a = cam.fan * Math.PI / 180, reach = far ? 40 : 56;
    return [0, 1, -1].map(i => [Math.cos(a + i * 0.98) * reach, Math.sin(a + i * 0.98) * reach]);
  }

  root.classList.add('far');
  const api = {
    // pins: [{ id, cameraId, html, cls, label }], cams: { id: { html, cls, label } }
    render(pins, cams, focusId) {
      last = [pins, cams, focusId];
      const attrs = (cam, dx, dy) => `data-x="${cam.x}" data-y="${cam.y}" data-dx="${dx}" data-dy="${dy}"`;
      const items = CAMERAS.flatMap(cam => {
        const here = pins.filter(p => p.cameraId === cam.id);
        // The selected pin always gets a slot of its own.
        here.sort((a, b) => (b.id === focusId) - (a.id === focusId));
        const shown = here.length > 3 ? here.slice(0, 2) : here;
        const at = slots(cam), c = cams[cam.id];
        return [
          `<button class="cam-pin ${c.cls} ${cam.y < (bounds.y0 + bounds.y1) / 2 ? 'label-above' : ''}" data-cam="${cam.id}" ${attrs(cam, 0, 0)} aria-label="${c.label}">${c.html}</button>`,
          ...shown.map((p, i) => `<button class="pin ${p.cls}" data-pin="${p.id}" ${attrs(cam, ...at[i])} aria-label="${p.label}">${p.html}</button>`),
          ...(here.length > 3 ? [`<button class="pin more" data-more ${attrs(cam, ...at[2])} aria-label="${here.length - 2} more at ${cam.name}"><span class="dot">+${here.length - 2}</span></button>`] : []),
        ];
      });
      layer.innerHTML = PLACES.map(p => `<span class="place" ${attrs(p, 0, 0)}>${p.name}</span>`).join('') + items.join('');
      draw();
    },
    // covered: how much of the bottom is hidden behind the callout and buttons.
    focus(cameraId, covered = 0) {
      const cam = CAMERAS.find(c => c.id === cameraId);
      const { width: w, height: h } = root.getBoundingClientRect();
      if (!cam || !w) return;
      const k = Math.max(view?.k || 0, fitView().k * 2.2);
      setView({ k, x: w / 2 - k * cam.x, y: Math.max(130, (h - covered + 50) / 2) - k * cam.y });
    },
    fit() { touched = false; view = fitView(); place(); },
    zoom(f) { zoomAt(root.clientWidth / 2, root.clientHeight / 2, f); },
  };
  return api;
}
