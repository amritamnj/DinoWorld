export type TimeOfDay = 'dawn' | 'morning' | 'afternoon' | 'dusk' | 'night'

/**
 * Real-time day/night clock. One real minute = one in-world hour, so a full
 * 24-hour day elapses every 24 real minutes. All getters are pure reads of the
 * wall clock, so they can be polled freely from the render loop or React.
 */
export class DayNightCycle {
  private startTime: number = Date.now()
  private minutesPerDay: number = 24 // 24 real minutes = 1 full day
  private manualHour: number | null = null // when set, freezes the clock here

  /** Freeze the clock at a fixed hour (0–24), or pass null to resume real time. */
  setManualHour(hour: number | null): void {
    this.manualHour = hour
  }

  /** Fraction of the current in-world day in [0, 1). */
  private dayFraction(): number {
    if (this.manualHour !== null) return (this.manualHour / 24) % 1
    const elapsedMinutes = (Date.now() - this.startTime) / 60000
    return (elapsedMinutes / this.minutesPerDay) % 1
  }

  /** Decimal hour in [0, 24). */
  private hour(): number {
    return this.dayFraction() * 24
  }

  /** Sun elevation in [-1, 1]; positive means above the horizon. */
  private elevation(): number {
    // angle 90 = sunrise (horizon, 0), 180 = noon (1), 270 = sunset (0),
    // 0/360 = midnight (-1).
    return Math.sin(((this.getSunAngle() - 90) * Math.PI) / 180)
  }

  /** 0–360 degrees, 0 = midnight, 180 = noon. */
  getSunAngle(): number {
    return this.dayFraction() * 360
  }

  getTimeOfDay(): TimeOfDay {
    const h = this.hour()
    if (h >= 5 && h < 7) return 'dawn'
    if (h >= 7 && h < 12) return 'morning'
    if (h >= 12 && h < 17) return 'afternoon'
    if (h >= 17 && h < 19) return 'dusk'
    return 'night'
  }

  /** Sky / atmosphere high-colour. */
  getSkyColor(): string {
    switch (this.getTimeOfDay()) {
      case 'night':
        return '#0b1026'
      case 'dawn':
        return '#f7b267'
      case 'dusk':
        return '#e0663b'
      default: {
        const e = Math.max(0, this.elevation())
        return lerpHex('#9ec9e8', '#bfe0ff', e)
      }
    }
  }

  /** Ground-level fog colour — murky at night, clear blue at noon. */
  getFogColor(): string {
    switch (this.getTimeOfDay()) {
      case 'night':
        return '#141824'
      case 'dawn':
      case 'dusk':
        return '#caa07a'
      default:
        return '#cfe2f0'
    }
  }

  /** Directional light intensity, 0.1 (night) to 2.0 (noon). */
  getLightIntensity(): number {
    const intensity = 0.1 + Math.max(0, this.elevation()) * 1.9
    return Math.min(2.0, Math.max(0.1, intensity))
  }

  /** Warm at dawn/dusk, white at noon, deep blue at night. */
  getLightColor(): string {
    switch (this.getTimeOfDay()) {
      case 'night':
        return '#26344d'
      case 'dawn':
      case 'dusk':
        return '#ffb347'
      default: {
        const e = Math.max(0, this.elevation())
        return lerpHex('#ffd9a0', '#fffbe8', e)
      }
    }
  }

  /**
   * Extra emissive intensity for placeholder dinos so they glow faintly in the
   * dark: 0.3 at night, 0.0 at noon, lerped by current light intensity.
   */
  getEmissiveBoost(): number {
    const t = (this.getLightIntensity() - 0.1) / (2.0 - 0.1) // 0 night … 1 noon
    return 0.3 * (1 - Math.min(1, Math.max(0, t)))
  }

  /** "HH:MM" formatted in-world time. */
  getTimeString(): string {
    const h = this.hour()
    const hh = Math.floor(h)
    const mm = Math.floor((h - hh) * 60)
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
  }
}

/** Linear interpolation between two #rrggbb colours, t in [0,1]. */
function lerpHex(a: string, b: string, t: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  const r = Math.round(ca[0] + (cb[0] - ca[0]) * t)
  const g = Math.round(ca[1] + (cb[1] - ca[1]) * t)
  const bl = Math.round(ca[2] + (cb[2] - ca[2]) * t)
  return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ]
}
