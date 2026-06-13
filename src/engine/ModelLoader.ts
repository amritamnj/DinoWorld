import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { DinoSpec } from '../types/dino'
import { MODEL_MAP } from '../data/modelMap'

/** Placeholder colours keyed by diet (matches the Phase 1 box). */
const DIET_COLOR: Record<DinoSpec['diet'], number> = {
  herbivore: 0x2d6a4f, // dark green
  carnivore: 0x7f1d1d, // dark red
  omnivore: 0x78350f, // dark amber
}

/** Abort a model load that takes longer than this and use the placeholder. */
const LOAD_TIMEOUT_MS = 8000

interface GltfTemplate {
  scene: THREE.Group
  animations: THREE.AnimationClip[]
}

/** Per-species load outcome, surfaced to the debug overlay. */
export interface LoadedModelInfo {
  id: string
  kind: 'gltf' | 'placeholder'
  animations: number
}

/** Total vertex count across all meshes (0 ⇒ empty/broken model). */
function countVertices(root: THREE.Object3D): number {
  let total = 0
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (mesh.isMesh && mesh.geometry) {
      const pos = mesh.geometry.getAttribute('position')
      if (pos) total += pos.count
    }
  })
  return total
}

/**
 * Loads (and caches) the visual model for a dino species, returning a fresh
 * positionable group per call (one per active dino).
 *
 * Resolution order: `MODEL_MAP[spec.id]` → `/models/<file>`, then
 * `spec.modelFile`, otherwise the diet-coloured placeholder box. glTF loads are
 * defensive: an empty model, a load error, or a >8 s stall all fall back to the
 * placeholder, and each outcome is logged to the console.
 */
export class ModelLoader {
  private readonly loader = new GLTFLoader()
  /** Cache of glTF templates, keyed by resolved model URL. */
  private readonly templates = new Map<string, Promise<GltfTemplate>>()
  /** Per-URL load result: did the glTF actually load (vs. fall back)? */
  private readonly templateMeta = new Map<string, { ok: boolean; animations: number }>()
  /** Per-species load outcome for the debug overlay. */
  private readonly loaded = new Map<string, LoadedModelInfo>()
  /** Unit-height (1 m) merged placeholder geometry, built once and shared. */
  private placeholderGeometry: THREE.BufferGeometry | null = null

  loadModel(spec: DinoSpec): Promise<THREE.Group> {
    const url = resolveModelUrl(spec)
    if (!url) {
      this.loaded.set(spec.id, { id: spec.id, kind: 'placeholder', animations: 0 })
      return Promise.resolve(this.placeholderClone(spec))
    }

    return this.getTemplate(url, spec.diet, spec.id).then((tpl) => {
      const realGltf = this.templateMeta.get(url)?.ok === true
      const animated = tpl.animations.length > 0
      // Skinned meshes must be cloned with SkeletonUtils to animate independently.
      const model = (animated ? skeletonClone(tpl.scene) : tpl.scene.clone(true)) as THREE.Group
      this.scaleToHeight(model, spec)
      if (animated) this.setupAnimation(model, tpl.animations)

      this.loaded.set(spec.id, {
        id: spec.id,
        kind: realGltf ? 'gltf' : 'placeholder',
        animations: tpl.animations.length,
      })

      // Real models need orientation fixed; the fallback placeholder does not.
      return realGltf ? this.normalizeOrientation(model) : model
    })
  }

  /** Snapshot of which species resolved to a real glTF vs. a placeholder. */
  getLoadedModels(): LoadedModelInfo[] {
    return [...this.loaded.values()].sort((a, b) => a.id.localeCompare(b.id))
  }

  /**
   * Attempts to load every distinct resolvable model up front, in parallel.
   * Missing files fall back silently to the placeholder, so this never rejects.
   */
  preloadAll(specs: DinoSpec[]): Promise<void> {
    const seen = new Set<string>()
    const jobs: Promise<unknown>[] = []
    for (const spec of specs) {
      const url = resolveModelUrl(spec)
      if (!url || seen.has(url)) continue
      seen.add(url)
      jobs.push(this.getTemplate(url, spec.diet, spec.id))
    }
    return Promise.allSettled(jobs).then(() => undefined)
  }

  // ---- Internals ---------------------------------------------------------

  private setupAnimation(model: THREE.Group, animations: THREE.AnimationClip[]): void {
    const mixer = new THREE.AnimationMixer(model)
    // Quaternius clips are named Walk/Run/Idle/Attack/Death; the /i flag covers
    // both these and lowercase conventions. Idle falls back to the 2nd clip so
    // it stays distinct from walk when there's no explicitly named idle.
    const walk = animations.find((a) => /walk|run/i.test(a.name)) ?? animations[0]
    const idle = animations.find((a) => /idle|stand/i.test(a.name)) ?? animations[1] ?? animations[0]

    const walkAction = mixer.clipAction(walk)
    const idleAction = mixer.clipAction(idle)
    walkAction.play()

    model.userData.mixer = mixer
    model.userData.walkAction = walkAction
    model.userData.idleAction = idleAction
    model.userData.activeAction = walkAction // currently playing clip
  }

  private getTemplate(url: string, diet: DinoSpec['diet'], speciesId: string): Promise<GltfTemplate> {
    let template = this.templates.get(url)
    if (!template) {
      template = this.loadGltf(url, diet, speciesId)
      this.templates.set(url, template)
    }
    return template
  }

  private loadGltf(url: string, diet: DinoSpec['diet'], speciesId: string): Promise<GltfTemplate> {
    return new Promise<GltfTemplate>((resolve) => {
      let settled = false

      const fallback = (reason: string) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        console.warn(`[DinoWorld] Using placeholder for ${speciesId}: ${reason}`)
        this.templateMeta.set(url, { ok: false, animations: 0 })
        this.templates.delete(url) // allow a later working file to retry
        resolve({ scene: this.placeholderGroup(diet), animations: [] })
      }

      const timer = setTimeout(() => fallback('load timed out (>8s)'), LOAD_TIMEOUT_MS)

      this.loader.load(
        url,
        (gltf) => {
          if (settled) return
          const vertexCount = countVertices(gltf.scene)
          if (vertexCount === 0) {
            fallback('empty geometry (0 vertices)')
            return
          }
          settled = true
          clearTimeout(timer)
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              obj.castShadow = true
              obj.receiveShadow = true
            }
          })
          this.templateMeta.set(url, { ok: true, animations: gltf.animations.length })
          console.log(
            `[DinoWorld] Loaded model for ${speciesId} — ${vertexCount} vertices, ${gltf.animations.length} animations`,
          )
          resolve({ scene: gltf.scene, animations: gltf.animations })
        },
        undefined,
        (err) => fallback(`load error (${(err as Error)?.message ?? 'unknown'})`),
      )
    })
  }

  /** A standalone placeholder group sized to the species' real height. */
  private placeholderClone(spec: DinoSpec): THREE.Group {
    const group = this.placeholderGroup(spec.diet)
    this.scaleToHeight(group, spec)
    return group
  }

  private placeholderGroup(diet: DinoSpec['diet']): THREE.Group {
    const group = new THREE.Group()
    // Faint self-illumination keeps placeholders visible at night (Part C); the
    // render loop drives emissiveIntensity from the day/night cycle each frame.
    const material = new THREE.MeshStandardMaterial({
      color: DIET_COLOR[diet],
      emissive: new THREE.Color(DIET_COLOR[diet]),
      emissiveIntensity: 0.3,
    })
    const mesh = new THREE.Mesh(this.getPlaceholderGeometry(), material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData.isPlaceholder = true
    group.add(mesh)
    return group
  }

  /**
   * Body + head boxes merged into a single geometry normalised to 1 m tall with
   * its base at y = 0, so every placeholder dinosaur shares one silhouette.
   */
  private getPlaceholderGeometry(): THREE.BufferGeometry {
    if (this.placeholderGeometry) return this.placeholderGeometry

    const body = new THREE.BoxGeometry(4, 8, 12)
    body.translate(0, 4, 0) // base on the ground
    const head = new THREE.BoxGeometry(2, 2, 3)
    head.translate(0, 9, -4.5)

    const merged = mergeGeometries([body, head], false) ?? body
    merged.scale(1 / 8, 1 / 8, 1 / 8) // normalise to unit (1 m) height
    this.placeholderGeometry = merged
    return merged
  }

  /**
   * Uniformly scales the group so its bounding-box height = spec.heightM.
   *
   * Three.js world units in this project are metres at the scene origin (see
   * coordinates.ts: lngLatToWorld divides by originScale). The Mercator
   * projection is handled by the custom-layer camera matrix, NOT by scaling
   * objects — so we size models directly in metres. multiplyScalar (rather than
   * setScalar) preserves any non-unit base scale baked into the glТF node.
   */
  private scaleToHeight(group: THREE.Group, spec: DinoSpec): void {
    const box = new THREE.Box3().setFromObject(group)
    const size = new THREE.Vector3()
    box.getSize(size)
    if (size.y <= 0) {
      console.warn(`[DinoWorld] ${spec.id}: degenerate bounding box (size.y=${size.y}); not scaled`)
      return
    }

    const targetHeight = Math.max(spec.heightM, 0.0002) // 1 world unit = 1 metre
    group.scale.multiplyScalar(targetHeight / size.y)

    // nativeHeight reveals an inflated/odd bounding box (rig, stray node) that
    // would shrink the visible mesh even though the box scales to heightM.
    console.log(
      `[DinoWorld] ${spec.id}: nativeBox.y=${size.y.toFixed(3)} → ${targetHeight.toFixed(2)} world units (target ${spec.heightM}m)`,
    )
  }

  /**
   * Fixes a freshly-loaded glTF model's orientation (Part A): un-flips it if it
   * loaded upside down, rotates it to face -Z (Poly Pizza / Quaternius export
   * facing +Z), drops its feet to y = 0, and wraps it in a parent group so the
   * outer heading rotation applied by the render layer composes cleanly.
   */
  private normalizeOrientation(model: THREE.Group): THREE.Group {
    const box = new THREE.Box3().setFromObject(model)
    const center = box.getCenter(new THREE.Vector3())

    // 1. Flip if the model's mass sits below the origin (loaded upside down).
    if (center.y < -0.1) model.rotation.x = Math.PI
    // 2. Face -Z (into the scene) to match the heading convention.
    model.rotation.y = Math.PI
    // 3. Sit the feet on the ground plane.
    const box2 = new THREE.Box3().setFromObject(model)
    model.position.y = -box2.min.y

    // 4. Parent group: the render layer rotates this by heading; the base
    //    orientation above stays put on the inner model.
    const wrapper = new THREE.Group()
    wrapper.add(model)
    wrapper.userData = model.userData // preserve mixer / actions
    return wrapper
  }
}

/** Resolve a spec to a model URL via MODEL_MAP, then spec.modelFile, else null. */
function resolveModelUrl(spec: DinoSpec): string | null {
  const mapped = MODEL_MAP[spec.id]
  if (mapped) return `/models/${mapped}`
  const file = spec.modelFile.trim()
  return file.length > 0 ? file : null
}
