// The rules: who is on the land, whose permit matches, what looks stale.
// No screen code and no camera code in here, so it can be tested with Node.

const MIN = 60e3, HOUR = 60 * MIN;
export const LIMITS = {
  vehicleMaybeLeft: 12 * HOUR,
  footMaybeLeft: 4 * HOUR,
  footDropOff: 24 * HOUR,   // people are never seen leaving, so stop listing them after a day
  doubleTrigger: 5 * MIN,   // a gate camera firing twice for one entry
  late: 10 * MIN,           // sighting took this long to reach us
  cameraStale: 2 * HOUR,
  keepSightings: 1000,
};

export const normPlate = p => (p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Returns a new list. Cameras retry on weak signal, so the same id can arrive twice.
export function addSighting(list, s) {
  if (list.some(x => x.id === s.id)) return list;
  // A camera with a wrong clock must not place a sighting in the future.
  const clean = { ...s, capturedAt: Math.min(s.capturedAt, s.receivedAt) };
  return [...list, clean]
    .sort((a, b) => a.capturedAt - b.capturedAt || a.receivedAt - b.receivedAt)
    .slice(-LIMITS.keepSightings);
}

export const isLate = s => s.receivedAt - s.capturedAt > LIMITS.late;

// Rebuilds visits from every sighting in the order things happened, not the order
// they arrived. An entry that shows up after its own exit therefore stays closed.
export function buildVisits(sightings, reviews = {}) {
  const visits = [], open = new Map();
  const begin = (s, key) => {
    const v = {
      id: s.id, key, kind: s.kind, plate: s.plate || null, vehicle: s.vehicle || '',
      sightings: [s], inAt: null, inCam: null, lastAt: s.capturedAt, lastCam: s.cameraId,
      outAt: null, outCam: null, exitMissed: false, markedLeft: false,
    };
    visits.push(v);
    return v;
  };
  const extend = (v, s) => {
    v.sightings.push(s);
    v.lastAt = s.capturedAt;
    v.lastCam = s.cameraId;
  };

  for (const s of [...sightings].sort((a, b) => a.capturedAt - b.capturedAt || a.receivedAt - b.receivedAt)) {
    const plate = s.kind === 'vehicle' ? normPlate(s.plate) : '';
    // People and unreadable plates can't be recognised again, so each is its own visit.
    const key = plate || s.id;
    let v = open.get(key);

    if (s.direction === 'out') {
      if (v) extend(v, s); else v = begin(s, key);
      v.outAt = s.capturedAt;
      v.outCam = s.cameraId;
      open.delete(key);
      continue;
    }
    if (v && s.direction === 'in' && s.capturedAt - v.lastAt > LIMITS.doubleTrigger) {
      v.exitMissed = true; // came in again without being seen leaving
      v = null;
    }
    if (v) { extend(v, s); continue; }
    v = begin(s, key);
    if (s.direction === 'in' || s.kind === 'person') { v.inAt = s.capturedAt; v.inCam = s.cameraId; }
    open.set(key, v);
  }

  // Reviews are saved against sightings, because a late arrival can change which
  // sighting comes first in a visit.
  for (const v of visits) {
    const found = v.sightings.map(s => reviews[s.id]).filter(Boolean);
    v.notes = found.flatMap(r => r.notes || []).sort((a, b) => a.at - b.at);
    const decided = found.filter(r => r.status).sort((a, b) => b.at - a.at)[0];
    v.review = decided ? { status: decided.status, at: decided.at } : null;
    const left = Math.max(0, ...found.map(r => r.leftAt || 0));
    if (!v.outAt && left >= v.lastAt) { v.outAt = left; v.markedLeft = true; }
  }
  return visits;
}

export function onLand(visits, now) {
  return visits
    .filter(v => !v.outAt && !v.exitMissed)
    .filter(v => v.kind !== 'person' || now - v.lastAt < LIMITS.footDropOff)
    .map(v => ({
      ...v,
      maybeLeft: now - v.lastAt > (v.kind === 'person' ? LIMITS.footMaybeLeft : LIMITS.vehicleMaybeLeft),
    }))
    .sort((a, b) => a.maybeLeft - b.maybeLeft || b.lastAt - a.lastAt);
}

export function findPermit(permits, plate) {
  const p = normPlate(plate);
  return p ? permits.find(x => x.vehicles.some(v => normPlate(v.plate) === p)) || null : null;
}

export const permitExpired = (permit, at) => at > new Date(permit.validUntil + 'T23:59:59').getTime();

// type decides colour and icon: permit = green, unknown = red, foot = its own.
export function classify(visit, permits) {
  if (visit.kind === 'person') return { type: 'foot', label: 'Person on foot', permit: null };
  const permit = findPermit(permits, visit.plate);
  if (!permit) return { type: 'unknown', label: visit.plate ? 'No permit found' : 'Plate not readable', permit: null };
  if (permitExpired(permit, visit.inAt ?? visit.lastAt)) return { type: 'unknown', label: 'Permit expired', permit };
  return { type: 'permit', label: 'Permit holder', permit };
}

export const cameraOffline = (cam, now) => !cam.online || now - cam.lastCheckIn > LIMITS.cameraStale;

// Returns { permit } or { error }.
export function checkPermit(input, permits) {
  const holder = input.holder.trim();
  if (!holder) return { error: 'Enter the permit holder’s name.' };
  if (!/^\d{4}-\d\d-\d\d$/.test(input.validUntil)) return { error: 'Choose the date the permit runs until.' };
  const vehicles = input.vehicles
    .map(v => ({ plate: v.plate.trim().toUpperCase(), desc: v.desc.trim() }))
    .filter(v => v.plate || v.desc);
  if (vehicles.length > 2) return { error: 'A permit covers up to two vehicles.' };
  for (const v of vehicles) {
    if (!normPlate(v.plate)) return { error: 'Add a plate for each vehicle, or clear its description.' };
    const other = permits.find(p => p.id !== input.id && findPermit([p], v.plate));
    if (other) return { error: `${v.plate} is already on ${other.holder}’s permit.` };
  }
  if (vehicles.length === 2 && normPlate(vehicles[0].plate) === normPlate(vehicles[1].plate))
    return { error: 'Both vehicles have the same plate.' };
  return { permit: { id: input.id, holder, use: input.use, validUntil: input.validUntil, vehicles } };
}
