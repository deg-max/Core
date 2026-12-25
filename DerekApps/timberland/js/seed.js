// Made-up starting data. Every name, plate and permit here is invented.
import { CAMERAS } from './tract.js';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const day = t => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Unknown vehicles that have been here before, so "past visits" has something to show.
export const REPEAT_UNKNOWNS = [
  { plate: 'K47-20X', vehicle: 'Dark pickup, ladder rack' },
  { plate: 'R09-55B', vehicle: 'White van, no markings' },
];

export function seedState(now) {
  const p = (n, holder, use, days, ...vehicles) => ({
    id: `HP-${n}`, holder, use, validUntil: day(now + days * DAY),
    vehicles: vehicles.map(([plate, desc]) => ({ plate, desc })),
  });
  const permits = [
    p(1041, 'Marla Quill', 'Hunting', 120, ['T31-88F', 'Green pickup'], ['T31-90F', 'Grey SUV']),
    p(1042, 'Oren Bassett', 'Hunting', 64, ['M70-14C', 'Tan pickup']),
    p(1047, 'Tansy Holloway', 'Fishing', 200, ['B22-61W', 'Blue wagon']),
    p(1050, 'Pike & Thorn Hauling', 'Contractor', 340, ['H88-03L', 'Log truck'], ['H88-07L', 'Service truck']),
    p(1053, 'Desmond Farrow', 'Firewood', 30, ['J15-42N', 'Red pickup, trailer']),
    p(1058, 'Ivy Castellane', 'Hiking', 90, ['W64-29D', 'Silver hatchback']),
    p(1060, 'Rufus Penhale', 'Hunting', -12, ['C93-77G', 'Black pickup']),
  ];

  let n = 0;
  const sightings = [];
  const add = (cameraId, direction, ago, plate, vehicle, delay = 20e3) => sightings.push({
    id: `seed-${++n}`, cameraId, kind: plate ? 'vehicle' : 'person', direction, plate, vehicle,
    capturedAt: now - ago, receivedAt: now - ago + delay,
  });
  const visit = (inCam, outCam, ago, hours, plate, vehicle) => {
    add(inCam, 'in', ago, plate, vehicle);
    add(outCam, 'out', ago - hours * HOUR, plate, vehicle);
  };

  visit('elsie', 'elsie', 19 * DAY, 2.5, 'K47-20X', 'Dark pickup, ladder rack');
  visit('elsie', 'route103', 8 * DAY, 3.2, 'K47-20X', 'Dark pickup, ladder rack');
  visit('saddle', 'saddle', 5 * DAY, 1.1, 'R09-55B', 'White van, no markings');
  visit('falls', 'falls', 9 * DAY, 6, 'T31-88F', 'Green pickup');
  visit('falls', 'saddle', 3 * DAY, 5, 'T31-88F', 'Green pickup');
  visit('saddle', 'saddle', 2 * DAY, 8, 'H88-03L', 'Log truck');
  visit('route103', 'route103', 4 * DAY, 4, 'B22-61W', 'Blue wagon');

  add('elsie', 'in', 14 * HOUR, 'F56-31P', 'Brown pickup, covered bed');
  add('falls', 'in', 110 * MIN, 'T31-88F', 'Green pickup');
  add('westhumbug', null, 52 * MIN, null, '');
  add('saddle', 'in', 35 * MIN, 'H88-03L', 'Log truck');

  const levels = {
    saddle: [64, 2], lewis: [58, 1], humbug: [81, 2], elsie: [22, 0], falls: [86, 4], fishhawk: [73, 3], route103: [71, 3],
    twombly: [92, 3], fallcreek: [15, 1], westhumbug: [48, 2], alder: [91, 3], cedar: [77, 2],
  };
  const cameras = Object.fromEntries(CAMERAS.map(c => [c.id, {
    id: c.id, battery: levels[c.id][0], signal: levels[c.id][1], online: c.id !== 'elsie',
    lastCheckIn: c.id === 'elsie' ? now - 9 * HOUR : now,
  }]));

  return { version: 2, clockOffset: 0, permits, sightings, reviews: {}, cameras };
}
