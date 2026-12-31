import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { loaderServing } from '../../../../resources/testing/servingResourceLoader';
import { DispatchedScene } from '../../../../r3f/testing/DispatchedScene';
import {
  describeGizmoToggle,
  describeSelectionBox,
  type GizmoNodeCase,
} from '../../../../r3f/testing/gizmoContract';
import { InsideLockedInstance, type TestRenderer } from '../../../../r3f/testing/GizmoScene';
import { settleLoads } from '../../../../r3f/testing/settleLoads';
import { parseTscnContent } from '../../../../scene/parseScene';
import { animatedPose } from '../../testing/animatedPose.testkit';
import { renderBonePoseScene } from '../../testing/bonePoseScene.testkit';
import { instanceAs } from '../../testing/reactThreeTestInstance';
import { albedoHex, shaderTextOf } from '../../testing/surfaceUniforms';
import { SELECTED_DEPTH_PULL } from '../../skeleton3d/boneGizmo.testkit';
import '../../../../r3f/nodes/index';

const SPHERE = 'SpringBoneCollisionSphere3D';
const CAPSULE = 'SpringBoneCollisionCapsule3D';
const PLANE = 'SpringBoneCollisionPlane3D';

interface Place {
  selectedPath?: string | null;
  showGizmos?: boolean;
  instantiated?: boolean;
}

/** A collider with no skeleton above it, so its gizmo is the only one that draws. */
async function mount(
  type: string,
  properties = '',
  { selectedPath = null, showGizmos = true, instantiated }: Place = {}
) {
  const { sceneGraph, error } = parseTscnContent(
    `[gd_scene format=3]\n[node name="Collider" type="${type}"]\n${properties}`,
    'res://main.tscn'
  );
  if (!sceneGraph) throw new Error(`expected a scene, got ${error}`);
  const renderer = await ReactThreeTestRenderer.create(
    <DispatchedScene
      sceneGraph={sceneGraph}
      loader={loaderServing({})}
      selectedPath={selectedPath}
      showGizmos={showGizmos}
      around={(nodes) => (instantiated ? <InsideLockedInstance>{nodes}</InsideLockedInstance> : nodes)}
    />
  );
  onTestFinished(() => renderer.unmount());
  await settleLoads();
  return renderer;
}

function gizmoOf(renderer: TestRenderer) {
  const { geometry, material } = instanceAs<THREE.LineSegments>(renderer.scene.findByType('LineSegments'));
  const { position, color } = geometry.attributes as Record<string, THREE.BufferAttribute>;
  return {
    material: material as THREE.Material,
    vertexCount: position!.count,
    firstVertex: Array.from(position!.array.slice(0, 3)),
    colors: new Set(
      Array.from({ length: color!.count }, (_, i) =>
        color!.array.slice(i * color!.itemSize, (i + 1) * color!.itemSize).join(' ')
      )
    ),
  };
}

const drawnGizmo = async (...scene: Parameters<typeof mount>) => gizmoOf(await mount(...scene));

describe.each([
  [SPHERE, 'radius = 2.0\n', 96, [0, 2, 0]],
  [CAPSULE, 'radius = 1.0\nheight = 4.0\n', 136, [0, 1, -1]],
  [PLANE, '', 68, [0, 0.5, 0]],
])('<%s>', (type, properties, vertexCount, firstVertex) => {
  const gizmoCase: GizmoNodeCase = {
    nodePath: 'Collider',
    drawnFor: 'every-node',
    mount: (place) => mount(type, properties, place),
  };
  describeGizmoToggle(`<${type}>`, gizmoCase);
  describeSelectionBox(`<${type}>`, gizmoCase, null);

  it('draws its own shape at its own size', async () => {
    const gizmo = await drawnGizmo(type, properties);
    expect(gizmo.vertexCount).toBe(vertexCount);
    gizmo.firstVertex.forEach((value, i) => expect(value).toBeCloseTo(firstVertex[i]!));
  });
});

describe('the colour of a collider gizmo', () => {
  // editor_settings.cpp:903-904
  const OUTSIDE = '153 204 229 255';
  const INSIDE = '229 153 204 255';

  it.each([
    [SPHERE, '', OUTSIDE],
    [SPHERE, 'inside = true\n', INSIDE],
    [CAPSULE, '', OUTSIDE],
    [CAPSULE, 'inside = true\n', INSIDE],
    [PLANE, '', OUTSIDE],
  ])('of a %s with "%s" is %s', async (type, properties, color) => {
    expect((await drawnGizmo(type, properties)).colors).toEqual(new Set([color]));
  });

  // spring_bone_3d_gizmo_plugin.cpp:303
  it('is tinted by the outside colour on both sides while unselected', async () => {
    expect(albedoHex((await drawnGizmo(SPHERE, 'inside = true\n')).material)).toBe('99cce6');
  });

  it('does not turn grey inside an instance the scene does not own', async () => {
    const gizmo = await drawnGizmo(SPHERE, '', { instantiated: true });
    expect(albedoHex(gizmo.material)).toBe('99cce6');
    expect(gizmo.colors).toEqual(new Set([OUTSIDE]));
  });

  it('draws nothing for a radius past the largest float (edge case)', async () => {
    const renderer = await mount(SPHERE, 'radius = 1e39\n');
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(0);
  });

  it('draws over the scene while selected', async () => {
    const { material } = await drawnGizmo(SPHERE, '', { selectedPath: 'Collider' });
    expect(shaderTextOf(material)).toContain(SELECTED_DEPTH_PULL);
  });
});

describe('a collider on a bone', () => {
  const RIG = `[gd_scene format=3]
[node name="Skeleton3D" type="Skeleton3D"]
bones/0/name = "b0"
bones/0/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0)
bones/0/position = Vector3(0, 1, 0)
[node name="Simulator" type="SpringBoneSimulator3D" parent="."]
[node name="Collider" type="SpringBoneCollisionSphere3D" parent="Simulator"]
bone_name = "b0"
position_offset = Vector3(0, 0, 2)
[node name="Child" type="Node3D" parent="Simulator/Collider"]
`;

  it('moves with the pose a clip writes, and carries its children', async () => {
    const { renderer, pushPose } = await renderBonePoseScene(RIG);
    onTestFinished(() => renderer.unmount());
    const childAt = () =>
      instanceAs<THREE.Object3D>(renderer.scene.findAllByProps({ name: 'Child' })[0]!)
        .getWorldPosition(new THREE.Vector3())
        .toArray();
    expect(childAt()).toEqual([0, 1, 2]);

    await pushPose('Skeleton3D', animatedPose('b0', { position: { x: 3, y: 0, z: 0 } }));
    expect(childAt()).toEqual([3, 0, 2]);
  });
});
