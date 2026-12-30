import type * as THREE from 'three';
import { useControlClipPlanes } from '../../../../r3f/controls/native/controlClipping';
import { canvasMapProps } from '../../../../r3f/canvas2DTextureDecode';
import { useCanvasItemMerge } from '../../../../r3f/components/LitCanvasItemPixels';
import { materialProgramInputs, type ProgramInjection } from '../../../../r3f/materialProgramInputs';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { useCanvasColorSpace } from '../../../../r3f/canvasColorSpace';

interface TexturedFillMeshProps {
  /** In Godot pixels, y down, from the origin of the group around it. Disposed with the mesh. */
  geometry: THREE.BufferGeometry;
  injection?: ProgramInjection;
  texture: THREE.Texture;
  /** Already linear, as `ControlQuad`'s `color` prop expects. */
  color: THREE.Color;
  opacity: number;
  renderOrder: number;
}

export function TexturedFillMesh({
  geometry,
  injection,
  texture,
  color,
  opacity,
  renderOrder,
}: TexturedFillMeshProps) {
  const clippingPlanes = useControlClipPlanes();
  const canvasItemMerge = useCanvasItemMerge();
  const canvasSpace = useCanvasColorSpace();

  // R3F does not auto-dispose a geometry passed through `attach`.
  useDisposeOnRelease(geometry);

  const program = materialProgramInputs({
    props: {
      ...canvasMapProps(texture, canvasSpace),
      injection,
      color,
      opacity,
      transparent: true,
      depthWrite: false,
      clippingPlanes: clippingPlanes as THREE.Plane[],
    },
    merge: canvasItemMerge,
  });

  return (
    <group scale={[1, -1, 1]} renderOrder={renderOrder}>
      <mesh renderOrder={renderOrder}>
        <primitive object={geometry} attach="geometry" />
        <meshBasicMaterial key={program.key} {...program.props} />
      </mesh>
    </group>
  );
}
