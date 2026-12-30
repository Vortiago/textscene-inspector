import { useMemo } from 'react';
import * as THREE from 'three';
import {
  SKELETON_3D_GIZMO_SELECTED_SHADER,
  SKELETON_3D_GIZMO_UNSELECTED_MATERIAL,
} from '../../../godot/editors/skeleton3dGizmoMaterials';
import { FLOATS_PER_VERTEX } from '../../../godot/math/vector';
import { GIZMO_RENDER_ORDER, GizmoGroup } from '../../../r3f/components/GizmoGroup';
import type { GizmoVariant } from '../../../r3f/gizmo/gizmoVariant';
import { drawnElementOf } from '../../../r3f/materials/nextPass';
import { SpatialShaderSlot } from '../../../r3f/spatialShader/SpatialShaderSlot';
import { markDrawnPrimitive } from '../../../resources/meshes/godotSurface';
import type { SurfaceShaderSource } from '../../../r3f/spatialShader/surfaceShader';
import { NO_RAYCAST } from '../../../shaders/pipeline/noRaycast';
import { useDisposeOnRelease } from '../../../r3f/useDisposeOnRelease';
import type { BoneGizmoLines } from './boneGizmoLines';

// skeleton_3d_editor_plugin.cpp:1798
const MATERIALS: Record<GizmoVariant, SurfaceShaderSource> = {
  unselected: {
    baseMaterial: {
      materialClass: 'StandardMaterial3D',
      address: null,
      properties: SKELETON_3D_GIZMO_UNSELECTED_MATERIAL,
      resources: {},
    },
  },
  selected: {
    shader: {
      code: SKELETON_3D_GIZMO_SELECTED_SHADER,
      file: 'the selected skeleton gizmo',
      parameters: {},
      textures: {},
    },
    renderPriority: 0,
  },
};

interface BoneGizmoProps {
  lines: BoneGizmoLines;
  /** One bone for each bone of the Skeleton3D, whose matrix moves a vertex from its rest to its pose. */
  skeleton: THREE.Skeleton;
  /** The space the bones pose in: that of the parent, or the world for the joints of a GLB clone. */
  posedIn?: 'parent' | 'world';
  variant: GizmoVariant;
}

export function BoneGizmo({ lines, skeleton, posedIn = 'parent', variant }: BoneGizmoProps) {
  const geometry = useMemo(() => boneGeometry(lines), [lines]);
  useDisposeOnRelease(geometry);
  const { Drawn, skin } = drawnElementOf('lines', skeleton);
  return (
    <GizmoGroup>
      {/* The bounds of the rest pose do not hold the drawn pose, so nothing culls the lines. */}
      <Drawn
        {...skin}
        // skeleton_3d_editor_plugin.cpp:1781
        raycast={NO_RAYCAST}
        matrixWorldAutoUpdate={posedIn === 'parent'}
        onBeforeRender={() => skeleton.update()}
        frustumCulled={false}
        renderOrder={GIZMO_RENDER_ORDER}
      >
        <primitive object={geometry} attach="geometry" />
        <SpatialShaderSlot source={MATERIALS[variant]} skinned />
      </Drawn>
    </GizmoGroup>
  );
}

const WEIGHTS_PER_VERTEX = 4;

function boneGeometry({ positions, colors, bones }: BoneGizmoLines): THREE.BufferGeometry {
  const skinIndices = new Uint16Array(bones.length * WEIGHTS_PER_VERTEX);
  const skinWeights = new Float32Array(skinIndices.length);
  bones.forEach((bone, vertex) => {
    skinIndices[vertex * WEIGHTS_PER_VERTEX] = bone;
    skinWeights[vertex * WEIGHTS_PER_VERTEX] = 1;
  });
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(positions, FLOATS_PER_VERTEX))
    .setAttribute('color', new THREE.BufferAttribute(colors, 3))
    .setAttribute('skinIndex', new THREE.BufferAttribute(skinIndices, WEIGHTS_PER_VERTEX))
    .setAttribute('skinWeight', new THREE.BufferAttribute(skinWeights, WEIGHTS_PER_VERTEX));
  markDrawnPrimitive(geometry, 'lines');
  return geometry;
}
