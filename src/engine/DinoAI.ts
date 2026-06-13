import * as THREE from 'three'
import type { ActiveDino } from '../types/dino'
import { lngLatToWorld } from '../utils/coordinates'
import { destination, distanceM, bearing } from './geo'
import type { DayNightCycle } from './DayNightCycle'

/** Ground speed in metres/second by spec.speed. */
const SPEED_MS: Record<ActiveDino['spec']['speed'], number> = {
  slow: 0.5,
  medium: 1.2,
  fast: 2.5,
}

/** Maximum heading wander while walking, in degrees per second. */
const HEADING_DRIFT_DEG_PER_S = 2
/** Herd members further apart than this are nudged back together. */
const HERD_COHESION_M = 150
/** Pack members steer to within this tolerance of the shared heading. */
const PACK_TOLERANCE_DEG = 15
/** Seconds for a pack member to align onto the shared heading. */
const PACK_ALIGN_SECONDS = 3

interface InstanceState {
  /** Seconds remaining in the current behaviour. */
  timer: number
}

/**
 * Per-frame behaviour for every active dino: a tiny idle / walking / grazing
 * state machine, plus loose herd flocking, pack heading-alignment, size-aware
 * stride and a calmer night-time mode. Walking advances the dino's real
 * `lngLat` along its heading, and `worldPos` (plus the mesh transform, when a
 * mesh exists) is recomputed from that each frame.
 */
export class DinoAI {
  private readonly states = new Map<string, InstanceState>()

  update(deltaSeconds: number, dinos: ActiveDino[], cycle?: DayNightCycle): void {
    const live = new Set<string>()
    const isNight = cycle?.getTimeOfDay() === 'night'

    // Shared heading per pack species (circular average) computed once a frame.
    const packHeadings = this.computePackHeadings(dinos)

    for (const dino of dinos) {
      live.add(dino.instanceId)
      const state = this.ensureState(dino)

      state.timer -= deltaSeconds
      if (state.timer <= 0) this.transition(dino, state, isNight)

      if (dino.state === 'walking') {
        // Gently wander the heading so paths aren't perfectly straight.
        const drift = (Math.random() * 2 - 1) * HEADING_DRIFT_DEG_PER_S * deltaSeconds
        dino.heading = wrap360(dino.heading + drift)

        if (dino.spec.behavior === 'herd') {
          this.applyHerdCohesion(dino, dinos)
        } else if (dino.spec.behavior === 'pack') {
          this.applyPackAlignment(dino, packHeadings, deltaSeconds)
        }

        const step = this.speed(dino, isNight) * deltaSeconds
        dino.lngLat = destination(dino.lngLat, step, dino.heading)
        dino.worldPos = lngLatToWorld(dino.lngLat)
      }

      this.applyTransform(dino)
    }

    // Drop state for despawned instances so the map can't grow unbounded.
    if (this.states.size > dinos.length) {
      for (const id of this.states.keys()) {
        if (!live.has(id)) this.states.delete(id)
      }
    }
  }

  /**
   * Effective metres/second for a dino this frame: base rating, scaled by a
   * stride factor (bigger animals cover more ground), then slowed at night for
   * everything except carnivores (which hunt after dark).
   */
  private speed(dino: ActiveDino, isNight: boolean): number {
    const stride = Math.max(0.5, Math.min(2.0, dino.spec.lengthM / 10))
    let mps = SPEED_MS[dino.spec.speed] * stride
    if (isNight && dino.spec.diet !== 'carnivore') mps *= 0.4
    return mps
  }

  /** Loose flocking: bias toward the nearest same-species herd-mate if drifting apart. */
  private applyHerdCohesion(dino: ActiveDino, dinos: ActiveDino[]): void {
    let nearest: ActiveDino | null = null
    let nearestDist = Infinity
    for (const other of dinos) {
      if (other === dino || other.spec.id !== dino.spec.id) continue
      const d = distanceM(dino.lngLat, other.lngLat)
      if (d < nearestDist) {
        nearestDist = d
        nearest = other
      }
    }
    if (nearest && nearestDist > HERD_COHESION_M) {
      const toMate = bearing(dino.lngLat, nearest.lngLat)
      dino.heading = blendHeading(dino.heading, toMate, 0.2) // 80% current, 20% toward mate
    }
  }

  /** Pack members converge onto a shared heading within PACK_ALIGN_SECONDS. */
  private applyPackAlignment(
    dino: ActiveDino,
    packHeadings: Map<string, number>,
    deltaSeconds: number,
  ): void {
    const target = packHeadings.get(dino.spec.id)
    if (target === undefined) return
    if (Math.abs(signedDelta(dino.heading, target)) <= PACK_TOLERANCE_DEG) return
    dino.heading = steerToward(dino.heading, target, deltaSeconds / PACK_ALIGN_SECONDS)
  }

  /** Circular-average heading of every pack dino, keyed by species id. */
  private computePackHeadings(dinos: ActiveDino[]): Map<string, number> {
    const sums = new Map<string, { x: number; y: number }>()
    for (const dino of dinos) {
      if (dino.spec.behavior !== 'pack') continue
      const acc = sums.get(dino.spec.id) ?? { x: 0, y: 0 }
      acc.x += Math.cos(THREE.MathUtils.degToRad(dino.heading))
      acc.y += Math.sin(THREE.MathUtils.degToRad(dino.heading))
      sums.set(dino.spec.id, acc)
    }
    const result = new Map<string, number>()
    for (const [id, acc] of sums) {
      result.set(id, wrap360(THREE.MathUtils.radToDeg(Math.atan2(acc.y, acc.x))))
    }
    return result
  }

  private ensureState(dino: ActiveDino): InstanceState {
    let state = this.states.get(dino.instanceId)
    if (!state) {
      state = { timer: this.idleDuration() }
      dino.state = 'idle'
      this.states.set(dino.instanceId, state)
    }
    return state
  }

  private transition(dino: ActiveDino, state: InstanceState, isNight: boolean): void {
    switch (dino.state) {
      case 'idle':
        // At night most herbivores/omnivores rest; carnivores still roam.
        if (isNight && dino.spec.diet !== 'carnivore' && Math.random() < 0.7) {
          state.timer = this.idleDuration()
          break
        }
        dino.state = 'walking'
        dino.heading = Math.random() * 360
        state.timer = 10 + Math.random() * 10 // 10–20 s
        break
      case 'walking':
        if (dino.spec.diet === 'herbivore' && Math.random() < 0.5) {
          dino.state = 'grazing'
          state.timer = 5 + Math.random() * 7 // 5–12 s
        } else {
          dino.state = 'idle'
          state.timer = this.idleDuration()
        }
        break
      case 'grazing':
      default:
        dino.state = 'idle'
        state.timer = this.idleDuration()
        break
    }
  }

  private applyTransform(dino: ActiveDino): void {
    if (!dino.mesh) return
    dino.mesh.position.copy(dino.worldPos)
    dino.mesh.rotation.y = THREE.MathUtils.degToRad(-dino.heading)

    if (dino.state === 'grazing') {
      // Bob the head/body down slowly while feeding.
      dino.mesh.position.y += Math.sin(performance.now() / 350) * 0.15 - 0.15
    }
  }

  private idleDuration(): number {
    return 3 + Math.random() * 5 // 3–8 s
  }
}

/** Wrap an angle into [0, 360). */
function wrap360(deg: number): number {
  return ((deg % 360) + 360) % 360
}

/** Shortest signed angular difference target - current, in [-180, 180]. */
function signedDelta(current: number, target: number): number {
  return ((target - current + 540) % 360) - 180
}

/** Rotate `current` toward `target` by fraction `t` (clamped) along the short arc. */
function steerToward(current: number, target: number, t: number): number {
  return wrap360(current + signedDelta(current, target) * Math.min(1, Math.max(0, t)))
}

/** Circular blend of two headings; `weight` is how far to move toward `target`. */
function blendHeading(current: number, target: number, weight: number): number {
  const cx = Math.cos(THREE.MathUtils.degToRad(current)) * (1 - weight) +
    Math.cos(THREE.MathUtils.degToRad(target)) * weight
  const cy = Math.sin(THREE.MathUtils.degToRad(current)) * (1 - weight) +
    Math.sin(THREE.MathUtils.degToRad(target)) * weight
  return wrap360(THREE.MathUtils.radToDeg(Math.atan2(cy, cx)))
}
