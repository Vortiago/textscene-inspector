/**
 * A canvas mesh drawer of one triangle for the `CanvasMeshBody` tests: it states its texture, tint,
 * array colour, vertex colours and placement matrix, and draws through the body.
 */
import { useMemo } from 'react';
import type * as THREE from 'three';
import { heading } from '../../parser/testing/parserKit';
import { parseNode2D } from '../../nodes/base/node2d/parser';
import type { TscnNode } from '../../parser/types';
import type { Node2DProperties } from '../../nodes/base/node2d/types';
import { useNodeReference } from '../../resources/reading';
import { useSceneResources } from '../SceneResourcesContext';
import type { Rgba } from '../../godot/math/math';
import { CanvasMeshBody } from './CanvasMeshBody';
import { useCanvasMeshTexture } from './useCanvasMeshTexture';
import { canvasSurfaceGeometry, type CanvasVertexColors } from './canvasSurface';
import type { CanvasRectRegion } from '../canvasShader/canvasCommands';
import { markDrawnPrimitive } from '../../resources/meshes/godotSurface';

export interface DrawerProps {
  texture?: string;
  withoutTexture?: 'white' | 'nothing';
  modulate?: string;
  arrayColor?: Rgba;
  vertexColors?: CanvasVertexColors | null;
  matrix?: THREE.Matrix4;
  /** Draws a second, untextured triangle after the first, as a TouchScreenButton draws its shape. */
  drawsUntextured?: boolean;
  shaderRegion?: CanvasRectRegion;
  /** Draws the triangle's three edges as 1 px lines instead. */
  drawsLines?: boolean;
}

/** A drawer of one triangle, with `vertexColors` naming what its `color` attribute holds, if any. */
export function TestDrawer({
  texture: ref,
  withoutTexture = 'white',
  modulate,
  arrayColor,
  vertexColors = null,
  matrix,
  drawsUntextured = false,
  shaderRegion,
  drawsLines = false,
}: DrawerProps) {
  const node = useMemo((): TscnNode => {
    const properties = parseNode2D(heading('Node2D', { name: 'Item' }), modulate ? { modulate } : {});
    return { rawProperties: {}, name: 'Item', type: 'Node2D', children: [], properties };
  }, [modulate]);
  const props = node.properties as Node2DProperties;
  const texture = useCanvasMeshTexture(props, { reference: useNodeReference(ref, useSceneResources()) });
  const surfaces = useMemo(() => {
    const geometry = canvasSurfaceGeometry({
      positions: new Float32Array([0, 0, 8, 0, 0, 8]),
      uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      colors: vertexColors ? new Float32Array(12).fill(1) : null,
      ...(drawsLines && { indices: [0, 1, 1, 2, 2, 0] }),
    });
    if (drawsLines) markDrawnPrimitive(geometry, 'lines');
    const surface = { geometry, arrayColor, vertexColors: vertexColors ?? undefined, matrix };
    return drawsUntextured ? [surface, { ...surface, isUntextured: true }] : [surface];
  }, [arrayColor, vertexColors, matrix, drawsUntextured, drawsLines]);
  return (
    <CanvasMeshBody
      node={node}
      props={props}
      texture={texture}
      withoutTexture={withoutTexture}
      surfaces={surfaces}
      shaderRegion={shaderRegion}
    />
  );
}
