import * as THREE from 'three';
import { triangulatePolygon } from '../../../../godot/math/triangulate';
import type { Rgba } from '../../../../godot/math/math';
import type { Vector2 } from '../../../../godot/math/vector';
import { godotPolylineToSegments } from '../../../../r3f/gizmo/godotPolylineToSegments';
import { polylineStrokeGeometry, type GeometryBuffers } from '../../../../godot/rendering/canvasPolyline.js';
import {
  roleColour,
  type ColourRole,
  type ShapeCommand,
  type ShapeDrawing,
} from '../../../../resources/shapes/shape2d/drawing';

export type ShapeLayer =
  | { kind: 'mesh'; geometry: THREE.BufferGeometry }
  | { kind: 'hairline'; positions: Float32Array; colour: Rgba };

/** One drawing and the sRGB colour the node draws it in. */
export interface ShapePart {
  drawing: ShapeDrawing;
  colour: Rgba;
}

const FLOATS_PER_COLOUR = 4;

/** A layer before its meshes merge: the buffers of a mesh, not yet a geometry. */
type Piece = { kind: 'mesh'; buffers: GeometryBuffers } | Extract<ShapeLayer, { kind: 'hairline' }>;

function meshOf(positions: number[], colors: number[], indices: number[]): Piece {
  return { kind: 'mesh', buffers: { positions, colors, indices } };
}

/** Null when the polygon does not triangulate: Godot draws nothing then (`renderer_canvas_cull.cpp:1727`). */
function fillLayer(points: readonly Vector2[], role: ColourRole, colour: Rgba): Piece | null {
  const indices = triangulatePolygon(points);
  if (indices.length === 0) return null;
  const { r, g, b, a } = roleColour(role, colour);
  return meshOf(
    points.flatMap(({ x, y }) => [x, -y, 0]),
    points.flatMap(() => [r, g, b, a]),
    indices
  );
}

function hairlineLayer(points: readonly Vector2[], role: ColourRole, colour: Rgba): Piece | null {
  const positions = godotPolylineToSegments(
    points.flatMap(({ x, y }) => [x, y]),
    false
  );
  if (!positions) return null;
  return { kind: 'hairline', positions, colour: roleColour(role, colour) };
}

function strokeLayer(
  points: readonly Vector2[],
  width: number,
  roles: readonly ColourRole[],
  colour: Rgba
): Piece | null {
  const stroke = polylineStrokeGeometry(
    points,
    roles.map((role) => roleColour(role, colour)),
    width,
    false
  );
  if (stroke.indices.length === 0) return null;
  return { kind: 'mesh', buffers: stroke };
}

function pieceOf(command: ShapeCommand, colour: Rgba): Piece | null {
  switch (command.kind) {
    case 'fill':
      return fillLayer(command.points, command.role, colour);
    case 'hairline':
      return hairlineLayer(command.points, command.role, colour);
    case 'stroke':
      return strokeLayer(command.points, command.width, command.roles, colour);
  }
}

/**
 * One mesh for a run of meshes. They blend triangle by triangle in index order, so the one draw
 * looks as the several did, and a concave polygon of a thousand segments stays one layer.
 */
function mergedLayers(pieces: readonly Piece[]): ShapeLayer[] {
  const layers: ShapeLayer[] = [];
  let run: GeometryBuffers = { positions: [], colors: [], indices: [] };
  const flush = () => {
    if (run.indices.length === 0) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(run.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(run.colors, FLOATS_PER_COLOUR));
    geometry.setIndex(run.indices);
    layers.push({ kind: 'mesh', geometry });
    run = { positions: [], colors: [], indices: [] };
  };
  for (const piece of pieces) {
    if (piece.kind === 'hairline') {
      flush();
      layers.push(piece);
      continue;
    }
    const firstVertex = run.positions.length / 3;
    run.positions.push(...piece.buffers.positions);
    run.colors.push(...piece.buffers.colors);
    for (const index of piece.buffers.indices) run.indices.push(firstVertex + index);
  }
  flush();
  return layers;
}

/** The layers of the parts in draw order, in sRGB colours that the material decodes. */
export function shapeLayers(parts: readonly ShapePart[]): ShapeLayer[] {
  return mergedLayers(
    parts.flatMap(({ drawing, colour }) => drawing.flatMap((command) => pieceOf(command, colour) ?? []))
  );
}
