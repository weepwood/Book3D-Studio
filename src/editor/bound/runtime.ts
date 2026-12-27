import type * as T from 'three'

// Create render objects with the iframe's Three.js constructors. Passing a
// second copy of Three materials into its WebGLRenderer breaks shader caches.
export type Kit=Pick<typeof T,'Group'|'Mesh'|'BufferGeometry'|'BufferAttribute'|'MeshPhongMaterial'|'CanvasTexture'|'Raycaster'|'Vector2'|'Vector3'|'SRGBColorSpace'> & Pick<typeof globalThis,'Float32Array'|'Uint16Array'>
export type Store={
  scene:T.Scene
  camera:T.PerspectiveCamera
  gl:T.WebGLRenderer
  advance:(time:number,effects:boolean)=>void
}
