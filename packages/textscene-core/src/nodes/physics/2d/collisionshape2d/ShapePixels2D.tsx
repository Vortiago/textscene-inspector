import { useMemo } from 'react';
import * as THREE from 'three';
import type { CanvasItemBody } from '../../../../r3f/components/CanvasItem2D';
import { CanvasSurfaceMaterial } from '../../../../r3f/canvasMesh/CanvasSurfaceMaterial';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { shapeLayers, storedColour, type ShapeLayer } from './shapeLayers';
import type { ShapePart } from './ShapeGizmo2D';

const FLOATS_PER_COLOUR = 4;

/** The parts drawn as the node's own pixels, which the 2D lights reach (`collision_shape_2d.cpp:85-88`). */
export function ShapePixels2D({ parts, drawn }: { parts: readonly ShapePart[]; drawn: CanvasItemBody }) {
  const geometries = useMemo(
    () =>
      parts.flatMap(({ drawing, colour }) => shapeLayers(drawing, colour, storedColour)).map(layerGeometry),
    [parts]
  );
  // Ordered inside the item's group, as the item's draw calls run.
  return geometries.map((geometry, index) => (
    <LayerPixels key={index} geometry={geometry} order={index} drawn={drawn} />
  ));
}

function LayerPixels({
  geometry,
  order,
  drawn: { tint, pixelMaterial },
}: {
  geometry: THREE.BufferGeometry;
  order: number;
  drawn: CanvasItemBody;
}) {
  useDisposeOnRelease(geometry);
  const Draw = geometry.getIndex() ? 'mesh' : 'lineSegments';
  return (
    <Draw renderOrder={order}>
      <primitive object={geometry} attach="geometry" />
      <CanvasSurfaceMaterial
        map={null}
        color={tint.color}
        opacity={tint.opacity}
        vertexColors="stored"
        drawsPoints={false}
        pixelMaterial={pixelMaterial}
      />
    </Draw>
  );
}

/** A hairline as segments of one vertex colour, so every layer draws through the same material. */
function layerGeometry(layer: ShapeLayer): THREE.BufferGeometry {
  if (layer.kind === 'mesh') return layer.geometry;
  const { r, g, b, a } = layer.colour;
  const vertexCount = layer.positions.length / 3;
  const colours = new Float32Array(vertexCount * FLOATS_PER_COLOUR);
  for (let i = 0; i < vertexCount; i++) colours.set([r, g, b, a], i * FLOATS_PER_COLOUR);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(layer.positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, FLOATS_PER_COLOUR));
  return geometry;
}
