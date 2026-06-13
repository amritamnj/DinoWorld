import { useEffect, useRef } from 'react'
import mapboxgl from 'mapbox-gl'
import type { CustomLayerInterface, Map as MapboxMap } from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import * as THREE from 'three'
import { lngLatToWorld, getSceneTransform } from '../utils/coordinates'
import type { Region } from '../types/region'
import type { DinoSpec } from '../types/dino'
import regionsData from '../data/regions.json'
import speciesData from '../data/species.json'

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN

const REGIONS = regionsData as unknown as Region[]
const SPECIES = speciesData as unknown as DinoSpec[]
const DIET_BY_ID = new Map(SPECIES.map((s) => [s.id, s.diet]))

/** Placeholder box colours per diet — matches the street-view dinos. */
const DIET_COLOR: Record<DinoSpec['diet'], number> = {
  herbivore: 0x2d6a4f,
  carnivore: 0x7f1d1d,
  omnivore: 0x78350f,
}

// Globe-view sizes are symbolic, not real metres: the whole Earth fits the
// screen at zoom 1.5, so clusters are scaled up to thousands of km to be
// visible. Tune these if clusters look too big or too small.
const DINO_HEIGHT_M = 500_000
const RING_INNER_M = 550_000
const RING_OUTER_M = 950_000
const CLUSTER_SPREAD_DEG = 2.4
const RING_ALTITUDE_M = 40_000

/** Average a region's polygon ring into a single [lng, lat] centre. */
function regionCenter(region: Region): [number, number] {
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

/**
 * Three.js layer for the globe: a pulsing ring and a small cluster of
 * diet-coloured placeholder dinos at each region centre. Uses the exact Phase 1
 * camera-sync pattern (Mapbox matrix × getSceneTransform), which places content
 * at the correct lng/lat on the globe.
 */
class GlobeClusterLayer implements CustomLayerInterface {
  id = 'globe-cluster-layer'
  type = 'custom' as const
  renderingMode = '3d' as const

  camera = new THREE.PerspectiveCamera()
  scene = new THREE.Scene()
  renderer?: THREE.WebGLRenderer
  map?: MapboxMap

  private readonly rings: THREE.Mesh[] = []
  private readonly dietMaterials = new Map<DinoSpec['diet'], THREE.MeshStandardMaterial>()
  /** When false, the layer stops requesting repaints to save CPU while hidden. */
  running = false

  onAdd(map: MapboxMap, gl: WebGL2RenderingContext) {
    this.map = map

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.4))
    const sun = new THREE.DirectionalLight(0xffffff, 1.6)
    sun.position.set(0, 200, 100)
    this.scene.add(sun)

    REGIONS.forEach((region, i) => {
      const center = regionCenter(region)
      this.addCluster(region, center)
      this.addRing(region, center, i)
    })

    this.renderer = new THREE.WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl,
      alpha: true,
      antialias: true,
    })
    this.renderer.autoClear = false
  }

  private dietMaterial(diet: DinoSpec['diet']): THREE.MeshStandardMaterial {
    let mat = this.dietMaterials.get(diet)
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: DIET_COLOR[diet] })
      this.dietMaterials.set(diet, mat)
    }
    return mat
  }

  private addCluster(region: Region, center: [number, number]) {
    const count = 3 + (Math.abs(hashString(region.id)) % 3) // 3–5 dinos
    const latRad = (center[1] * Math.PI) / 180

    for (let i = 0; i < count; i++) {
      // Colour each cluster dino by one of the region's species' diets.
      const speciesId = region.speciesIds[i % region.speciesIds.length]
      const diet = DIET_BY_ID.get(speciesId) ?? 'herbivore'
      const material = this.dietMaterial(diet)

      const angle = (i / count) * Math.PI * 2
      const dLng = (Math.cos(angle) * CLUSTER_SPREAD_DEG) / Math.max(0.25, Math.cos(latRad))
      const dLat = Math.sin(angle) * CLUSTER_SPREAD_DEG
      const pos = lngLatToWorld([center[0] + dLng, center[1] + dLat], 0)

      const group = new THREE.Group()
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1, 1.4), material)
      body.position.y = 0.5
      group.add(body)
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.4), material)
      head.position.set(0, 1.05, -0.55)
      group.add(head)

      group.scale.setScalar(DINO_HEIGHT_M)
      group.position.copy(pos)
      this.scene.add(group)
    }
  }

  private addRing(region: Region, center: [number, number], index: number) {
    const geometry = new THREE.RingGeometry(RING_INNER_M, RING_OUTER_M, 48)
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(region.ambientColor),
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(geometry, material)
    ring.rotation.x = -Math.PI / 2 // lie flat on the surface
    ring.position.copy(lngLatToWorld(center, RING_ALTITUDE_M))
    ring.userData.phase = (index / REGIONS.length) * Math.PI * 2
    this.scene.add(ring)
    this.rings.push(ring)
  }

  render(gl: WebGL2RenderingContext, matrix: number[]) {
    if (!this.renderer || !this.map) return

    // Pulse rings 1 → 1.5 → 1 over a 2 s cycle.
    const t = performance.now() / 1000
    for (const ring of this.rings) {
      const phase = (ring.userData.phase as number) ?? 0
      const pulse = 1 + 0.25 * (1 - Math.cos(Math.PI * t + phase))
      ring.scale.set(pulse, pulse, pulse)
    }

    const projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(getSceneTransform())
    this.camera.projectionMatrix = projectionMatrix
    this.camera.projectionMatrixInverse.copy(projectionMatrix).invert()

    this.renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight, false)
    this.renderer.resetState()
    this.renderer.render(this.scene, this.camera)

    if (this.running) this.map.triggerRepaint()
  }

  onRemove() {
    this.renderer?.dispose()
  }
}

function hashString(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return h
}

interface GlobeViewProps {
  active: boolean
  onRegionSelect: (regionId: string) => void
  onBack: () => void
}

export default function GlobeView({ active, onRegionSelect, onBack }: GlobeViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapboxMap | null>(null)
  const layerRef = useRef<GlobeClusterLayer | null>(null)
  // Keep the latest callback/visibility without re-running the map-setup effect.
  const onSelectRef = useRef(onRegionSelect)
  onSelectRef.current = onRegionSelect
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    if (!containerRef.current) return

    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: 'mapbox://styles/mapbox/satellite-v9',
      projection: 'globe',
      center: [20, 10],
      zoom: 1.5,
      attributionControl: false,
    })
    mapRef.current = map

    const markers: mapboxgl.Marker[] = []

    map.on('style.load', () => {
      map.setFog({ color: '#242424', 'high-color': '#161616', 'horizon-blend': 0.02 })

      const layer = new GlobeClusterLayer()
      layer.running = activeRef.current
      layerRef.current = layer
      map.addLayer(layer)

      // Floating HTML labels double as the (reliable) click targets.
      for (const region of REGIONS) {
        const center = regionCenter(region)
        const el = document.createElement('div')
        // Note: don't set `transform` here — Mapbox owns it for marker placement.
        el.style.cssText = 'cursor:pointer;font-family:system-ui,sans-serif;user-select:none'
        el.innerHTML = `
          <div style="background:rgba(15,23,42,0.85);color:#ffffff;padding:6px 10px;border-radius:6px;text-align:center;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.5);">
            <div style="font-weight:700;font-size:12px;">${region.displayName}</div>
            <div style="opacity:0.8;font-size:11px;">${region.speciesIds.length} species</div>
          </div>`
        el.addEventListener('click', (e) => {
          e.stopPropagation()
          onSelectRef.current(region.id)
        })
        const marker = new mapboxgl.Marker({ element: el, anchor: 'center' })
          .setLngLat(center)
          .addTo(map)
        markers.push(marker)
      }
    })

    const handleResize = () => map.resize()
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
      for (const m of markers) m.remove()
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [])

  // Resume/pause the pulse loop and refresh sizing when visibility changes.
  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (layer) layer.running = active
    if (active && map) {
      map.resize()
      map.triggerRepaint()
    }
  }, [active])

  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
      <button
        onClick={onBack}
        style={{
          position: 'absolute',
          top: 16,
          left: 16,
          padding: '8px 14px',
          background: 'rgba(15, 23, 42, 0.78)',
          color: '#e2e8f0',
          border: '1px solid rgba(148,163,184,0.4)',
          borderRadius: 8,
          fontFamily: 'monospace',
          fontSize: 13,
          cursor: 'pointer',
          backdropFilter: 'blur(4px)',
        }}
      >
        ← Back
      </button>
    </div>
  )
}
