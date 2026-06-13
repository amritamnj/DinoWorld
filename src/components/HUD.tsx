import { useEffect, useRef } from 'react'
import mapboxgl from 'mapbox-gl'
import type { TimeOfDay } from '../engine/DayNightCycle'
import type { DinoSpec } from '../types/dino'

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN

const DIET_ACCENT: Record<DinoSpec['diet'], string> = {
  herbivore: '#4ade80',
  carnivore: '#f87171',
  omnivore: '#fb923c',
}

export interface SpeciesCount {
  id: string
  name: string
  diet: DinoSpec['diet']
  speed: DinoSpec['speed']
  count: number
}

const topButtonStyle: React.CSSProperties = {
  padding: '8px 14px',
  background: 'rgba(15, 23, 42, 0.78)',
  color: '#e2e8f0',
  border: '1px solid rgba(148,163,184,0.4)',
  borderRadius: 8,
  fontFamily: 'monospace',
  fontSize: 13,
  cursor: 'pointer',
  backdropFilter: 'blur(4px)',
}

interface HUDProps {
  lng: number
  lat: number
  zoom: number
  regionName: string | null // e.g. "Australia"
  regionEra: string | null // e.g. "Late Cretaceous"
  dinoCount: number
  breakdown: SpeciesCount[]
  timeString: string // "06:42"
  timeOfDay: TimeOfDay
  onGlobe: () => void
  onFindDino: () => void
}

export default function HUD({
  lng,
  lat,
  zoom,
  regionName,
  regionEra,
  dinoCount,
  breakdown,
  timeString,
  timeOfDay,
  onGlobe,
  onFindDino,
}: HUDProps) {
  const regionLabel = regionName
    ? `${regionName.toUpperCase()}${regionEra ? ` — ${regionEra}` : ''}`
    : 'OPEN OCEAN — no fossil beds nearby'

  const isNight = timeOfDay === 'night'

  return (
    <>
      {/* Clock + Globe button, top bar */}
      <div
        style={{
          position: 'absolute',
          top: 16,
          right: 16,
          display: 'flex',
          gap: 10,
          alignItems: 'center',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 12px',
            background: 'rgba(15, 23, 42, 0.65)',
            color: '#e2e8f0',
            fontFamily: 'monospace',
            fontSize: 15,
            borderRadius: 8,
            backdropFilter: 'blur(4px)',
          }}
        >
          <span style={{ fontSize: 16 }}>{isNight ? '☽' : '☀'}</span>
          <span>{timeString}</span>
          <span style={{ color: '#94a3b8', fontSize: 12, textTransform: 'capitalize' }}>
            {timeOfDay}
          </span>
        </div>

        <button onClick={onFindDino} style={topButtonStyle}>
          ⌖ Find Dino
        </button>
        <button onClick={onGlobe} style={topButtonStyle}>
          🜨 Globe
        </button>
      </div>

      {/* Info box, bottom-left */}
      <div
        style={{
          position: 'absolute',
          bottom: 16,
          left: 16,
          padding: '10px 14px',
          background: 'rgba(15, 23, 42, 0.65)',
          color: '#e2e8f0',
          fontFamily: 'monospace',
          fontSize: 13,
          borderRadius: 8,
          lineHeight: 1.6,
          pointerEvents: 'none',
          backdropFilter: 'blur(4px)',
        }}
      >
        <div>Lat: {lat.toFixed(4)} / Lng: {lng.toFixed(4)}</div>
        <div>Zoom: {zoom.toFixed(1)}</div>
        <div style={{ marginTop: 4, color: '#94a3b8' }}>{regionLabel}</div>

        <div className="dino-count-wrap" style={{ color: '#cbd5e1', pointerEvents: 'auto' }}>
          {dinoCount} dinosaur{dinoCount === 1 ? '' : 's'} nearby{' '}
          <span style={{ color: '#94a3b8' }}>▾</span>
          <div className="dino-breakdown">
            {breakdown.length === 0 && <div style={{ color: '#94a3b8' }}>none nearby</div>}
            {breakdown.map((s) => (
              <div
                key={s.id}
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0' }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: DIET_ACCENT[s.diet],
                    flex: '0 0 auto',
                  }}
                />
                <span style={{ flex: 1 }}>
                  {s.name} ×{s.count}
                </span>
                <span style={{ color: '#94a3b8' }}>
                  {s.diet}, {s.speed}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
          <LegendDot color="#2d6a4f" label="herbivore" />
          <LegendDot color="#7f1d1d" label="carnivore" />
          <LegendDot color="#78350f" label="omnivore" />
        </div>
      </div>

      {/* Minimap, bottom-right */}
      <Minimap lng={lng} lat={lat} />
    </>
  )
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#cbd5e1' }}>
      <span
        style={{
          width: 10,
          height: 10,
          borderRadius: '50%',
          background: color,
          display: 'inline-block',
        }}
      />
      {label}
    </span>
  )
}

/** A small non-interactive top-down map locked to the main map's centre. */
function Minimap({ lng, lat }: { lng: number; lat: number }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)

  useEffect(() => {
    if (!containerRef.current) return
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: 'mapbox://styles/mapbox/dark-v11',
      center: [lng, lat],
      zoom: 10,
      interactive: false,
      attributionControl: false,
    })
    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
    }
    // Created once; subsequent centre updates handled in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    mapRef.current?.setCenter([lng, lat])
  }, [lng, lat])

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 16,
        right: 16,
        width: 120,
        height: 120,
        borderRadius: 8,
        overflow: 'hidden',
        border: '1px solid rgba(148,163,184,0.4)',
        boxShadow: '0 2px 10px rgba(0,0,0,0.5)',
      }}
    >
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
      {/* Crosshair */}
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 0,
            bottom: 0,
            width: 1,
            background: 'rgba(248,250,252,0.6)',
            transform: 'translateX(-0.5px)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: 0,
            right: 0,
            height: 1,
            background: 'rgba(248,250,252,0.6)',
            transform: 'translateY(-0.5px)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: '#f8fafc',
            transform: 'translate(-50%, -50%)',
          }}
        />
      </div>
    </div>
  )
}
