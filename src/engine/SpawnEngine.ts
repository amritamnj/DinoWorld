import type { Region } from '../types/region'
import type { DinoSpec, ActiveDino } from '../types/dino'
import { lngLatToWorld } from '../utils/coordinates'
import { pointInPolygon, destination, distanceM } from './geo'

/** Dinos beyond this distance from the player are despawned. */
const RENDER_DISTANCE_M = 600
/** Maximum distance from the player at which a new dino may appear. */
const SPAWN_RADIUS_M = 400
/** Closest a freshly spawned dino may appear — keeps them out of the camera's lap. */
const SPAWN_MIN_M = 80
/** Hard cap on simultaneously active dinos. */
const MAX_DINOS = 12

/**
 * Owns the live pool of dinosaurs around the player.
 *
 * Each `update(lngLat)` call:
 *  1. resolves which region the player is standing in (point-in-polygon),
 *  2. despawns dinos that drifted out of range or belong to another region,
 *  3. tops the pool back up to MAX_DINOS with that region's species.
 *
 * The render layer consumes the pool via `getDinos()`; the dino AI mutates the
 * `lngLat`/`worldPos` of each entry in place every frame.
 */
export class SpawnEngine {
  private readonly regions: Region[]
  private readonly speciesById: Map<string, DinoSpec>
  private active: ActiveDino[] = []
  private currentRegion: Region | null = null
  private counter = 0

  constructor(regions: Region[], species: DinoSpec[]) {
    this.regions = regions
    this.speciesById = new Map(species.map((s) => [s.id, s]))
  }

  /** Which region (if any) contains the given coordinate. */
  getRegionAt(lngLat: [number, number]): Region | null {
    for (const region of this.regions) {
      if (pointInPolygon(lngLat, region.bounds)) return region
    }
    return null
  }

  /** Region the player was in as of the last update. */
  getCurrentRegion(): Region | null {
    return this.currentRegion
  }

  /** The live dino pool, consumed by the render layer each frame. */
  getDinos(): ActiveDino[] {
    return this.active
  }

  /** Look up a live dino by its instance id (used by camera-follow). */
  getDino(instanceId: string): ActiveDino | undefined {
    return this.active.find((d) => d.instanceId === instanceId)
  }

  update(playerLngLat: [number, number]): void {
    const region = this.getRegionAt(playerLngLat)
    this.currentRegion = region

    // Keep only dinos that are still in range AND still belong to this region.
    this.active = this.active.filter(
      (d) =>
        region !== null &&
        d.spec.region === region.id &&
        distanceM(playerLngLat, d.lngLat) <= RENDER_DISTANCE_M,
    )

    if (!region || region.speciesIds.length === 0) return

    // Top the pool back up. The guard bounds the loop in case a region somehow
    // has no resolvable species ids.
    let guard = 0
    while (this.active.length < MAX_DINOS && guard < MAX_DINOS * 2) {
      guard++
      const dino = this.spawnOne(region, playerLngLat)
      if (dino) this.active.push(dino)
    }
  }

  private spawnOne(region: Region, playerLngLat: [number, number]): ActiveDino | null {
    const ids = region.speciesIds
    const id = ids[Math.floor(Math.random() * ids.length)]
    const spec = this.speciesById.get(id)
    if (!spec) return null

    const bearing = Math.random() * 360
    const dist = SPAWN_MIN_M + Math.random() * (SPAWN_RADIUS_M - SPAWN_MIN_M)
    const lngLat = destination(playerLngLat, dist, bearing)

    return {
      instanceId: `${id}-${this.counter++}`,
      spec,
      lngLat,
      worldPos: lngLatToWorld(lngLat),
      heading: Math.random() * 360,
      state: 'idle',
      mesh: null,
    }
  }
}
