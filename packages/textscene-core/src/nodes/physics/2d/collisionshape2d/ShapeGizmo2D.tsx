import { useMemo } from 'react';
import * as THREE from 'three';
import type { Rgba } from '../../../../godot/math/math';
import type { ShapeDrawing } from '../../../../resources/shapes/shape2d/drawing';
import { GizmoLine } from '../../../../r3f/components/GizmoLine';
import { GizmoMesh } from '../../../../r3f/components/GizmoMesh';
import { godotColorToLinear } from '../../../../r3f/godotColor';
import { shapeLayers, type ColourEncoding, type ShapeLayer } from './shapeLayers';

/** Each layer draws a step after the one before, and the steps of a drawing stay below 1 (`GizmoMesh.order`). The step does not move when a layer is added. */
const LAYER_ORDER_STEP = 0.001;

/** The channels linear, as an unlit gizmo material reads them, and the alpha as it is. */
const linearColour: ColourEncoding = ({ a, ...channels }) => {
  const { r, g, b } = godotColorToLinear(channels);
  return { r, g, b, a };
};

/** A hairline with the colour its line material takes, made once. */
function withLineColor(layer: ShapeLayer) {
  if (layer.kind === 'mesh') return layer;
  const { r, g, b } = layer.colour;
  return { ...layer, lineColor: new THREE.Color(r, g, b) };
}

/** One drawing and the sRGB colour the node draws it in. */
export interface ShapePart {
  drawing: ShapeDrawing;
  colour: Rgba;
}

/** The parts draw in order, each over the one before, as the draw calls of a canvas item do. */
export function ShapeGizmo2D({ parts }: { parts: readonly ShapePart[] }) {
  const layers = useMemo(
    () =>
      parts.flatMap(({ drawing, colour }) => shapeLayers(drawing, colour, linearColour)).map(withLineColor),
    [parts]
  );

  return layers.map((layer, index) => {
    const order = (index + 1) * LAYER_ORDER_STEP;
    return layer.kind === 'mesh' ? (
      <GizmoMesh key={index} geometry={layer.geometry} color={0xffffff} alpha={1} order={order} />
    ) : (
      <GizmoLine
        key={index}
        positions={layer.positions}
        color={layer.lineColor}
        opacity={layer.colour.a}
        order={order}
      />
    );
  });
}
