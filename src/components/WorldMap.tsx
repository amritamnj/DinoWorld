import { useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import type { CustomLayerInterface, Map as MapboxMap, MapMouseEvent } from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import * as THREE from 'three'
import HUD from './HUD'
import type { SpeciesCount } from './HUD'
import InfoPanel from './InfoPanel'
import { SCENE_ORIGIN, getSceneTransform } from '../utils/coordinates'
import type { DinoSpec, ActiveDino } from '../types/dino'
import type { Region } from '../types/region'
import { SpawnEngine } from '../engine/SpawnEngine'
import { DinoAI } from '../engine/DinoAI'
import { ModelLoader } from '../engine/ModelLoader'
import type { LoadedModelInfo } from '../engine/ModelLoader'
import { DayNightCycle } from '../engine/DayNightCycle'
import type { TimeOfDay } from '../engine/DayNightCycle'
import { distanceM } from '../engine/geo'
import { useIsMobile } from '../hooks/useIsMobile'
import { PERF } from '../config/perf'
import MobileControls from './MobileControls'
import speciesData from '../data/species.json'
import regionsData from '../data/regions.json'

// Get your own free Mapbox token at https://account.mapbox.com and put it
// in a .env file as VITE_MAPBOX_TOKEN=your_token_here
mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN

const SPECIES = speciesData as unknown as DinoSpec[]
const REGIONS = regionsData as unknown as Region[]

/** Scroll out past this zoom to drop to the globe overview. */
const GLOBE_ZOOM_THRESHOLD = 4
/** Below this zoom, name labels are hidden (too cluttered). */
const LABEL_MIN_ZOOM = 13
/**
 * Dinos are rendered larger than life so a 2–16 m animal is actually visible
 * among 20–100 m city buildings at street zoom (a creature-AR convention, not a
 * coordinate hack). Bump this if dinos still look too small.
 */
const DINO_DISPLAY_SCALE = 4

/** Bright, high-contrast accent per diet for beacons, rings and labels. */
const DIET_ACCENT: Record<DinoSpec['diet'], string> = {
  herbivore: '#4ade80',
  carnivore: '#f87171',
  omnivore: '#fb923c',
}

function disposeMaterial(material: THREE.Material | THREE.Material[]) {
  if (Array.isArray(material)) material.forEach((m) => m.dispose())
  else material.dispose()
}

// Renders Three.js as a custom Mapbox layer so it shares Mapbox's GL context,
// depth buffer and render loop. Mapbox's own projection `matrix` is combined
// with getSceneTransform() and assigned to camera.projectionMatrix every
// frame, which is what keeps GPS-anchored objects locked in place as the map
// is panned, zoomed and rotated.
class DinoLayer implements CustomLayerInterface {
  id = 'dino-layer'
  type = 'custom' as const
  renderingMode = '3d' as const

  camera = new THREE.PerspectiveCamera()
  scene = new THREE.Scene()
  renderer?: THREE.WebGLRenderer
  map?: MapboxMap
  /** When false the layer stops requesting repaints (paused while on globe). */
  running = true
  /** Set from WorldMap: caps the active pool and throttles simulation on mobile. */
  mobile = false
  maxDinos = 12
  /** Rolling average frame time (ms), surfaced to the debug overlay. */
  avgFrameMs = 16
  private lastFrameNow = 0

  private readonly raycaster = new THREE.Raycaster()
  private readonly meshes = new Map<string, THREE.Group>() // wrapper group per dino
  private readonly labels = new Map<string, mapboxgl.Marker>()
  private readonly loading = new Set<string>()
  private sun!: THREE.DirectionalLight
  private ambient!: THREE.AmbientLight
  private lastTime = 0
  private lastFogUpdate = 0
  private lastNight: boolean | null = null

  constructor(
    private readonly spawnEngine: SpawnEngine,
    private readonly dinoAI: DinoAI,
    private readonly modelLoader: ModelLoader,
    private readonly cycle: DayNightCycle,
  ) {}

  onAdd(map: MapboxMap, gl: WebGL2RenderingContext) {
    this.map = map

    this.ambient = new THREE.AmbientLight(0xffffff, 0.6)
    this.scene.add(this.ambient)

    this.sun = new THREE.DirectionalLight(0xfff5e0, 2.0)
    this.sun.position.set(50, 200, 90)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.width = 1024
    this.sun.shadow.mapSize.height = 1024
    const cam = this.sun.shadow.camera
    cam.near = 1
    cam.far = 2000
    cam.left = -400
    cam.right = 400
    cam.top = 400
    cam.bottom = -400
    this.scene.add(this.sun)

    this.renderer = new THREE.WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl,
      alpha: true,
      antialias: true,
    })
    this.renderer.autoClear = false
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    // Diagnostic: the scene-transform scale converts world-metres → Mercator
    // clip space at the camera level (objects stay sized in metres).
    const sceneScale = new THREE.Vector3().setFromMatrixScale(getSceneTransform())
    console.log('[DinoWorld] Scene transform scale:', sceneScale)
  }

  render(gl: WebGL2RenderingContext, matrix: number[]) {
    if (!this.renderer || !this.map) return

    const now = performance.now()
    // Rolling average of actual frame interval, for the debug overlay.
    const frameMs = this.lastFrameNow ? now - this.lastFrameNow : 16
    this.lastFrameNow = now
    this.avgFrameMs = this.avgFrameMs * 0.9 + frameMs * 0.1

    const elapsed = this.lastTime ? (now - this.lastTime) / 1000 : 0

    // On mobile, throttle the (expensive) simulation to ~30fps. We still render
    // + repaint every Mapbox frame — Mapbox clears the shared canvas each pass,
    // so skipping the Three draw would make dinos flicker.
    const simulate = !(this.mobile && this.lastTime !== 0 && elapsed < 0.033)
    if (simulate) {
      const dt = Math.min(elapsed, 0.1)
      this.lastTime = now

      this.updateLighting()
      this.updateAtmosphere(now)

      // Cap the active pool (6 on mobile, 12 on desktop) before AI/render.
      const dinos = this.spawnEngine.getDinos().slice(0, this.maxDinos)
      this.dinoAI.update(dt, dinos, this.cycle) // sets each mesh's position/rotation
      this.syncMeshesAndLabels(dinos)
      this.applyPerDinoVisuals(dt, dinos)
    }

    // --- Camera sync (unchanged Phase 1 logic) ---
    const projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(getSceneTransform())
    this.camera.projectionMatrix = projectionMatrix
    this.camera.projectionMatrixInverse.copy(projectionMatrix).invert()

    this.renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight, false)
    this.renderer.resetState()
    this.renderer.render(this.scene, this.camera)

    if (this.running) this.map.triggerRepaint()
  }

  onRemove() {
    for (const marker of this.labels.values()) marker.remove()
    this.labels.clear()
    this.renderer?.dispose()
  }

  /** Drives the directional sun and ambient fill from the day/night clock. */
  private updateLighting() {
    const angle = this.cycle.getSunAngle()
    const t = (angle - 90) / 180
    const x = Math.cos(t * Math.PI)
    const y = Math.sin(t * Math.PI)
    this.sun.position.set(x * 220, Math.max(20, y * 260), 90)
    this.sun.intensity = this.cycle.getLightIntensity()
    this.sun.color.set(this.cycle.getLightColor())

    const elevation = Math.max(0, Math.sin(((angle - 90) * Math.PI) / 180))
    this.ambient.intensity = 0.2 + elevation * 0.5
  }

  /** Applies day/night fog + star field + building dimming (throttled). */
  private updateAtmosphere(now: number) {
    if (now - this.lastFogUpdate < 250 || !this.map) return
    this.lastFogUpdate = now

    const night = this.cycle.getTimeOfDay() === 'night'
    try {
      this.map.setFog({
        color: this.cycle.getFogColor(),
        'high-color': this.cycle.getSkyColor(),
        'horizon-blend': night ? 0.08 : 0.02,
        'space-color': '#000000',
        'star-intensity': night ? 0.8 : 0.0,
      })
    } catch {
      // Style not ready yet; try again next tick.
    }

    if (this.lastNight !== night && this.map.getLayer('3d-buildings')) {
      this.map.setPaintProperty('3d-buildings', 'fill-extrusion-opacity', night ? 0.4 : 0.85)
      this.lastNight = night
    }
  }

  /**
   * Keeps scene meshes and HTML name labels in sync with the live pool:
   * spawns wrappers/labels for new dinos, removes them for despawned ones.
   */
  private syncMeshesAndLabels(dinos: ActiveDino[]) {
    const live = new Set<string>()

    for (const dino of dinos) {
      live.add(dino.instanceId)

      // Mesh (loaded asynchronously).
      if (!dino.mesh && !this.loading.has(dino.instanceId)) {
        this.loading.add(dino.instanceId)
        this.modelLoader.loadModel(dino.spec).then((inner) => {
          this.loading.delete(dino.instanceId)
          if (!this.spawnEngine.getDino(dino.instanceId)) return // despawned while loading

          const wrapper = new THREE.Group()
          wrapper.add(inner)
          wrapper.userData.instanceId = dino.instanceId
          if (inner.userData.mixer) {
            wrapper.userData.mixer = inner.userData.mixer
            wrapper.userData.walkAction = inner.userData.walkAction
            wrapper.userData.idleAction = inner.userData.idleAction
          }
          wrapper.userData.activeAction = inner.userData.activeAction
          this.addBeaconAndRing(wrapper, dino.spec)
          wrapper.position.copy(dino.worldPos)
          wrapper.rotation.y = THREE.MathUtils.degToRad(-dino.heading)

          dino.mesh = wrapper
          this.scene.add(wrapper)
          this.meshes.set(dino.instanceId, wrapper)
        })
      }

      // Name label.
      let marker = this.labels.get(dino.instanceId)
      if (!marker) {
        marker = new mapboxgl.Marker({ element: this.createLabel(dino.spec), anchor: 'bottom' })
        marker.setLngLat(dino.lngLat).addTo(this.map!)
        this.labels.set(dino.instanceId, marker)
      } else {
        marker.setLngLat(dino.lngLat)
      }
    }

    // Despawn anything no longer in the (capped) live pool — mesh + label.
    const stale = new Set<string>()
    for (const id of this.meshes.keys()) if (!live.has(id)) stale.add(id)
    for (const id of this.labels.keys()) if (!live.has(id)) stale.add(id)
    for (const id of stale) this.dispatchDino(id)

    // Hide labels when zoomed too far out.
    const show = this.map!.getZoom() >= LABEL_MIN_ZOOM
    for (const marker of this.labels.values()) {
      marker.getElement().style.display = show ? '' : 'none'
    }
  }

  /** Zoom-aware scale, night-glow, beacon brightness + animation, per frame. */
  private applyPerDinoVisuals(dt: number, dinos: ActiveDino[]) {
    // At zoom 14 placeholders scale up; at zoom 17+ they are true size.
    const zoom = this.map!.getZoom()
    const zoomScale = Math.max(1, Math.pow(2, Math.max(0, 17 - zoom)) * 0.5)
    // Oversize every dino for visibility; enlarge further when zoomed out.
    const displayScale = Math.max(DINO_DISPLAY_SCALE, zoomScale)
    // Night glow so BOTH placeholders and real glTF models stay visible (Part C).
    const boost = this.cycle.getEmissiveBoost()
    const beaconOpacity = 0.4 + boost * 0.6

    for (const dino of dinos) {
      const mesh = dino.mesh
      if (!mesh) continue
      mesh.scale.setScalar(displayScale)

      mesh.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return
        const mats = Array.isArray(child.material) ? child.material : [child.material]
        for (const m of mats) {
          const mat = m as THREE.MeshStandardMaterial
          if (!mat?.isMeshStandardMaterial) continue
          if (!mat.userData.originalEmissive) {
            mat.userData.originalEmissive = mat.emissive.clone()
            mat.userData.originalEmissiveIntensity = mat.emissiveIntensity
          }
          // Subtle warm-green self-illumination, scaled by the night factor.
          mat.emissive.set(0x334422)
          mat.emissiveIntensity = boost * 0.4
        }
      })

      const beaconMat = mesh.userData.beaconMaterial as THREE.LineBasicMaterial | undefined
      if (beaconMat) beaconMat.opacity = beaconOpacity

      const mixer = mesh.userData.mixer as THREE.AnimationMixer | undefined
      if (mixer) {
        mixer.update(dt)
        this.switchAnimation(mesh, dino.state)
      }
    }
  }

  /** Crossfade between walk and idle clips based on the dino's state. */
  private switchAnimation(mesh: THREE.Group, state: ActiveDino['state']) {
    const walk = mesh.userData.walkAction as THREE.AnimationAction | undefined
    const idle = mesh.userData.idleAction as THREE.AnimationAction | undefined
    if (!walk || !idle || walk === idle) return

    const to = state === 'walking' ? walk : idle
    const from = (mesh.userData.activeAction as THREE.AnimationAction | undefined) ?? walk
    if (from === to) return

    // Crossfade rather than hard-cut between clips.
    to.reset().play()
    from.crossFadeTo(to, 0.3, true)
    mesh.userData.activeAction = to
  }

  /** Adds a vertical diet-coloured beacon and a ground footprint ring, once. */
  private addBeaconAndRing(wrapper: THREE.Group, spec: DinoSpec) {
    if (wrapper.userData.beaconAdded) return
    const color = new THREE.Color(DIET_ACCENT[spec.diet])

    const beaconGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, spec.heightM * 3, 0),
    ])
    // Beacons render on top of everything (never occluded by buildings).
    const beaconMaterial = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      depthTest: false,
    })
    const beacon = new THREE.Line(beaconGeom, beaconMaterial)
    beacon.renderOrder = 999
    wrapper.add(beacon)

    // Polygon offset keeps the ground ring from z-fighting the map surface.
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(spec.lengthM * 0.6, spec.lengthM * 0.65, 32),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    )
    ring.rotation.x = -Math.PI / 2
    wrapper.add(ring)

    // Tag the per-dino decorations so they can be freed on despawn.
    beacon.userData.disposable = true
    ring.userData.disposable = true
    wrapper.userData.beaconMaterial = beaconMaterial
    wrapper.userData.beaconAdded = true
  }

  /**
   * Despawns one dino in a single place: removes its HTML label and its scene
   * mesh, and frees the GPU buffers it uniquely owns. Shared resources (the
   * cached placeholder geometry, cached glTF template geometry/materials) are
   * left intact — only per-instance decorations and the per-instance
   * placeholder material are disposed.
   */
  private dispatchDino(instanceId: string) {
    const mesh = this.meshes.get(instanceId)
    if (mesh) {
      this.scene.remove(mesh)
      mesh.traverse((obj) => {
        const m = obj as THREE.Mesh | THREE.Line
        if (obj.userData.disposable) {
          // Beacon / ring: per-instance geometry AND material.
          m.geometry?.dispose()
          disposeMaterial((m as THREE.Mesh).material)
        } else if (obj.userData.isPlaceholder) {
          // Placeholder box: shared geometry, but per-instance material.
          disposeMaterial((m as THREE.Mesh).material)
        }
      })
      this.meshes.delete(instanceId)
    }

    const marker = this.labels.get(instanceId)
    if (marker) {
      marker.remove()
      this.labels.delete(instanceId)
    }

    // If the dino is still alive (e.g. capped out by the mobile limit), clear
    // its mesh ref so it can be rebuilt if it re-enters the visible set.
    const dino = this.spawnEngine.getDino(instanceId)
    if (dino) dino.mesh = null
  }

  private createLabel(spec: DinoSpec): HTMLDivElement {
    const el = document.createElement('div')
    el.style.cssText = [
      'background:rgba(0,0,0,0.75)',
      'color:white',
      'padding:2px 6px',
      'border-radius:4px',
      'font-size:11px',
      'font-family:monospace',
      'white-space:nowrap',
      `border-left:3px solid ${DIET_ACCENT[spec.diet]}`,
      'pointer-events:none',
    ].join(';')
    el.textContent = spec.name
    return el
  }

  /**
   * Casts a ray from the clicked screen point into the scene and returns the
   * dino under the cursor, or null.
   */
  pick(point: { x: number; y: number }): ActiveDino | null {
    if (!this.map) return null
    const canvas = this.map.getCanvas()
    const rect = canvas.getBoundingClientRect()
    const ndcX = (point.x / rect.width) * 2 - 1
    const ndcY = -(point.y / rect.height) * 2 + 1

    const near = new THREE.Vector3(ndcX, ndcY, -1).applyMatrix4(this.camera.projectionMatrixInverse)
    const far = new THREE.Vector3(ndcX, ndcY, 1).applyMatrix4(this.camera.projectionMatrixInverse)
    this.raycaster.set(near, far.sub(near).normalize())

    const hits = this.raycaster.intersectObjects([...this.meshes.values()], true)
    if (hits.length === 0) return null

    let obj: THREE.Object3D | null = hits[0].object
    while (obj) {
      const id = obj.userData?.instanceId
      if (typeof id === 'string') return this.spawnEngine.getDino(id) ?? null
      obj = obj.parent
    }
    return null
  }
}

interface Selection {
  spec: DinoSpec
  instanceId: string
}

interface FlyTarget {
  center: [number, number]
  nonce: number
}

interface WorldMapProps {
  active: boolean
  flyTarget: FlyTarget | null
  onRequestGlobe: () => void
}

function buildBreakdown(dinos: ActiveDino[]): SpeciesCount[] {
  const map = new Map<string, SpeciesCount>()
  for (const d of dinos) {
    const existing = map.get(d.spec.id)
    if (existing) existing.count++
    else
      map.set(d.spec.id, {
        id: d.spec.id,
        name: d.spec.name,
        diet: d.spec.diet,
        speed: d.spec.speed,
        count: 1,
      })
  }
  return [...map.values()].sort((a, b) => b.count - a.count)
}

function nearestDino(center: [number, number], dinos: ActiveDino[]): ActiveDino | null {
  let nearest: ActiveDino | null = null
  let best = Infinity
  for (const d of dinos) {
    const dist = distanceM(center, d.lngLat)
    if (dist < best) {
      best = dist
      nearest = d
    }
  }
  return nearest
}

interface DebugData {
  models: LoadedModelInfo[]
  avgFrameMs: number
  activeDinos: number
  region: string | null
}

/** Toggle-with-D debug overlay (Part E): model load state + perf + region. */
function DebugPanel({ data }: { data: DebugData }) {
  const gltf = data.models.filter((m) => m.kind === 'gltf').length
  return (
    <div
      style={{
        position: 'absolute',
        top: 70,
        left: 16,
        maxHeight: '60vh',
        overflowY: 'auto',
        padding: '10px 14px',
        background: 'rgba(2, 6, 23, 0.85)',
        color: '#e2e8f0',
        fontFamily: 'monospace',
        fontSize: 12,
        lineHeight: 1.5,
        borderRadius: 8,
        border: '1px solid rgba(148,163,184,0.3)',
        zIndex: 25,
        pointerEvents: 'auto',
      }}
    >
      <div style={{ fontWeight: 700, marginBottom: 4 }}>
        Models loaded: {gltf}/{data.models.length}
      </div>
      {data.models.map((m) => (
        <div key={m.id} style={{ color: m.kind === 'gltf' ? '#86efac' : '#94a3b8' }}>
          {m.kind === 'gltf' ? `✅ ${m.id} (glTF, ${m.animations} animations)` : `⬜ ${m.id} (placeholder)`}
        </div>
      ))}
      <div style={{ marginTop: 6 }}>Avg frame time: {data.avgFrameMs.toFixed(0)}ms</div>
      <div>Active dinos: {data.activeDinos}</div>
      <div>Region: {data.region ? data.region.toUpperCase() : '—'}</div>
    </div>
  )
}

export default function WorldMap({ active, flyTarget, onRequestGlobe }: WorldMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapboxMap | null>(null)
  const spawnEngineRef = useRef<SpawnEngine | null>(null)
  const layerRef = useRef<DinoLayer | null>(null)
  const modelLoaderRef = useRef<ModelLoader | null>(null)
  const cycleRef = useRef<DayNightCycle | null>(null)
  if (!cycleRef.current) cycleRef.current = new DayNightCycle()
  const suppressGlobeUntilRef = useRef(0)
  const onRequestGlobeRef = useRef(onRequestGlobe)
  onRequestGlobeRef.current = onRequestGlobe

  const [view, setView] = useState({ lng: SCENE_ORIGIN[0], lat: SCENE_ORIGIN[1], zoom: 16 })
  const [regionName, setRegionName] = useState<string | null>(null)
  const [regionEra, setRegionEra] = useState<string | null>(null)
  const [dinoCount, setDinoCount] = useState(0)
  const [breakdown, setBreakdown] = useState<SpeciesCount[]>([])
  const [selected, setSelected] = useState<Selection | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [selectedLngLat, setSelectedLngLat] = useState<[number, number] | null>(null)
  const [followId, setFollowId] = useState<string | null>(null)
  const [clock, setClock] = useState({ timeString: '06:00', timeOfDay: 'morning' as TimeOfDay })
  const isMobile = useIsMobile()
  const [toast, setToast] = useState<string | null>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [showDebug, setShowDebug] = useState(false)
  const [debugData, setDebugData] = useState<DebugData | null>(null)

  const showToast = (message: string) => {
    setToast(message)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToast(null), 4000)
  }

  useEffect(() => {
    if (!containerRef.current) return

    const cycle = cycleRef.current!
    const spawnEngine = new SpawnEngine(REGIONS, SPECIES)
    const dinoAI = new DinoAI()
    const modelLoader = new ModelLoader()
    void modelLoader.preloadAll(SPECIES) // best-effort glTF preload (Part D)
    const layer = new DinoLayer(spawnEngine, dinoAI, modelLoader, cycle)
    spawnEngineRef.current = spawnEngine
    layerRef.current = layer
    modelLoaderRef.current = modelLoader

    // Parse a shared sighting link (?species=&lat=&lng=) before creating the map.
    const params = new URLSearchParams(window.location.search)
    const shareSpecies = params.get('species')
    const shareLat = parseFloat(params.get('lat') ?? '')
    const shareLng = parseFloat(params.get('lng') ?? '')
    const shareTarget =
      shareSpecies && Number.isFinite(shareLat) && Number.isFinite(shareLng)
        ? { species: shareSpecies, center: [shareLng, shareLat] as [number, number] }
        : null

    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: 'mapbox://styles/mapbox/satellite-streets-v12',
      center: shareTarget ? shareTarget.center : SCENE_ORIGIN,
      pitch: 60,
      bearing: 0,
      zoom: 16,
      antialias: true,
    })
    mapRef.current = map

    const handleMove = () => {
      const center = map.getCenter()
      const zoom = map.getZoom()
      setView({ lng: center.lng, lat: center.lat, zoom })

      spawnEngine.update([center.lng, center.lat])
      const region = spawnEngine.getCurrentRegion()
      setRegionName(region ? region.displayName : null)
      setRegionEra(region ? region.era : null)
      const dinos = spawnEngine.getDinos()
      setDinoCount(dinos.length)
      setBreakdown(buildBreakdown(dinos))

      if (zoom < GLOBE_ZOOM_THRESHOLD && Date.now() > suppressGlobeUntilRef.current) {
        onRequestGlobeRef.current()
      }
    }
    map.on('move', handleMove)

    const handleClick = (e: MapMouseEvent) => {
      const dino = layer.pick(e.point)
      if (dino) {
        setSelected({ spec: dino.spec, instanceId: dino.instanceId })
        setPanelOpen(true)
        setFollowId(null)
      } else {
        // Tapping empty map fully deselects.
        setSelected(null)
        setPanelOpen(false)
        setFollowId(null)
      }
    }
    map.on('click', handleClick)

    let sharePoll: ReturnType<typeof setInterval> | null = null

    map.on('style.load', () => {
      map.addLayer({
        id: '3d-buildings',
        source: 'composite',
        'source-layer': 'building',
        type: 'fill-extrusion',
        minzoom: 14,
        paint: {
          'fill-extrusion-color': '#334155',
          'fill-extrusion-height': ['coalesce', ['get', 'height'], 20],
          'fill-extrusion-base': ['coalesce', ['get', 'min_height'], 0],
          'fill-extrusion-opacity': 0.85,
        },
      })

      map.addLayer(layer)
      handleMove() // seed the spawn pool and HUD for the starting position

      // Shared-link: fly to the sighting and open the panel for that species.
      if (shareTarget) {
        suppressGlobeUntilRef.current = Date.now() + 3500
        map.flyTo({ center: shareTarget.center, zoom: 17, pitch: 55, duration: 2000, essential: true })
        // Clear the params so refreshing the page doesn't retrigger this flow.
        window.history.replaceState(null, '', window.location.pathname)

        let tries = 0
        sharePoll = setInterval(() => {
          tries++
          const match = spawnEngine.getDinos().find((d) => d.spec.id === shareTarget.species)
          if (match) {
            setSelected({ spec: match.spec, instanceId: match.instanceId })
            setPanelOpen(true)
            if (sharePoll) clearInterval(sharePoll)
            sharePoll = null
          } else if (tries >= 20) {
            // ~10 s elapsed with no sighting.
            if (sharePoll) clearInterval(sharePoll)
            sharePoll = null
            const name = SPECIES.find((s) => s.id === shareTarget.species)?.name ?? shareTarget.species
            showToast(`${name} not currently visible at this location — try moving around`)
          }
        }, 500)
      }
    })

    const handleResize = () => map.resize()
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
      if (sharePoll) clearInterval(sharePoll)
      map.off('move', handleMove)
      map.off('click', handleClick)
      map.remove()
      mapRef.current = null
      spawnEngineRef.current = null
      layerRef.current = null
      modelLoaderRef.current = null
    }
  }, [])

  // Keyboard shortcuts: T cycles the time of day, D toggles the debug overlay.
  useEffect(() => {
    const presets = [
      { label: 'Night', hour: 22 },
      { label: 'Dawn', hour: 6 },
      { label: 'Morning', hour: 9 },
      { label: 'Noon', hour: 12 },
      { label: 'Dusk', hour: 18 },
    ]
    let timeIndex = -1
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 't' || e.key === 'T') {
        timeIndex = (timeIndex + 1) % presets.length
        const p = presets[timeIndex]
        cycleRef.current?.setManualHour(p.hour)
        console.log(`[DinoWorld] Time set to: ${p.label} (${String(p.hour).padStart(2, '0')}:00)`)
      } else if (e.key === 'd' || e.key === 'D') {
        setShowDebug((v) => !v)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // Poll debug data while the overlay is open.
  useEffect(() => {
    if (!showDebug) return
    const tick = () => {
      setDebugData({
        models: modelLoaderRef.current?.getLoadedModels() ?? [],
        avgFrameMs: layerRef.current?.avgFrameMs ?? 0,
        activeDinos: spawnEngineRef.current?.getDinos().length ?? 0,
        region: regionName,
      })
    }
    tick()
    const id = setInterval(tick, 500)
    return () => clearInterval(id)
  }, [showDebug, regionName])

  // Tick the HUD clock once a second (one real second = one in-world minute).
  useEffect(() => {
    const cycle = cycleRef.current!
    const update = () => setClock({ timeString: cycle.getTimeString(), timeOfDay: cycle.getTimeOfDay() })
    update()
    const interval = setInterval(update, 1000)
    return () => clearInterval(interval)
  }, [])

  // Pause/resume the render loop when this view is hidden/shown.
  useEffect(() => {
    const layer = layerRef.current
    const map = mapRef.current
    if (layer) layer.running = active
    if (active && map) {
      map.resize()
      map.triggerRepaint()
    }
  }, [active])

  // Apply mobile performance limits to the render layer (Part C).
  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    layer.mobile = isMobile
    layer.maxDinos = isMobile ? PERF.MAX_DINOS_MOBILE : PERF.MAX_DINOS
  }, [isMobile])

  // Fly to a region centre when GlobeView selects one.
  useEffect(() => {
    if (!flyTarget) return
    suppressGlobeUntilRef.current = Date.now() + 3500
    mapRef.current?.flyTo({
      center: flyTarget.center,
      zoom: 14,
      pitch: 60,
      bearing: 0,
      duration: 2500,
      essential: true,
    })
  }, [flyTarget])

  // Camera-follow: poll the followed dino's live position every 500 ms.
  useEffect(() => {
    if (!followId) return
    const map = mapRef.current
    const engine = spawnEngineRef.current
    if (!map || !engine) return

    const interval = setInterval(() => {
      const dino = engine.getDino(followId)
      if (!dino) {
        setFollowId(null)
        return
      }
      map.easeTo({ center: dino.lngLat, duration: 480, essential: true })
    }, 500)

    return () => clearInterval(interval)
  }, [followId])

  // Pulsing pin marker that tracks the selected dino (Part F).
  useEffect(() => {
    const map = mapRef.current
    const engine = spawnEngineRef.current
    if (!selected || !map || !engine) {
      setSelectedLngLat(null)
      return
    }

    const root = document.createElement('div')
    const pin = document.createElement('div')
    pin.style.cssText = [
      'width:18px',
      'height:18px',
      'border-radius:50% 50% 50% 0',
      'background:#ef4444',
      'border:2px solid #fff',
      'transform:rotate(-45deg)',
      'box-shadow:0 0 8px rgba(239,68,68,0.9)',
    ].join(';')
    root.appendChild(pin)
    // Pulse the inner element so we don't fight Mapbox's marker transform.
    pin.animate(
      [{ transform: 'rotate(-45deg) scale(1)' }, { transform: 'rotate(-45deg) scale(1.3)' }, { transform: 'rotate(-45deg) scale(1)' }],
      { duration: 1000, iterations: Infinity },
    )

    const marker = new mapboxgl.Marker({ element: root, anchor: 'bottom' })
    const initial = engine.getDino(selected.instanceId)?.lngLat ?? null
    if (initial) {
      marker.setLngLat(initial).addTo(map)
      setSelectedLngLat(initial)
    }

    const interval = setInterval(() => {
      const dino = engine.getDino(selected.instanceId)
      if (dino) {
        marker.setLngLat(dino.lngLat)
        setSelectedLngLat(dino.lngLat)
      }
    }, 200)

    return () => {
      clearInterval(interval)
      marker.remove()
    }
  }, [selected])

  const handleToggleFollow = () => {
    if (!selected) return
    setFollowId((current) => (current === selected.instanceId ? null : selected.instanceId))
  }

  // Collapse the panel but keep the selection/pin so it can be reopened.
  const handleClosePanel = () => {
    setPanelOpen(false)
    setFollowId(null)
  }

  // Mobile [Info] button: toggle the panel for the already-selected dino.
  const handleToggleInfo = () => {
    if (selected) setPanelOpen((open) => !open)
  }

  // Find the nearest dino to the map centre, fly behind it, and follow.
  const handleFindDino = () => {
    const map = mapRef.current
    const engine = spawnEngineRef.current
    if (!map || !engine) return
    const c = map.getCenter()
    const dino = nearestDino([c.lng, c.lat], engine.getDinos())
    if (!dino) return

    map.flyTo({
      center: dino.lngLat,
      zoom: 17,
      pitch: 55,
      bearing: dino.heading + 180,
      duration: 2000,
      essential: true,
    })
    setSelected({ spec: dino.spec, instanceId: dino.instanceId })
    setPanelOpen(true)
    setFollowId(dino.instanceId)
  }

  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh' }}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
      <HUD
        lng={view.lng}
        lat={view.lat}
        zoom={view.zoom}
        regionName={regionName}
        regionEra={regionEra}
        dinoCount={dinoCount}
        breakdown={breakdown}
        timeString={clock.timeString}
        timeOfDay={clock.timeOfDay}
        onGlobe={onRequestGlobe}
        onFindDino={handleFindDino}
      />
      <InfoPanel
        dino={selected && panelOpen ? selected.spec : null}
        following={selected !== null && followId === selected.instanceId}
        shareLngLat={selectedLngLat}
        isMobile={isMobile}
        onClose={handleClosePanel}
        onToggleFollow={handleToggleFollow}
      />
      <MobileControls
        cycle={cycleRef.current!}
        infoEnabled={selected !== null}
        onFind={handleFindDino}
        onGlobe={onRequestGlobe}
        onInfo={handleToggleInfo}
      />
      {showDebug && debugData && <DebugPanel data={debugData} />}
      {toast && (
        <div
          style={{
            position: 'absolute',
            bottom: 28,
            left: '50%',
            transform: 'translateX(-50%)',
            maxWidth: '80vw',
            padding: '10px 18px',
            background: 'rgba(15, 23, 42, 0.92)',
            color: '#e2e8f0',
            border: '1px solid rgba(148,163,184,0.4)',
            borderRadius: 8,
            fontSize: 13,
            fontFamily: 'system-ui, sans-serif',
            textAlign: 'center',
            boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
            pointerEvents: 'none',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  )
}
