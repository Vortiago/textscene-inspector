import * as THREE from 'three';
import { RECTANGULAR_LINES, writeLineViewport } from '../../canvasMesh/rectangularLineDraw';
import { useCanvasItemMerge } from '../../components/LitCanvasItemPixels';
import { materialProgramInputs } from '../../materialProgramInputs';
import { rectangularLines } from '../../../shaders/canvas/rectangularLines';
import { useControlClipPlanes } from './controlClipping';

interface HairlineQuadProps {
  axis: keyof typeof UNIT_LINES;
  /** The line's place on its cross axis. */
  atPx: number;
  /** Where the line starts along its own axis. */
  startPx?: number;
  lengthPx: number;
  color: THREE.Color;
  opacity: number;
  renderOrder: number;
}

/** Shared by every line, which a mesh places and scales. */
const UNIT_LINES = { horizontal: unitLineTo(1, 0), vertical: unitLineTo(0, -1) };

/** @canonical Draw a `draw_line` without a width inside a native control */
export function HairlineQuad({
  axis,
  atPx,
  startPx = 0,
  lengthPx,
  color,
  opacity,
  renderOrder,
}: HairlineQuadProps) {
  const isVertical = axis === 'vertical';
  // renderer_canvas_cull.cpp:754-763
  const program = materialProgramInputs({
    props: {
      injection: RECTANGULAR_LINES,
      color,
      opacity,
      transparent: true,
      depthWrite: false,
      clippingPlanes: useControlClipPlanes() as THREE.Plane[],
    },
    merge: useCanvasItemMerge(),
  });
  return (
    <mesh
      position={isVertical ? [atPx, -startPx, 0] : [startPx, -atPx, 0]}
      scale={isVertical ? [1, lengthPx, 1] : [lengthPx, 1, 1]}
      renderOrder={renderOrder}
      onBeforeRender={writeLineViewport}
    >
      <primitive object={UNIT_LINES[axis]} attach="geometry" />
      <meshBasicMaterial key={program.key} {...program.props} />
    </mesh>
  );
}

function unitLineTo(x: number, y: number): THREE.BufferGeometry {
  const line = new THREE.BufferGeometry();
  line.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, x, y, 0], 3));
  return rectangularLines(line);
}
