/**
 * Lightweight geographic helpers used by the spawn engine and dino AI.
 * No external dependencies — everything here is plain trigonometry on
 * [lng, lat] degree pairs.
 */

const EARTH_RADIUS_M = 6378137 // WGS84 equatorial radius
const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI

/**
 * Ray-casting point-in-polygon test. `polygon` is a ring of [lng, lat] pairs
 * (the closing point may be present or omitted — both work). Returns true when
 * the point lies inside the ring.
 */
export function pointInPolygon(point: [number, number], polygon: [number, number][]): boolean {
  const x = point[0]
  const y = point[1]
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0]
    const yi = polygon[i][1]
    const xj = polygon[j][0]
    const yj = polygon[j][1]
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/**
 * Returns the [lng, lat] reached by travelling `distanceM` metres from
 * `origin` along compass `bearingDeg` (0 = north, 90 = east). Uses the
 * spherical great-circle destination formula.
 */
export function destination(
  origin: [number, number],
  distanceM: number,
  bearingDeg: number,
): [number, number] {
  const angular = distanceM / EARTH_RADIUS_M
  const bearing = bearingDeg * DEG2RAD
  const lat1 = origin[1] * DEG2RAD
  const lng1 = origin[0] * DEG2RAD

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  )
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    )

  // Normalise longitude back into [-180, 180].
  const lng = ((lng2 * RAD2DEG + 540) % 360) - 180
  return [lng, lat2 * RAD2DEG]
}

/**
 * Great-circle distance in metres between two [lng, lat] points (haversine).
 */
export function distanceM(a: [number, number], b: [number, number]): number {
  const lat1 = a[1] * DEG2RAD
  const lat2 = b[1] * DEG2RAD
  const dLat = lat2 - lat1
  const dLng = (b[0] - a[0]) * DEG2RAD
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}

/**
 * Initial compass bearing in degrees (0 = north, 90 = east) when travelling
 * from `a` to `b` along a great circle.
 */
export function bearing(a: [number, number], b: [number, number]): number {
  const lat1 = a[1] * DEG2RAD
  const lat2 = b[1] * DEG2RAD
  const dLng = (b[0] - a[0]) * DEG2RAD
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  return (Math.atan2(y, x) * RAD2DEG + 360) % 360
}
