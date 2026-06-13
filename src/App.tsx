import { useState } from 'react'
import WorldMap from './components/WorldMap'
import GlobeView from './components/GlobeView'
import type { Region } from './types/region'
import regionsData from './data/regions.json'

const REGIONS = regionsData as unknown as Region[]

interface FlyTarget {
  center: [number, number]
  nonce: number
}

type ViewMode = 'street' | 'globe'

/** Average a region's polygon ring into its [lng, lat] centre. */
function regionCenterById(id: string): [number, number] | null {
  const region = REGIONS.find((r) => r.id === id)
  if (!region) return null
  const pts = region.bounds
  const ring =
    pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
      ? pts.slice(0, -1)
      : pts
  let lng = 0
  let lat = 0
  for (const [x, y] of ring) {
    lng += x
    lat += y
  }
  return [lng / ring.length, lat / ring.length]
}

function App() {
  const [mode, setMode] = useState<ViewMode>('street')
  const [flyTarget, setFlyTarget] = useState<FlyTarget | null>(null)

  const showGlobe = () => setMode('globe')

  // Globe → street: resolve the region centre, fly the street map there.
  const handleRegionSelect = (regionId: string) => {
    const center = regionCenterById(regionId)
    if (center) setFlyTarget({ center, nonce: Date.now() })
    setMode('street')
  }

  const streetActive = mode === 'street'

  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh', overflow: 'hidden' }}>
      <Fade visible={streetActive}>
        <WorldMap active={streetActive} flyTarget={flyTarget} onRequestGlobe={showGlobe} />
      </Fade>
      <Fade visible={!streetActive}>
        <GlobeView
          active={!streetActive}
          onRegionSelect={handleRegionSelect}
          onBack={() => setMode('street')}
        />
      </Fade>
    </div>
  )
}

/** Cross-fading full-screen container (0.4 s opacity transition). */
function Fade({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity: visible ? 1 : 0,
        transition: 'opacity 0.4s ease',
        pointerEvents: visible ? 'auto' : 'none',
      }}
    >
      {children}
    </div>
  )
}

export default App
