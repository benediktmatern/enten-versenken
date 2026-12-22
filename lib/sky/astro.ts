/** Where the sun and moon stand, seen from a place on Earth. All angles in radians, azimuth clockwise from north. */
const { sin, cos, tan, asin, atan2, PI } = Math;
const rad = PI / 180;
const TILT = 23.4397 * rad;

export type Body = { altitude: number; azimuth: number };

const days = (ms: number) => ms / 864e5 - 10957.5; // Since noon on 1 January 2000

const equator = (l: number, b: number) => ({
  ra: atan2(sin(l) * cos(TILT) - tan(b) * sin(TILT), cos(l)),
  dec: asin(sin(b) * cos(TILT) + cos(b) * sin(TILT) * sin(l)),
});

function solar(d: number) {
  const m = (357.5291 + 0.98560028 * d) * rad;
  const l = m + (1.9148 * sin(m) + 0.02 * sin(2 * m) + 0.0003 * sin(3 * m) + 102.9372 + 180) * rad;
  return { m, ...equator(l, 0) };
}

/** Moon with its main orbital disturbances. Good to about a quarter of a degree. */
function lunar(d: number) {
  const sun = solar(d);
  const l = (218.316 + 13.176396 * d) * rad;
  const m = (134.963 + 13.064993 * d) * rad;
  const f = (93.272 + 13.22935 * d) * rad;
  const e = (297.85 + 12.190749 * d) * rad;
  const lon = l + (6.289 * sin(m) + 1.274 * sin(2 * e - m) + 0.658 * sin(2 * e) + 0.214 * sin(2 * m) - 0.186 * sin(sun.m) - 0.114 * sin(2 * f)) * rad;
  const lat = (5.128 * sin(f) + 0.281 * sin(m + f) + 0.278 * sin(m - f) + 0.173 * sin(2 * e - f)) * rad;
  return equator(lon, lat);
}

function place(d: number, lat: number, lon: number, { ra, dec }: { ra: number; dec: number }) {
  const h = (280.16 + 360.9856235 * d + lon) * rad - ra;
  const phi = lat * rad;
  return {
    altitude: asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(h)),
    azimuth: atan2(sin(h), cos(h) * sin(phi) - tan(dec) * cos(phi)) + PI,
    /** How far celestial north leans away from straight up. */
    lean: atan2(sin(h), tan(phi) * cos(dec) - sin(dec) * cos(h)),
  };
}

export function sunAt(ms: number, lat: number, lon: number): Body {
  const d = days(ms);
  return place(d, lat, lon, solar(d));
}

export function moonAt(ms: number, lat: number, lon: number): Body & { lean: number; lit: number } {
  const d = days(ms);
  const moon = lunar(d);
  const sun = solar(d);
  const seen = place(d, lat, lon, moon);
  const apart = sin(sun.dec) * sin(moon.dec) + cos(sun.dec) * cos(moon.dec) * cos(sun.ra - moon.ra);
  // The moon is close enough that standing on the surface, not at the centre of the Earth, lowers it.
  return { ...seen, altitude: seen.altitude - 0.0166 * cos(seen.altitude), lit: (1 - apart) / 2 };
}
