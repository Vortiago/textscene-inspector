import {
  CAPSULE_SHAPE_3D_DEBUG_GRID,
  CYLINDER_SHAPE_3D_DEBUG_GRID,
  SPHERE_SHAPE_3D_DEBUG_GRID,
} from '../../../godot/scene/shape3d';
import type { Plane } from '../../../godot/math/plane.js';
import { storedReal } from '../../../godot/math/real.js';
import { FLOATS_PER_TRIANGLE, FLOATS_PER_VERTEX } from '../../../godot/math/vector.js';
import { worldBoundarySquare } from '../../../godot/scene/worldBoundaryShape.js';
import { buildBoxMeshSurface } from '../../../resources/meshes/boxmesh/build';
import { buildCapsuleMeshSurface } from '../../../resources/meshes/capsulemesh/build';
import { buildCylinderMeshSurface } from '../../../resources/meshes/cylindermesh/build';
import type { GodotSurface } from '../../../resources/meshes/godotSurface';
import { buildSphereMeshSurface } from '../../../resources/meshes/spheremesh/build';
import { decodeBoxShape3D } from '../../../resources/shapes/boxshape3d';
import { decodeCapsuleShape3D } from '../../../resources/shapes/capsuleshape3d';
import { decodeConcavePolygonShape3D } from '../../../resources/shapes/concavepolygonshape3d';
import { decodeCylinderShape3D } from '../../../resources/shapes/cylindershape3d';
import {
  decodeHeightMapShape3D,
  type HeightMapShape3DProperties,
} from '../../../resources/shapes/heightmapshape3d';
import { NO_FLOATS } from '../../../resources/shapes/packedArray';
import { vector3sFlat } from '../../../resources/shapes/packedElements';
import type { Shape3DResource } from '../../../resources/shapes/shape3d';
import { decodeSphereShape3D } from '../../../resources/shapes/sphereshape3d';
import { decodeWorldBoundaryShape3D } from '../../../resources/shapes/worldboundaryshape3d';

function indexedTriangles({ positions, indices }: Pick<GodotSurface, 'positions' | 'indices'>): Float32Array {
  const triangles = new Float32Array(indices.length * FLOATS_PER_VERTEX);
  for (let corner = 0; corner < indices.length; corner += 1) {
    const from = indices[corner]! * FLOATS_PER_VERTEX;
    for (let axis = 0; axis < FLOATS_PER_VERTEX; axis += 1) {
      triangles[corner * FLOATS_PER_VERTEX + axis] = positions[from + axis]!;
    }
  }
  return triangles;
}

// box_shape_3d.cpp:52-68
function boxDebugFaces(data: Shape3DResource['data']): Float32Array {
  const { size } = decodeBoxShape3D(data);
  const box = { size, subdivideWidth: 0, subdivideHeight: 0, subdivideDepth: 0 };
  return indexedTriangles(buildBoxMeshSurface(box, null));
}

// sphere_shape_3d.cpp:58-74
function sphereDebugFaces(data: Shape3DResource['data']): Float32Array {
  const { radius } = decodeSphereShape3D(data);
  const sphere = { radius, height: radius * 2, isHemisphere: false, ...SPHERE_SHAPE_3D_DEBUG_GRID };
  return indexedTriangles(buildSphereMeshSurface(sphere, null));
}

// capsule_shape_3d.cpp:71-87
function capsuleDebugFaces(data: Shape3DResource['data']): Float32Array {
  const capsule = { ...decodeCapsuleShape3D(data), ...CAPSULE_SHAPE_3D_DEBUG_GRID };
  return indexedTriangles(buildCapsuleMeshSurface(capsule, null));
}

// cylinder_shape_3d.cpp:64-80
function cylinderDebugFaces(data: Shape3DResource['data']): Float32Array {
  const { radius, height } = decodeCylinderShape3D(data);
  const cylinder = {
    topRadius: radius,
    bottomRadius: radius,
    height,
    ...CYLINDER_SHAPE_3D_DEBUG_GRID,
    capTop: true,
    capBottom: true,
  };
  return indexedTriangles(buildCylinderMeshSurface(cylinder, null));
}

// concave_polygon_shape_3d.cpp:63-78
function concaveDebugFaces(soup: Float32Array): Float32Array {
  return soup.subarray(0, soup.length - (soup.length % FLOATS_PER_TRIANGLE));
}

// world_boundary_shape_3d.cpp:78-99
function worldBoundaryDebugFaces(plane: Plane): Float32Array {
  const corners = worldBoundarySquare(plane);
  return vector3sFlat([0, 1, 2, 0, 2, 3].map((index) => corners[index]!));
}

// height_map_shape_3d.cpp:86-138
function heightMapDebugFaces({ width, depth, heights }: HeightMapShape3DProperties): Float32Array {
  const triangles = new Float32Array((width - 1) * (depth - 1) * 2 * FLOATS_PER_TRIANGLE);
  const left = storedReal((width - 1) * -0.5);
  const back = storedReal((depth - 1) * -0.5);
  let written = 0;
  const corner = (column: number, row: number) => {
    triangles[written++] = left + column;
    triangles[written++] = heights[row * width + column]!;
    triangles[written++] = back + row;
  };
  for (let row = 0; row < depth - 1; row += 1) {
    for (let column = 0; column < width - 1; column += 1) {
      corner(column, row + 1);
      corner(column, row);
      corner(column + 1, row);
      corner(column, row + 1);
      corner(column + 1, row);
      corner(column + 1, row + 1);
    }
  }
  return triangles;
}

/**
 * Three corners per triangle, clockwise. Null for a convex shape, whose lazy hull gives them.
 *
 * @canonical A shape resource's debug fill triangles
 */
export function shapeDebugFaces({ type, data }: Shape3DResource): Float32Array | null {
  switch (type) {
    case 'BoxShape3D':
      return boxDebugFaces(data);
    case 'SphereShape3D':
      return sphereDebugFaces(data);
    case 'CapsuleShape3D':
      return capsuleDebugFaces(data);
    case 'CylinderShape3D':
      return cylinderDebugFaces(data);
    case 'WorldBoundaryShape3D':
      return worldBoundaryDebugFaces(decodeWorldBoundaryShape3D(data).plane);
    case 'HeightMapShape3D':
      return heightMapDebugFaces(decodeHeightMapShape3D(data));
    case 'ConcavePolygonShape3D':
      return concaveDebugFaces(decodeConcavePolygonShape3D(data).data);
    // separation_ray_shape_3d.cpp:45-47
    case 'SeparationRayShape3D':
      return NO_FLOATS;
    case 'ConvexPolygonShape3D':
      return null;
  }
}
