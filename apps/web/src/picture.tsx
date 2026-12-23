/** A door as its world would have it, for somebody who has to decide about it. */
import { useEffect, useRef, useState } from 'react';
import type { Look } from './hall/seen.ts';

export function DoorPicture({ look }: { look: Look }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    let close: (() => void) | undefined;
    void Promise.all([import('three'), import('./hall/doors3d.ts')])
      .then(([{ DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, WebGLRenderer }, { drawDoor }]) => {
        if (gone || !canvas.current) return;
        const three = new WebGLRenderer({ canvas: canvas.current, antialias: true, alpha: true });
        close = () => three.dispose();
        const scene = new Scene();
        const lamp = new DirectionalLight('#fff', 2);
        lamp.position.set(1, 3, 4);
        scene.add(new HemisphereLight('#fff', '#888', 2), lamp, drawDoor(look).group);
        const camera = new PerspectiveCamera(40, 1, 0.1, 20);
        camera.position.set(1.2, 1.6, 4.8);
        camera.lookAt(0, 1.3, 0);
        three.setPixelRatio(Math.min(2, devicePixelRatio));
        three.setSize(320, 320, false);
        three.render(scene, camera);
      })
      .catch(() => setFailed(true));
    return () => {
      gone = true;
      close?.();
    };
  }, [look]);
  if (failed) return <p>It can’t be drawn on this device.</p>;
  return (
    <canvas ref={canvas} className="picture">
      The door to {look.name}
    </canvas>
  );
}
