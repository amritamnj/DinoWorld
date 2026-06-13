export interface Region {
  id: string
  displayName: string
  era: string // dominant era label shown in HUD
  biome: 'forest' | 'desert' | 'floodplain' | 'coastal' | 'savanna' | 'alpine'
  bounds: [number, number][] // GeoJSON polygon ring [lng, lat]
  speciesIds: string[]
  ambientColor: string // hex, tints the sky/fog when inside this region
}
