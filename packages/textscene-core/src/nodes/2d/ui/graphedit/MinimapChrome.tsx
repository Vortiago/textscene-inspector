/**
 * `<GraphEditMinimapChrome>`: paints `GraphEditMinimap`, the overview panel at the
 * bottom-right of GraphEdit (`scene/gui/graph_edit.cpp:3325-3340`), from the geometry of
 * `minimap.ts`. `_minimap_draw` (`:1807-1891`) draws the panel, the GraphFrames, the
 * GraphNodes, the connections, the camera rect and the resizer icon.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { useMemo } from 'react';
import * as THREE from 'three';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { StyleBoxQuad } from '../../../../r3f/controls/native/StyleBoxQuad';
import { useNodeIcon } from '../../../../r3f/controls/native/useIconTexture';
import { useControlClipPlanes } from '../../../../r3f/controls/native/controlClipping';
import { useCanvasItemMerge } from '../../../../r3f/components/LitCanvasItemPixels';
import { materialProgramInputs } from '../../../../r3f/materialProgramInputs';
import { multiplyModulate, useItemLinearColor, useVertexColorTint } from '../../../../r3f/canvasItemModulate';
import { minimapConnectionLines } from './minimapConnections';
import { polylineStrokeGeometry } from '../../../../godot/rendering/canvasPolyline.js';
import {
  GRAPH_EDIT_ICON_SIZE,
  GRAPH_EDIT_MINIMAP_RESIZER_ICON,
} from '../../../../r3f/controls/native/themeIcons';
import { scaledIconSize } from '../../../../r3f/controls/native/scaledSvgIcon';
import { requiredThemeItem, type InternalThemeItems } from '../../../../r3f/controls/native/themeItems';
import type { Rect2 } from '../../../../godot/math/rect2';
import { BuiltControlItem } from '../shared/BuiltControlItem';
import type { ResolvedConnection } from './connectionEndpoints';
import type { MinimapTransform, GraphScrollBounds, MinimapElement } from './minimap';
import { minimapCameraRect, minimapNodeRect } from './minimap';
import type { Rgba } from '../../../../godot/math/math';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { canvasSubOrders, type CanvasSlot } from '../../../../r3f/canvasItemState';
import { GRAPH_EDIT_MINIMAP_LINE_WIDTH } from '../../../../godot/scene/graphEdit.js';

interface MinimapConnectionsProps {
  connections: readonly ResolvedConnection[];
  transform: MinimapTransform;
  bounds: GraphScrollBounds;
  curvature: number;
  /** `connection_lines_antialiased` (`graph_edit.h:254`, default true), whose only engine reader is this draw. */
  antialiased: boolean;
  /** The minimap opacity, folded onto the inherited tint. */
  lineTint: Rgba;
  renderOrder: number;
}

/**
 * Every connection as one mesh: the polylines are coplanar, share a material and paint in
 * one band, so the draw count does not grow with the graph. The points and colours come from
 * `minimapConnections.ts`, and the stroke from `canvasPolyline.ts` (`:1870-1883`, `:1611`).
 */
function MinimapConnections({
  connections,
  transform,
  bounds,
  curvature,
  antialiased,
  lineTint,
  renderOrder,
}: MinimapConnectionsProps) {
  const clippingPlanes = useControlClipPlanes();
  const canvasItemMerge = useCanvasItemMerge();
  const { vertex: vertexTint, color, opacity, defines } = useVertexColorTint(lineTint);
  const geometry = useMemo(() => {
    const positions: number[] = [];
    const indices: number[] = [];
    const colors: number[] = [];
    for (const line of minimapConnectionLines(connections, transform, bounds, curvature)) {
      const stroke = polylineStrokeGeometry(
        line.points,
        line.colors.map((c) => multiplyModulate(vertexTint, c)),
        GRAPH_EDIT_MINIMAP_LINE_WIDTH,
        antialiased
      );
      const base = positions.length / 3;
      positions.push(...stroke.positions);
      colors.push(...stroke.colors);
      for (const index of stroke.indices) indices.push(base + index);
    }
    if (positions.length === 0) return null;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setIndex(indices);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 4));
    return geo;
  }, [connections, transform, bounds, curvature, antialiased, vertexTint]);
  useDisposeOnRelease(geometry);

  if (!geometry) return null;

  const program = materialProgramInputs({
    props: {
      color,
      opacity,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      defines,
      clippingPlanes: clippingPlanes as THREE.Plane[],
    },
    merge: canvasItemMerge,
  });

  return (
    <CanvasItemGroup renderOrder={renderOrder}>
      <mesh renderOrder={renderOrder}>
        <primitive object={geometry} attach="geometry" />
        <meshBasicMaterial key={program.key} {...program.props} />
      </mesh>
    </CanvasItemGroup>
  );
}

interface GraphEditMinimapProps {
  /** The rect of the minimap panel in GraphEdit's local space. */
  rect: Rect2;
  transform: MinimapTransform;
  bounds: GraphScrollBounds;
  /** Frames first, then nodes, as the two loops of `_minimap_draw` run. */
  elements: readonly MinimapElement[];
  /** `GraphEdit::zoom`, which scales each element's box before conversion (`:1827-1829`). */
  zoom: number;
  scrollOffset: { x: number; y: number };
  graphEditSize: { x: number; y: number };
  /** `minimap->get_modulate().a`. */
  opacity: number;
  /** Every connection `_update_connections` resolved, in GraphEdit's order. */
  connections: readonly ResolvedConnection[];
  /** `connection_lines_curvature`, the same curve the main canvas draws. */
  curvature: number;
  /** `connection_lines_antialiased`. */
  connectionLinesAntialiased: boolean;
  icons: NativeControlComponentProps['solveNode']['icons'];
  /** The internal `GraphEditMinimap`'s own items: `panel`, `camera`, `node` and `resizer_color`. */
  items: InternalThemeItems;
  theme: NativeControlComponentProps['theme'];
  tint: NativeControlComponentProps['tint'];
  slot: CanvasSlot;
  snapToPixels: boolean;
}

/** What `GraphEdit::_minimap_draw` draws after its panel, in order (`graph_edit.cpp:1807-1892`). */
const MINIMAP_PIECES = ['nodes', 'connections', 'camera', 'resizer'] as const;

export function GraphEditMinimapChrome({
  rect,
  transform,
  bounds,
  elements,
  zoom,
  scrollOffset,
  graphEditSize,
  opacity,
  connections,
  curvature,
  connectionLinesAntialiased,
  icons,
  items,
  theme,
  tint,
  slot,
  snapToPixels,
}: GraphEditMinimapProps) {
  const pieces = canvasSubOrders(slot, MINIMAP_PIECES);
  const { scale } = theme;
  const resizerPx = scaledIconSize(GRAPH_EDIT_ICON_SIZE, scale);
  // `minimap->set_modulate(Color(1, 1, 1, minimap_opacity))` (`:3330`) multiplies every draw
  // inside the minimap, so it folds into each sRGB colour before the linear conversion.
  const modulated = useMemo(
    () => multiplyModulate(tint.own, { r: 1, g: 1, b: 1, a: opacity }),
    [tint.own, opacity]
  );

  const panelStyle = requiredThemeItem(items.styleBoxes, 'panel');
  const cameraStyle = requiredThemeItem(items.styleBoxes, 'camera');
  const nodeStyle = requiredThemeItem(items.styleBoxes, 'node');
  const resizerModulate = requiredThemeItem(items.colors, 'resizer_color');

  const resizerTexture = useNodeIcon(icons.resizer, GRAPH_EDIT_MINIMAP_RESIZER_ICON);
  const resizerColor = useItemLinearColor(
    useMemo(() => multiplyModulate(modulated, resizerModulate), [modulated, resizerModulate])
  );
  const resizerOpacity = modulated.a * resizerModulate.a;

  const cameraRect = minimapCameraRect(transform, bounds, scrollOffset, graphEditSize);

  return (
    <BuiltControlItem position={rect} renderOrder={slot.key} snapToPixels={snapToPixels}>
      <StyleBoxQuad
        styleBox={panelStyle}
        color={modulated}
        rect={{ x: 0, y: 0, w: rect.w, h: rect.h }}
        renderOrder={slot.key}
      />

      {elements.map((element) => {
        const nodeRect = minimapNodeRect(transform, bounds, element, zoom);
        // `_minimap_draw` duplicates the `node` box and sets each element's colour on it (`graph_edit.cpp:1832-1840`).
        const style = element.bgColor ? { ...nodeStyle, bgColor: element.bgColor } : nodeStyle;
        return (
          <CanvasItemGroup key={element.key} position={[nodeRect.x, -nodeRect.y, 0]}>
            <StyleBoxQuad
              styleBox={style}
              color={modulated}
              rect={{ x: 0, y: 0, w: nodeRect.w, h: nodeRect.h }}
              renderOrder={pieces.nodes.key}
            />
          </CanvasItemGroup>
        );
      })}

      <MinimapConnections
        connections={connections}
        transform={transform}
        bounds={bounds}
        curvature={curvature}
        antialiased={connectionLinesAntialiased}
        lineTint={modulated}
        renderOrder={pieces.connections.key}
      />

      <CanvasItemGroup position={[cameraRect.x, -cameraRect.y, 0]}>
        <StyleBoxQuad
          styleBox={cameraStyle}
          color={modulated}
          rect={{ x: 0, y: 0, w: cameraRect.w, h: cameraRect.h }}
          renderOrder={pieces.camera.key}
        />
      </CanvasItemGroup>

      <PositionedIcon
        rect={{
          x: 0,
          y: 0,
          w: resizerTexture?.size?.x ?? resizerPx,
          h: resizerTexture?.size?.y ?? resizerPx,
        }}
        texture={resizerTexture}
        color={resizerColor}
        opacity={resizerOpacity}
        renderOrder={pieces.resizer.key}
        canvasKey={pieces.resizer.key}
      />
    </BuiltControlItem>
  );
}
