// The land. The boundary, roads, creeks and terrain are real (see README.md for sources).
// The tract name and every camera are invented.
// Coordinates are map units of 10 metres. x grows east, y grows south.
import data from './tract-data.js';

export const TRACT = { name: 'Hollow Pine Tract', acres: 17864, unitsPerMile: 160.93 };
export const BOUNDARY = data.boundary;

// Gate cameras sit where forest roads really cross the boundary.
// fan: direction in degrees that sightings spread from the camera (0 = east, 90 = south).
export const CAMERAS = [
  { id: 'saddle', name: 'Saddle Mtn Rd', type: 'gate', x: 200, y: 50, fan: 95 },
  { id: 'lewis', name: 'Lewis & Clark', type: 'gate', x: 270, y: 544, fan: 15 },
  { id: 'humbug', name: 'Humbug Rd', type: 'gate', x: 503, y: 934, fan: -30 },
  { id: 'elsie', name: 'Elsie Gate', type: 'gate', x: 506, y: 1088, fan: 15 },
  { id: 'falls', name: 'Fishhawk Falls', type: 'gate', x: 753, y: 341, fan: 125 },
  { id: 'fishhawk', name: 'Fishhawk Main', type: 'gate', x: 1192, y: 684, fan: 115 },
  { id: 'route103', name: 'Hwy 103 Gate', type: 'gate', x: 1386, y: 814, fan: 175 },
  { id: 'twombly', name: 'Twombly Rd', type: 'gate', x: 1056, y: 943, fan: 150 },
  { id: 'fallcreek', name: 'Fall Creek', type: 'trail', x: 461, y: 56, fan: 60 },
  { id: 'westhumbug', name: 'West Humbug', type: 'trail', x: 356, y: 823, fan: -95 },
  { id: 'alder', name: 'Alder Creek', type: 'trail', x: 1100, y: 604, fan: -120 },
  { id: 'cedar', name: 'Cedar Creek', type: 'trail', x: 808, y: 1300, fan: -65 },
];
export const cameraById = id => CAMERAS.find(c => c.id === id);

export const PLACES = [
  { name: 'US 26', x: 60, y: 905 },
  { name: 'OR 202', x: 1010, y: 432 },
  { name: 'OR 103', x: 1395, y: 940 },
];

export function tractSvg() {
  const poly = BOUNDARY.map(p => p.join(',')).join(' ');
  const [x, y, w, h] = data.terrain;
  const line = (cls, d) => `<path class="${cls}" d="${d}"/>`;
  return `
    <polygon class="m-woods" points="${poly}"/>
    <image class="m-terrain" href="terrain.jpg" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"/>
    ${line('m-contour', data.contours)}${line('m-contour index', data.indexContours)}
    ${line('m-creek', data.creeks)}
    ${line('m-track', data.tracks)}
    ${line('m-road-case', data.mainlines)}${line('m-road', data.mainlines)}
    ${line('m-highway-case', data.highways)}${line('m-highway', data.highways)}
    <polygon class="m-boundary-band" points="${poly}"/>
    <polygon class="m-boundary" points="${poly}"/>`;
}
