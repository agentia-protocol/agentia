/** Somebody's avatar, drawn. The file comes from the hall's own host, which wrote it itself: parts with a plain color each, and nothing else. */
import { Color, Mesh, MeshStandardMaterial, type Group } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
export async function figureOf(file: ArrayBuffer): Promise<Group> {
  const { scene } = await loader.parseAsync(file, '');
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.computeVertexNormals();
    const { color } = o.material as MeshStandardMaterial;
    o.material = new MeshStandardMaterial({ color, roughness: 0.88 });
  });
  return scene;
}
export function paint(figure: Group, colors: Record<string, string>) {
  figure.traverse((o) => {
    const color = colors[o.name];
    if (o instanceof Mesh && color) (o.material as MeshStandardMaterial).color = new Color(color);
  });
}
