/**
 * Performance tuning. Mobile devices get fewer dinos and a tighter spawn
 * radius. (MAX_DINOS is enforced in WorldMap by capping the active pool before
 * the AI/render loop, since SpawnEngine itself is locked.)
 */
export const PERF = {
  MAX_DINOS: 12, // desktop
  MAX_DINOS_MOBILE: 6, // mobile
  SPAWN_RADIUS_M: 400, // desktop
  SPAWN_RADIUS_MOBILE: 200, // mobile
}
