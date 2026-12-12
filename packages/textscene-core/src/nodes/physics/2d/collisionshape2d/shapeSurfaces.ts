import * as THREE from 'three';
import type { CanvasSurface } from '../../../../r3f/canvasMesh/canvasSurface';
import { markDrawnPrimitive } from '../../../../resources/meshes/godotSurface';
import type { Rgba } from '../../../../godot/math/math';
import type { ShapeDrawing } from '../../../../resources/shapes/shape2d/drawing';
import { shapeLayers, type ShapeLayer } from './shapeLayers';

const FLOATS_PER_COLOUR = 4;

/** The untextured surfaces a node draws its parts as, in draw order, and the release of their geometries. */
export interface ShapeSurfaces {
  readonly surfaces: readonly CanvasSurface[];
  dispose(): void;
}

/** One drawing and the sRGB colour the node draws it in. */
export interface ShapePart {
  drawing: ShapeDrawing;
  colour: Rgba;
}

/** The parts draw in order, each over the one before, as the draw calls of a canvas item do. */
export function shapeSurfaces(parts: readonly ShapePart[]): ShapeSurfaces {
  const geometries = parts.flatMap(({ drawing, colour }) => shapeLayers(drawing, colour)).map(layerGeometry);
  return {
    surfaces: geometries.map((geometry) => ({ geometry, isUntextured: true })),
    dispose: () => geometries.forEach((geometry) => geometry.dispose()),
  };
}

/** A hairline as line segments of one vertex colour, so every layer draws through one material. */
function layerGeometry(layer: ShapeLayer): THREE.BufferGeometry {
  if (layer.kind === 'mesh') return layer.geometry;
  const { r, g, b, a } = layer.colour;
  const vertexCount = layer.positions.length / 3;
  const colours = new Float32Array(vertexCount * FLOATS_PER_COLOUR);
  for (let i = 0; i < vertexCount; i++) colours.set([r, g, b, a], i * FLOATS_PER_COLOUR);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(layer.positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, FLOATS_PER_COLOUR));
  markDrawnPrimitive(geometry, 'lines');
  return geometry;
}
