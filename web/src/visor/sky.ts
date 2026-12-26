// Day and night on the world map, from the time alone.

const DEG = Math.PI / 180;

/** Where the sun stands straight overhead, in degrees. Good to about half a degree. */
export function sunAt(date: Date) {
  const day = (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86400000;
  const year = (day / 365.24) * 360;
  const lat = -23.44 * Math.cos((year + 10) * DEG + 0.0334 * Math.sin((year - 2) * DEG));
  const b = ((day - 80) / 364) * 360 * DEG;
  // The sun is up to a quarter of an hour ahead of or behind the clock.
  const ahead = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  let lon = -15 * (hours - 12 + ahead / 60);
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return { lat, lon };
}

/** Sine of the height of the sun above the horizon. */
export const height = (lon: number, lat: number, sun: { lat: number; lon: number }) =>
  Math.sin(lat * DEG) * Math.sin(sun.lat * DEG) +
  Math.cos(lat * DEG) * Math.cos(sun.lat * DEG) * Math.cos((lon - sun.lon) * DEG);

/** Latitude of the line between day and night. */
export function border(lon: number, sun: { lat: number; lon: number }) {
  const tilt = Math.abs(sun.lat) < 0.2 ? 0.2 * Math.sign(sun.lat || 1) : sun.lat;
  return Math.atan(-Math.cos((lon - sun.lon) * DEG) / Math.tan(tilt * DEG)) / DEG;
}
