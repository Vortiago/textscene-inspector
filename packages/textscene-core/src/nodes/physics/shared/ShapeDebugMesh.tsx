import { perObject } from '@textscene/utils/perObject';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Rgba } from '../../../godot/math/math.js';
import { FLOATS_PER_SEGMENT, FLOATS_PER_TRIANGLE, FLOATS_PER_VERTEX } from '../../../godot/math/vector.js';
import { quantizeVertexColor } from '../../../godot/rendering/vertexColorQuantize.js';
import { SHAPE_3D_DEBUG_RENDER_PRIORITY } from '../../../godot/scene/shape3d.js';
import { finitePrimitives } from '../../../r3f/components/finitePrimitives';
import { editorHelperUserData } from '../../../r3f/editorHelpers';
import { useGodotLinearColor } from '../../../r3f/godotColor';
import { useKeptProgramsRef } from '../../../r3f/keptPrograms/keptPrograms';
import { materialProgramInputs } from '../../../r3f/materialProgramInputs';
import { useDisposeOnRelease } from '../../../r3f/useDisposeOnRelease';
import { setDrawPlace } from '../../../shaders/pipeline/drawPlace';
import { NO_RAYCAST } from '../../../shaders/pipeline/noRaycast';
import { setRepeatInstance } from '../../../shaders/pipeline/repeats/repeatSources';
import { transformBox } from '../../../shaders/pipeline/transformBox';
import { debugFillColour } from './debugColor';

// shape_3d.cpp:110-132
const placeLines = (lines: THREE.Object3D | null) => setDrawPlace(lines, { pass: 0, surfaceIndices: [0] });
const placeFaces = (faces: THREE.Object3D | null) => setDrawPlace(faces, { pass: 0, surfaceIndices: [1] });

interface ShapeDebugMeshProps {
  /** Two ends per line. A shape with no line draws no face. */
  lines: Float32Array;
  /** Three corners per triangle, wound clockwise. Null draws the lines alone. */
  faces: Float32Array | null;
  color: Rgba;
}

/**
 * Draws in the scene, so no group above it may set a `renderOrder`.
 *
 * @canonical The Visible Collision Shapes look of a debug mesh
 */
export function ShapeDebugMesh({ lines, faces, color }: ShapeDebugMeshProps) {
  const helperUserData = useMemo(editorHelperUserData, []);
  const lineGeometry = lineGeometryOf(lines);
  const faceGeometry = faces && faceGeometryOf(faces);
  useDisposeOnRelease(lineGeometry);
  useDisposeOnRelease(faceGeometry);
  const group = useRef<THREE.Group>(null);
  const instanceHook = useMemo(
    () => debugInstanceHook(group, [lineGeometry, faceGeometry]),
    [lineGeometry, faceGeometry]
  );
  const lineProgram = useDebugProgram(quantizeVertexColor(color));
  const faceProgram = useDebugProgram(debugFillColour(color));
  const keepPrograms = useKeptProgramsRef();
  if (!lineGeometry) return null;

  return (
    <group ref={group} userData={helperUserData}>
      <lineSegments
        ref={placeLines}
        renderOrder={SHAPE_3D_DEBUG_RENDER_PRIORITY}
        onBeforeRender={instanceHook}
      >
        <primitive object={lineGeometry} attach="geometry" />
        <lineBasicMaterial ref={keepPrograms} key={lineProgram.key} {...lineProgram.props} />
      </lineSegments>
      {faceGeometry && (
        <mesh
          ref={placeFaces}
          renderOrder={SHAPE_3D_DEBUG_RENDER_PRIORITY}
          onBeforeRender={instanceHook}
          raycast={NO_RAYCAST}
        >
          <primitive object={faceGeometry} attach="geometry" />
          {/* Godot's front face winds clockwise, three.js's the other way. */}
          <meshBasicMaterial
            ref={keepPrograms}
            key={faceProgram.key}
            {...faceProgram.props}
            side={THREE.BackSide}
          />
        </mesh>
      )}
    </group>
  );
}

// shape_3d.cpp:100-103
const lineGeometryOf = perObject((lines: Float32Array) => finiteGeometry(lines, FLOATS_PER_SEGMENT));
const faceGeometryOf = perObject((faces: Float32Array) => finiteGeometry(faces, FLOATS_PER_TRIANGLE));

/** The geometry of the finite primitives, or null for none. */
function finiteGeometry(vertices: Float32Array, floatsPerPrimitive: number): THREE.BufferGeometry | null {
  const { positions } = finitePrimitives({ positions: vertices }, floatsPerPrimitive);
  if (positions.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, FLOATS_PER_VERTEX));
  geometry.computeBoundingBox();
  return geometry;
}

// scene_tree.cpp:1019-1038
function useDebugProgram(stored: Rgba) {
  const color = useGodotLinearColor(stored);
  return useMemo(
    () =>
      materialProgramInputs({
        props: { color, opacity: stored.a, transparent: true, depthWrite: false, fog: false },
      }),
    [color, stored.a]
  );
}

/** The hook that makes the lines and the faces one instance, so both sort at the depth of one box. */
function debugInstanceHook(
  group: { readonly current: THREE.Group | null },
  geometries: readonly (THREE.BufferGeometry | null)[]
): THREE.Object3D['onBeforeRender'] {
  const box = new THREE.Box3();
  for (const geometry of geometries) if (geometry) box.union(geometry.boundingBox!);
  const hook = () => {};
  setRepeatInstance(hook, {
    isDrawn: () => true,
    lodIndex: () => 0,
    worldBox: (target) => {
      if (group.current) transformBox(target.copy(box), group.current.matrixWorld);
      else target.makeEmpty();
    },
  });
  return hook;
}
