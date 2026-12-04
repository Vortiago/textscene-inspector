import * as THREE from 'three';
import type { CanvasSurface } from '../../../../r3f/canvasMesh/canvasSurface';
import { markDrawnPrimitive } from '../../../../resources/meshes/godotSurface';
import { shapeLayers, storedColour, type ShapeLayer } from './shapeLayers';
import type { ShapePart } from './ShapeGizmo2D';

const FLOATS_PER_COLOUR = 4;

/** The surfaces a node draws its parts as, in draw order, and the release of their geometries. */
export interface ShapeSurfaces {
  readonly surfaces: readonly CanvasSurface[];
  dispose(): void;
}

export function shapeSurfaces(parts: readonly ShapePart[]): ShapeSurfaces {
  const geometries = parts
    .flatMap(({ drawing, colour }) => shapeLayers(drawing, colour, storedColour))
    .map(layerGeometry);
  return {
    surfaces: geometries.map((geometry) => ({ geometry })),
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
