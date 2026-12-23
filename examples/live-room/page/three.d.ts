/** Only the parts of three.js used here, and loosely: its own types are another package. */
declare module 'three' {
  type Args = any[];
  class Any { constructor(...a: Args); [k: string]: any }
  export class Color extends Any { setRGB(...c: number[]): this; multiplyScalar(n: number): this }
  export class Vector2 extends Any {}
  export class Vector3 extends Any { add(v: Vector3): this; sub(v: Vector3): this; normalize(): this; distanceTo(v: Vector3): number; lengthSq(): number }
  export class Quaternion extends Any { setFromUnitVectors(a: Vector3, b: Vector3): this }
  export class Object3D extends Any { position: Vector3; quaternion: Quaternion; name: string }
  export class Group extends Object3D {}
  export class Mesh extends Object3D { geometry: { dispose(): void }; material: unknown }
  export class Raycaster extends Any { intersectObjects(list: Object3D[], all: boolean): { object: Object3D }[] }
  export class BoxGeometry extends Any {} export class SphereGeometry extends Any {} export class CapsuleGeometry extends Any {} export class CanvasTexture extends Any {}
  export class MeshBasicMaterial extends Any {} export class MeshStandardMaterial extends Any { dispose(): void }
  export class HemisphereLight extends Object3D {} export class PointLight extends Object3D {} export class PerspectiveCamera extends Object3D {} export class Scene extends Object3D {} export class WebGLRenderer extends Any {}
  export const ACESFilmicToneMapping: number; export const PCFShadowMap: number; export const RepeatWrapping: number; export const SRGBColorSpace: string;
}
