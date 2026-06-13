import { useEffect, useRef, useState } from 'react'
import type { DinoSpec } from '../types/dino'
import { playRoar, playCall, playFootstep } from '../utils/sounds'

const DIET_COLOR: Record<DinoSpec['diet'], string> = {
  herbivore: '#2d6a4f',
  carnivore: '#7f1d1d',
  omnivore: '#78350f',
}

const HUMAN_HEIGHT_M = 1.8

interface InfoPanelProps {
  dino: DinoSpec | null // the selected dino's spec, or null when nothing is selected
  following: boolean
  shareLngLat: [number, number] | null // live location of the selected dino
  isMobile: boolean // bottom sheet on mobile, right sidebar on desktop
  onClose: () => void
  onToggleFollow: () => void
}

export default function InfoPanel({
  dino,
  following,
  shareLngLat,
  isMobile,
  onClose,
  onToggleFollow,
}: InfoPanelProps) {
  const [factIndex, setFactIndex] = useState(0)
  const [copied, setCopied] = useState(false)
  const touchStart = useRef<{ x: number; y: number } | null>(null)

  // Reset the carousel whenever a different dino is selected.
  useEffect(() => {
    setFactIndex(0)
  }, [dino?.id])

  // Swipe right (or down, on the mobile sheet) by >80px to dismiss.
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    touchStart.current = { x: t.clientX, y: t.clientY }
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current
    if (!start) return
    const t = e.changedTouches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (dx > 80 || (isMobile && dy > 80)) onClose()
    touchStart.current = null
  }

  const handleShare = async () => {
    if (!dino) return
    const params = new URLSearchParams({ species: dino.id })
    if (shareLngLat) {
      params.set('lat', String(shareLngLat[1]))
      params.set('lng', String(shareLngLat[0]))
    }
    const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      // Clipboard may be blocked (e.g. insecure context); the toast still shows.
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const open = dino !== null

  // Desktop: right sidebar (slides in from the right). Mobile: bottom sheet
  // (slides up from the bottom). Same content, just reoriented.
  const containerStyle: React.CSSProperties = isMobile
    ? {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: '70vh',
        width: '100%',
        boxSizing: 'border-box',
        padding: '14px 18px 24px',
        background: 'rgba(15, 23, 42, 0.96)',
        color: '#e2e8f0',
        fontFamily: 'system-ui, sans-serif',
        borderRadius: '16px 16px 0 0',
        boxShadow: '0 -8px 24px rgba(0,0,0,0.5)',
        backdropFilter: 'blur(6px)',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        transform: open ? 'translateY(0)' : 'translateY(110%)',
        transition: 'transform 0.3s ease',
        pointerEvents: open ? 'auto' : 'none',
        zIndex: 20,
      }
    : {
        position: 'absolute',
        top: 0,
        right: 0,
        height: '100%',
        width: 340,
        maxWidth: '85vw',
        boxSizing: 'border-box',
        padding: '24px 22px',
        background: 'rgba(15, 23, 42, 0.92)',
        color: '#e2e8f0',
        fontFamily: 'system-ui, sans-serif',
        boxShadow: '-8px 0 24px rgba(0,0,0,0.45)',
        backdropFilter: 'blur(6px)',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        transform: open ? 'translateX(0)' : 'translateX(110%)',
        transition: 'transform 0.3s ease',
        pointerEvents: open ? 'auto' : 'none',
        zIndex: 20,
      }

  return (
    <div style={containerStyle} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {dino && (
        <>
          {isMobile && (
            <div
              style={{
                width: 40,
                height: 4,
                borderRadius: 2,
                background: 'rgba(148,163,184,0.6)',
                margin: '0 auto 12px',
              }}
            />
          )}
          <button
            onClick={onClose}
            aria-label="Close"
            style={{
              position: 'absolute',
              top: 14,
              right: 14,
              width: 30,
              height: 30,
              borderRadius: '50%',
              border: 'none',
              background: 'rgba(148,163,184,0.2)',
              color: '#e2e8f0',
              fontSize: 18,
              cursor: 'pointer',
              lineHeight: 1,
            }}
          >
            ×
          </button>

          <h2 style={{ margin: '0 30px 2px 0', fontSize: 26, fontWeight: 800 }}>{dino.name}</h2>
          <div style={{ fontStyle: 'italic', color: '#94a3b8', marginBottom: 14 }}>{dino.species}</div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
            <Badge text={dino.era} background="rgba(148,163,184,0.25)" />
            <Badge
              text={dino.diet}
              background={DIET_COLOR[dino.diet]}
              style={{ textTransform: 'capitalize' }}
            />
          </div>

          <SizeComparison dino={dino} />

          <FactCarousel
            facts={dino.facts}
            index={factIndex}
            onPrev={() => setFactIndex((i) => (i - 1 + dino.facts.length) % dino.facts.length)}
            onNext={() => setFactIndex((i) => (i + 1) % dino.facts.length)}
          />

          <Timeline era={dino.era} />

          <SoundBoard spec={dino} />

          <dl style={{ margin: '18px 0 0', fontSize: 13, lineHeight: 1.5 }}>
            <Stat label="Length" value={`${dino.lengthM} m`} />
            <Stat label="Height" value={`${dino.heightM} m`} />
            <Stat label="Weight" value={`${dino.weightKg.toLocaleString()} kg`} />
            <Stat label="Speed" value={dino.speed} capitalize />
            <Stat label="Behaviour" value={dino.behavior} capitalize />
            <Stat label="Fossil site" value={dino.fossilSite} />
            <Stat label="Described" value={String(dino.discovered)} />
          </dl>

          <div style={{ display: 'flex', gap: 8, marginTop: 20 }}>
            <button
              onClick={onToggleFollow}
              style={{
                flex: 1,
                padding: '12px 0',
                borderRadius: 10,
                border: 'none',
                background: following ? '#f59e0b' : '#2563eb',
                color: '#fff',
                fontSize: 15,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {following ? '◉ Following' : '▶ Follow'}
            </button>
            <button
              onClick={handleShare}
              style={{
                flex: '0 0 auto',
                padding: '12px 16px',
                borderRadius: 10,
                border: '1px solid rgba(148,163,184,0.5)',
                background: 'rgba(30,41,59,0.8)',
                color: '#e2e8f0',
                fontSize: 15,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ⤴ Share
            </button>
          </div>
        </>
      )}

      {copied && (
        <div
          style={{
            position: 'absolute',
            bottom: 20,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '8px 16px',
            background: 'rgba(34,197,94,0.95)',
            color: '#06210f',
            borderRadius: 8,
            fontSize: 13,
            fontWeight: 700,
            boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
          }}
        >
          Copied!
        </div>
      )}
    </div>
  )
}

function Badge({
  text,
  background,
  style,
}: {
  text: string
  background: string
  style?: React.CSSProperties
}) {
  return (
    <span
      style={{
        padding: '4px 10px',
        borderRadius: 999,
        background,
        color: '#f8fafc',
        fontSize: 12,
        fontWeight: 600,
        ...style,
      }}
    >
      {text}
    </span>
  )
}

function Stat({
  label,
  value,
  capitalize,
}: {
  label: string
  value: string
  capitalize?: boolean
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0' }}>
      <dt style={{ color: '#94a3b8' }}>{label}</dt>
      <dd
        style={{
          margin: 0,
          textAlign: 'right',
          textTransform: capitalize ? 'capitalize' : 'none',
        }}
      >
        {value}
      </dd>
    </div>
  )
}

function FactCarousel({
  facts,
  index,
  onPrev,
  onNext,
}: {
  facts: string[]
  index: number
  onPrev: () => void
  onNext: () => void
}) {
  return (
    <div
      style={{
        marginTop: 18,
        padding: 14,
        borderRadius: 12,
        background: 'rgba(30,41,59,0.7)',
        minHeight: 96,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11, letterSpacing: 1, color: '#94a3b8' }}>DID YOU KNOW?</span>
        <span style={{ fontSize: 11, color: '#94a3b8' }}>
          {index + 1} / {facts.length}
        </span>
      </div>
      <p style={{ margin: '8px 0 12px', fontSize: 14, lineHeight: 1.5 }}>{facts[index]}</p>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <CarouselButton label="‹" onClick={onPrev} />
        <CarouselButton label="›" onClick={onNext} />
      </div>
    </div>
  )
}

function CarouselButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        width: 36,
        height: 28,
        borderRadius: 8,
        border: '1px solid rgba(148,163,184,0.4)',
        background: 'transparent',
        color: '#e2e8f0',
        fontSize: 18,
        cursor: 'pointer',
        lineHeight: 1,
      }}
    >
      {label}
    </button>
  )
}

/**
 * Two diet-coloured silhouettes: a height bar (with a 1.8 m human beside it for
 * scale) and a separate length bar. Heights scale at 7 px/m (capped at 70 px /
 * 10 m); lengths at 5 px/m (capped at 200 px / 40 m).
 */
function SizeComparison({ dino }: { dino: DinoSpec }) {
  const width = 296
  const height = 168
  const color = DIET_COLOR[dino.diet]

  // Height section.
  const heightBaseline = 96
  const pxPerMHeight = 7
  const humanH = HUMAN_HEIGHT_M * pxPerMHeight
  const dinoHeightPx = Math.min(70, dino.heightM * pxPerMHeight)

  // Length section.
  const lengthBarY = 122
  const lengthBarH = 20
  const dinoLengthPx = Math.min(200, dino.lengthM * 5)

  return (
    <svg
      width="100%"
      viewBox={`0 0 ${width} ${height}`}
      style={{ display: 'block', marginBottom: 4 }}
      role="img"
      aria-label="Height and length comparison against a human"
    >
      <line x1={0} y1={heightBaseline} x2={width} y2={heightBaseline} stroke="#475569" strokeWidth={1} />

      {/* Human silhouette for height scale */}
      <rect x={12} y={heightBaseline - humanH} width={10} height={humanH} rx={2} fill="#94a3b8" />
      <circle cx={17} cy={heightBaseline - humanH - 3} r={3.5} fill="#94a3b8" />
      <text x={17} y={heightBaseline + 12} fontSize={9} fill="#94a3b8" textAnchor="middle">
        1.8m
      </text>

      {/* Height silhouette (60 px wide) */}
      <rect x={40} y={heightBaseline - dinoHeightPx} width={60} height={dinoHeightPx} rx={3} fill={color} />
      <text x={70} y={heightBaseline - dinoHeightPx - 6} fontSize={10} fill="#e2e8f0" textAnchor="middle">
        {dino.heightM}m tall
      </text>

      {/* Length silhouette (20 px thick) */}
      <text x={12} y={lengthBarY - 6} fontSize={10} fill="#cbd5e1">
        {dino.lengthM}m long
      </text>
      <rect x={12} y={lengthBarY} width={dinoLengthPx} height={lengthBarH} rx={3} fill={color} />
    </svg>
  )
}

/** A row of synthesised-sound buttons; each species sounds distinct. */
function SoundBoard({ spec }: { spec: DinoSpec }) {
  const buttons: Array<{ label: string; play: (s: DinoSpec) => void }> = [
    { label: 'Roar', play: playRoar },
    { label: 'Call', play: playCall },
    { label: 'Footstep', play: playFootstep },
  ]
  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ fontSize: 11, letterSpacing: 1, color: '#94a3b8', marginBottom: 8 }}>SOUNDS</div>
      <div style={{ display: 'flex', gap: 8 }}>
        {buttons.map((b) => (
          <button
            key={b.label}
            onClick={() => b.play(spec)}
            style={{
              flex: 1,
              padding: '8px 0',
              borderRadius: 8,
              border: '1px solid rgba(148,163,184,0.4)',
              background: 'rgba(30,41,59,0.7)',
              color: '#e2e8f0',
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            {b.label}
          </button>
        ))}
      </div>
    </div>
  )
}

// Mesozoic period boundaries, in millions of years ago.
const MESOZOIC = { start: 252, end: 66 }
const PERIODS = [
  { name: 'Triassic', from: 252, to: 201, color: '#9b5de5' },
  { name: 'Jurassic', from: 201, to: 145, color: '#3a86ff' },
  { name: 'Cretaceous', from: 145, to: 66, color: '#2a9d8f' },
]

/** Extracts a representative "millions of years ago" value from an era string. */
function extractMa(era: string): number {
  const nums = (era.match(/\d+(?:\.\d+)?/g) ?? [])
    .map(Number)
    .filter((n) => n > 0 && n <= MESOZOIC.start)
  if (nums.length === 0) return (MESOZOIC.start + MESOZOIC.end) / 2
  return nums.reduce((s, n) => s + n, 0) / nums.length
}

/** Horizontal Mesozoic timeline with a marker at the species' geological age. */
function Timeline({ era }: { era: string }) {
  const width = 340
  const height = 64
  const barY = 16
  const barH = 16
  const span = MESOZOIC.start - MESOZOIC.end
  const xForMa = (ma: number) => ((MESOZOIC.start - ma) / span) * width

  const ma = extractMa(era)
  const markerX = Math.max(0, Math.min(width, xForMa(ma)))

  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ fontSize: 11, letterSpacing: 1, color: '#94a3b8', marginBottom: 6 }}>
        WHEN THEY LIVED
      </div>
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Mesozoic timeline">
        {PERIODS.map((p) => {
          const x = xForMa(p.from)
          const w = xForMa(p.to) - x
          return (
            <g key={p.name}>
              <rect x={x} y={barY} width={w} height={barH} fill={p.color} opacity={0.65} />
              <text x={x + w / 2} y={barY + barH + 12} fontSize={9} fill="#cbd5e1" textAnchor="middle">
                {p.name}
              </text>
            </g>
          )
        })}

        {/* Age marker */}
        <line x1={markerX} y1={barY - 6} x2={markerX} y2={barY + barH + 2} stroke="#f8fafc" strokeWidth={2} />
        <circle cx={markerX} cy={barY - 8} r={4} fill="#f8fafc" />
        <text x={Math.min(width - 24, Math.max(16, markerX))} y={barY + barH + 26} fontSize={10} fill="#f8fafc" textAnchor="middle">
          ~{Math.round(ma)} Ma
        </text>
      </svg>
    </div>
  )
}
