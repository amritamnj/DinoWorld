import { useState } from 'react'
import type { DayNightCycle } from '../engine/DayNightCycle'
import { useIsMobile } from '../hooks/useIsMobile'

/** Time-of-day presets the [Time] button cycles through (hours of day). */
const TIME_PRESETS = [
  { label: 'Dawn', hour: 6 },
  { label: 'Morning', hour: 9 },
  { label: 'Noon', hour: 12 },
  { label: 'Dusk', hour: 18 },
  { label: 'Night', hour: 22 },
]

interface MobileControlsProps {
  cycle: DayNightCycle
  infoEnabled: boolean // true when a dino is selected
  onFind: () => void
  onGlobe: () => void
  onInfo: () => void
}

/**
 * Bottom action bar shown only on touch / narrow viewports. Find / Globe / Info
 * mirror the desktop controls; Time steps through fixed day phases by setting a
 * manual hour on the day/night cycle.
 */
export default function MobileControls({
  cycle,
  infoEnabled,
  onFind,
  onGlobe,
  onInfo,
}: MobileControlsProps) {
  const isMobile = useIsMobile()
  const [timeIndex, setTimeIndex] = useState(-1) // -1 = real-time

  if (!isMobile) return null

  const cycleTime = () => {
    const next = (timeIndex + 1) % TIME_PRESETS.length
    setTimeIndex(next)
    cycle.setManualHour(TIME_PRESETS[next].hour)
  }

  const timeLabel = timeIndex < 0 ? 'Time' : TIME_PRESETS[timeIndex].label

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: 64,
        paddingBottom: 'env(safe-area-inset-bottom)',
        display: 'flex',
        background: 'rgba(15, 23, 42, 0.92)',
        backdropFilter: 'blur(6px)',
        borderTop: '1px solid rgba(148,163,184,0.25)',
        zIndex: 30,
      }}
    >
      <BarButton label="🦕 Find" onClick={onFind} />
      <BarButton label="🌍 Globe" onClick={onGlobe} />
      <BarButton label="ℹ️ Info" onClick={onInfo} disabled={!infoEnabled} />
      <BarButton label={`☀️ ${timeLabel}`} onClick={cycleTime} />
    </div>
  )
}

function BarButton({
  label,
  onClick,
  disabled,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      style={{
        flex: 1,
        height: 64,
        border: 'none',
        background: 'transparent',
        color: '#e2e8f0',
        fontSize: 12,
        fontFamily: 'system-ui, sans-serif',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {label}
    </button>
  )
}
