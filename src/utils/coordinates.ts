import mapboxgl from 'mapbox-gl'
import * as THREE from 'three'

/**
 * Every GPS-anchored object in the scene is positioned relative to this point.
 * The custom Three.js layer's model transform (see getSceneTransform) anchors
 * the local Three.js coordinate system here, in metres, with +X east, +Y up
 * and +Z south.
 */
export const SCENE_ORIGIN: [number, number] = [151.2093, -33.8688]

const originMercator = mapboxgl.MercatorCoordinate.fromLngLat(SCENE_ORIGIN, 0)
const originScale = originMercator.meterInMercatorCoordinateUnits()
// DIAGNOSTIC (logs once): the Mercator scale lngLatToWorld divides by — i.e. how
// many Mercator units equal 1 metre at the scene origin. World units are metres.
console.log('[DinoWorld] Mercator scale (originScale, mercator units per metre):', originScale)

/**
 * Convert a [lng, lat] coordinate (and optional altitude in metres) into a
 * Three.js world-space position, anchored at SCENE_ORIGIN. This is how every
 * dinosaur's GPS coordinate becomes a 3D scene position.
 *
 * Naively unprojecting screen pixels back into world space (via map.project +
 * camera unprojection) drifts as the map is panned/zoomed/rotated. Instead we
 * convert through Mapbox's MercatorCoordinate space directly, which stays
 * exact under the custom-layer projection matrix applied in getSceneTransform.
 */
export function lngLatToWorld(lngLat: [number, number], altitudeM = 0): THREE.Vector3 {
  const merc = mapboxgl.MercatorCoordinate.fromLngLat(lngLat, altitudeM)
  return new THREE.Vector3(
    (merc.x - originMercator.x) / originScale,
    (merc.z - originMercator.z) / originScale,
    (merc.y - originMercator.y) / originScale,
  )
}

/**
 * Builds the matrix that maps the local (SCENE_ORIGIN-relative, metre-scale)
 * Three.js coordinate space into Mapbox's mercator clip space. Multiply this
 * by the custom layer's render `matrix` to get the Three.js camera's
 * projection matrix for the current frame.
 */
export function getSceneTransform(): THREE.Matrix4 {
  const rotateX = new THREE.Matrix4().makeRotationX(Math.PI / 2)
  return new THREE.Matrix4()
    .makeTranslation(originMercator.x, originMercator.y, originMercator.z)
    .scale(new THREE.Vector3(originScale, -originScale, originScale))
    .multiply(rotateX)
}
