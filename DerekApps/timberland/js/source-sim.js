// The camera data source. This one is pretend. To plug in real cameras, write another
// module with the same start()/stop() and swap the import in app.js. See README.md.
//
//   source.start({ onSighting, onCamera })
//
//   onSighting({ id, cameraId, kind: 'vehicle' | 'person', direction: 'in' | 'out' | null,
//                plate: string | null, vehicle: string, capturedAt: ms, receivedAt: ms })
//   onCamera({ id, battery: 0-100, signal: 0-4, online: boolean, lastCheckIn: ms })
//
// Sightings may arrive late, twice or out of order. The app sorts that out.
import { CAMERAS } from './tract.js';
import { normPlate, permitExpired } from './core.js';
import { REPEAT_UNKNOWNS } from './seed.js';

const MIN = 60e3, HOUR = 60 * MIN;
const LOOKS = ['Black pickup, no trailer', 'Rusty flatbed', 'White pickup, toolbox', 'Dark SUV', 'Green 4x4, roof lights', 'Grey pickup, open trailer'];
const pick = list => list[Math.floor(Math.random() * list.length)];
const newId = () => `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// now(): current demo time. peek(): { cameras, permits, land }, so the pretend world
// can choose something sensible to do next. A real source would need neither.
export function createSimSource({ now, peek }) {
  let out = null, timer = null;

  const online = type => CAMERAS.filter(c => c.type === type && peek().cameras[c.id].online);
  const send = s => {
    const full = { id: newId(), plate: null, vehicle: '', direction: null, capturedAt: now(), receivedAt: now(), ...s };
    out.onSighting(full);
    return full;
  };
  const checkIn = () => Object.values(peek().cameras).filter(c => c.online)
    .forEach(c => out.onCamera({ ...c, lastCheckIn: now() }));

  const inside = () => new Set(peek().land.map(v => normPlate(v.plate)));
  const freeHolders = () => {
    const here = inside();
    return peek().permits.filter(p => !permitExpired(p, now()))
      .flatMap(p => p.vehicles).filter(v => !here.has(normPlate(v.plate)));
  };
  const unknownVehicle = () => {
    const here = inside();
    const known = new Set(peek().permits.flatMap(p => p.vehicles).map(v => normPlate(v.plate)));
    const free = plate => !here.has(normPlate(plate)) && !known.has(normPlate(plate));
    const repeat = REPEAT_UNKNOWNS.filter(v => free(v.plate));
    if (repeat.length && Math.random() < 0.4) return pick(repeat);
    const L = 'BCDFGHJKLMNPRTVWXZ', d = () => Math.floor(Math.random() * 10);
    let plate;
    do plate = `${pick(L)}${d()}${d()}-${d()}${d()}${pick(L)}`; while (!free(plate));
    return { plate, vehicle: pick(LOOKS) };
  };

  return {
    start(handlers) {
      out = handlers;
      checkIn();
      timer = setInterval(checkIn, MIN);
    },
    stop() { clearInterval(timer); },

    sim: {
      checkIn,
      canEnterPermit: () => freeHolders().length > 0,
      canGoOffline: () => online('gate').length > 1,
      enterUnknown: () => send({ kind: 'vehicle', direction: 'in', cameraId: pick(online('gate')).id, ...unknownVehicle() }),
      enterPermit() {
        const v = pick(freeHolders());
        return send({ kind: 'vehicle', direction: 'in', cameraId: pick(online('gate')).id, plate: v.plate, vehicle: v.desc });
      },
      leave(visit) {
        const gates = online('gate');
        const gate = gates.find(g => g.id === visit.inCam) || pick(gates);
        return send({ kind: 'vehicle', direction: 'out', cameraId: gate.id, plate: visit.plate, vehicle: visit.vehicle });
      },
      person: () => send({ kind: 'person', cameraId: pick(online('trail')).id }),
      // A camera that was cut off reconnects and delivers something it saw hours ago.
      late() {
        const cams = peek().cameras;
        const gate = CAMERAS.find(c => c.type === 'gate' && !cams[c.id].online) || pick(online('gate'));
        out.onCamera({ ...cams[gate.id], online: true, signal: Math.max(1, cams[gate.id].signal), lastCheckIn: now() });
        return send({ kind: 'vehicle', direction: 'in', cameraId: gate.id, capturedAt: now() - 3 * HOUR, ...unknownVehicle() });
      },
      goOffline() {
        const gate = pick(online('gate'));
        out.onCamera({ ...peek().cameras[gate.id], online: false, signal: 0 });
        return gate;
      },
    },
  };
}
