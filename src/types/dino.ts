import type * as THREE from 'three'

export interface DinoSpec {
  id: string
  name: string // common name if it exists, else genus
  species: string // full genus + species
  lngLat: [number, number] // spawn coordinate (fossil site center)
  heightM: number // real shoulder/standing height in metres
  lengthM: number // real body length in metres
  weightKg: number // estimated weight in kg
  modelFile: string // glTF/glb path, empty string until a model is supplied
  region: string // region id matching regions.json
  era: string // e.g. "Late Cretaceous (95–93 Ma)"
  diet: 'carnivore' | 'herbivore' | 'omnivore'
  speed: 'slow' | 'medium' | 'fast'
  behavior: 'solitary' | 'herd' | 'pack'
  facts: string[] // exactly 4 facts, each one sentence
  fossilSite: string // e.g. "Winton Formation, Queensland, Australia"
  discovered: number // year first formally described
}

export interface ActiveDino {
  instanceId: string
  spec: DinoSpec
  lngLat: [number, number]
  worldPos: THREE.Vector3 // computed via lngLatToWorld
  heading: number // degrees, direction of travel (0 = north, 90 = east)
  state: 'idle' | 'walking' | 'grazing'
  mesh: THREE.Group | null // null until the model loads
}
