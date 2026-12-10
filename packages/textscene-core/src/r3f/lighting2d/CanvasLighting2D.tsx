/**
 * The 2D stage's light pass, and the entry point for the declarations a light, an item and a mesh
 * make to the pass above them. The stage runs its pass as the light step of the canvas frame
 * (`canvasFrameSequence.ts`). `CanvasLightPass.tsx` is the pass itself, which a SubViewport hosts too.
 */

import type { CanvasColorSpace } from '../canvasColorSpace.js';
import { useCallback, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { useCanvasLightPass } from '../world2D/canvasFrameSequence.js';
import { CanvasLightPass } from './CanvasLightPass.js';
import { stageClip, type CanvasClip, type LightPassHost } from './lightPassHost.js';
import type { Rgba } from '../../godot/math/math.js';

export { useCanvasLighting2D, type CanvasLighting2D } from './lightPassContext.js';
export {
  useCapItemLights,
  usePassMeshRef,
  useRegisterCanvasLight2D,
  useItemListReads,
  useRegisterLitItem,
} from './lightPassDeclarations.js';

function useStageLightPassHost(): LightPassHost {
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  return useMemo<LightPassHost>(() => {
    let clip: CanvasClip | null = null;
    return {
      canvasPath: null,
      scene,
      camera,
      run: { current: null },
      /** @perFrame */
      readBufferSize: (out) => gl.getDrawingBufferSize(out),
      readClip: () => (clip = stageClip(orthographic(camera), clip)),
    };
  }, [scene, camera, gl]);
}

/** R3F mounts its default perspective camera first, so the stage's camera is checked at a frame. */
function orthographic(camera: THREE.Camera): THREE.OrthographicCamera {
  if (camera instanceof THREE.OrthographicCamera) return camera;
  throw new Error(`the 2D stage's light pass needs an orthographic camera, got ${camera.type}`);
}

interface CanvasLighting2DProviderProps {
  /** The canvas tint, where `S` starts for an ordinary item: `CanvasLightPass` says why. */
  canvasModulate: Rgba;
  /** The space the canvas draws in, which the pass provides to its items. */
  space: CanvasColorSpace;
  children: ReactNode;
}

export function CanvasLighting2DProvider({ canvasModulate, space, children }: CanvasLighting2DProviderProps) {
  const host = useStageLightPassHost();
  const runLightPass = useCallback(() => host.run.current?.(), [host]);
  useCanvasLightPass(runLightPass);
  return (
    <CanvasLightPass host={host} canvasModulate={canvasModulate} space={space}>
      {children}
    </CanvasLightPass>
  );
}
