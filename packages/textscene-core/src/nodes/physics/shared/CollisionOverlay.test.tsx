import { describe, expect, it } from 'vitest';
import type { ReactElement, ReactNode } from 'react';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../parser/TscnParser';
import {
  animatedValueKey,
  AnimatedValueProvider,
  useAnimatedValueRegistry,
  type AnimatedValueRegistry,
} from '../../../r3f/contexts/AnimatedValueContext';
import { useSelection, type SelectionContextValue } from '../../../r3f/contexts/SelectionContext';
import { resolvePathFromObject } from '../../../r3f/hooks/resolvePathFromObject';
import { ParentTypeProvider } from '../../../r3f/parentSpaceScope';
import { isUnderEditorHelper } from '../../../r3f/editorHelpers';
import { NodeDispatcher } from '../../../r3f/NodeDispatcher';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { settlePendingLoads } from '../../../r3f/testing/settleLoads';
import { ViewShowProvider } from '../../../r3f/viewShow/ViewShowContext';
import { visibleInTree } from '../../../r3f/visibleInTree';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { setImportedRootClass } from '../../../resources/formats/glb/godotNodes';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import type { ResourceLoader } from '../../../resources/ResourceLoader';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { createPendingProbe } from '../../../resources/testing/pendingProbe';
import { BodyChild } from './BodyChild.testkit';
import { CollisionOverlay } from './CollisionOverlay';
import '../../../r3f/nodes/index';

const CRATE = 'res://crate.glb';

interface MountOptions {
  collisions?: boolean;
  loader?: ResourceLoader;
}

const at = (x: number) => `transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${x}, 0, 0)`;

const SHAPE_LINES: Record<string, string> = {
  CollisionShape3D: 'shape = SubResource("Box")',
  CollisionPolygon3D: 'polygon = PackedVector2Array(0, 0, 1, 0, 0, 1)',
};

const collisionNode = (type: string, parent: string, ...lines: string[]) =>
  `\n[node name="Shape" type="${type}" parent="${parent}"]\n${[SHAPE_LINES[type], ...lines].join('\n')}\n`;

const group = (name: string, type: string, parent: string, ...lines: string[]) =>
  `\n[node name="${name}" type="${type}" parent="${parent}"]\n${lines.join('\n')}\n`;

/** Read from three: the test renderer leaves out what a function attaches. */
function outlinesIn(root: THREE.Object3D): THREE.LineSegments[] {
  const outlines: THREE.LineSegments[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.LineSegments) outlines.push(object);
  });
  return outlines;
}

async function mount(
  nodes: string,
  { collisions = true, loader = createFakeResourceLoader().loader }: MountOptions = {}
) {
  const scene = new TscnParser().parse(
    `[gd_scene format=3]\n[ext_resource type="PackedScene" path="${CRATE}" id="crate"]\n[sub_resource type="BoxShape3D" id="Box"]\n[node name="Root" type="Node3D"]\n${nodes}`
  );
  const probe = createPendingProbe();
  let selection: SelectionContextValue;
  let animated: AnimatedValueRegistry;
  function Observer() {
    selection = useSelection();
    animated = useAnimatedValueRegistry()!;
    return null;
  }
  const tree = (
    <ViewShowProvider show={{ collisions, gizmos: false }}>
      <AnimatedValueProvider>
        <SceneStack scene={scene} loader={loader}>
          <probe.Probe />
          <Observer />
          <NodeDispatcher nodes={scene.nodes} />
        </SceneStack>
      </AnimatedValueProvider>
    </ViewShowProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(tree);
  await settlePendingLoads(probe);
  await renderer.update(tree);
  return {
    renderer,
    selection: selection!,
    animated: animated!,
    outlines: () => outlinesIn(renderer.scene.instance),
  };
}

describe('<CollisionOverlay>', () => {
  async function meshesOf(overlay: ReactElement, Parent = BodyChild) {
    const { scene } = await ReactThreeTestRenderer.create(
      <ViewShowProvider show={{ collisions: true }}>
        <Parent>{overlay}</Parent>
      </ViewShowProvider>
    );
    return scene.findAllByType('Mesh');
  }

  it('draws its children for a node of a body', async () => {
    const overlay = (
      <CollisionOverlay isDisabled={false}>
        <mesh />
      </CollisionOverlay>
    );
    expect(await meshesOf(overlay)).toHaveLength(1);
  });

  it('draws nothing for a disabled node', async () => {
    const overlay = (
      <CollisionOverlay isDisabled>
        <mesh />
      </CollisionOverlay>
    );
    expect(await meshesOf(overlay)).toEqual([]);
  });

  it('draws nothing for the root of a scene', async () => {
    const overlay = (
      <CollisionOverlay isDisabled={false}>
        <mesh />
      </CollisionOverlay>
    );
    const root = ({ children }: { children: ReactNode }) => (
      <ParentTypeProvider value="CollisionShape3D">{children}</ParentTypeProvider>
    );
    expect(await meshesOf(overlay, root)).toEqual([]);
  });
});

const worldX = (object: THREE.Object3D) => object.matrixWorld.elements[12];

describe.each(['CollisionShape3D', 'CollisionPolygon3D'])('the overlay of a %s', (type) => {
  const BODY = group('Body', 'StaticBody3D', '.');

  it('draws below a body, as editor chrome', async () => {
    const [outline, ...others] = (await mount(BODY + collisionNode(type, 'Body'))).outlines();
    expect(others).toEqual([]);
    expect(isUnderEditorHelper(outline!)).toBe(true);
  });

  it('draws nothing with the Collisions toggle off', async () => {
    expect((await mount(BODY + collisionNode(type, 'Body'), { collisions: false })).outlines()).toEqual([]);
  });

  // collision_object_3d.cpp:388
  it('draws nothing for a disabled node', async () => {
    const { outlines } = await mount(BODY + collisionNode(type, 'Body', 'disabled = true'));
    expect(outlines()).toEqual([]);
  });

  it.each(['Area3D', 'RigidBody3D', 'CharacterBody3D', 'AnimatableBody3D', 'VehicleBody3D'])(
    'draws below a %s',
    async (body) => {
      const { outlines } = await mount(group('Body', body, '.') + collisionNode(type, 'Body'));
      expect(outlines()).toHaveLength(1);
    }
  );

  // collision_shape_3d.cpp:83, collision_polygon_3d.cpp:92
  it.each(['Node3D', 'Node', 'CollisionShape3D'])('draws nothing below a %s', async (parent) => {
    const { outlines } = await mount(group('Parent', parent, '.') + collisionNode(type, 'Parent'));
    expect(outlines()).toEqual([]);
  });

  // resource_importer_scene.cpp:3216-3218
  it.each([
    ['RigidBody3D', 1],
    ['Node3D', 0],
  ])('below a GLB whose import makes the root a %s draws %i', async (rootClass, count) => {
    const fake = createFakeResourceLoader();
    const crate = await createGLBMesh(nodesGlb([{ name: 'Part', mesh: 0 }]), NO_SIDECAR);
    setImportedRootClass(crate, rootClass);
    seedGlbInstance(fake, CRATE, crate);
    const instance = '\n[node name="Crate" parent="." instance=ExtResource("crate")]\n';
    const { outlines } = await mount(instance + collisionNode(type, 'Crate'), { loader: fake.loader });
    expect(outlines()).toHaveLength(count);
  });

  it('shows a hidden node', async () => {
    const { outlines } = await mount(BODY + collisionNode(type, 'Body', 'visible = false'));
    expect(outlines().map(visibleInTree)).toEqual([true]);
  });

  it('stands at the node below a hidden ancestor, in the frame that moves it', async () => {
    const { renderer, outlines } = await mount(
      group('Group', 'Node3D', '.', at(2), 'visible = false') +
        group('Body', 'StaticBody3D', 'Group', at(3)) +
        collisionNode(type, 'Group/Body', at(4))
    );
    const [outline] = outlines();
    expect(visibleInTree(outline!)).toBe(true);
    renderer.scene.instance.updateMatrixWorld();
    expect(worldX(outline!)).toBe(9);

    const body = renderer.scene.findByProps({ name: 'Body' }).instance as unknown as THREE.Object3D;
    body.position.x = 10;
    renderer.scene.instance.updateMatrixWorld();
    expect(worldX(outline!)).toBe(16);
  });

  it('gives a click on it to the node', async () => {
    const { outlines, selection } = await mount(BODY + collisionNode(type, 'Body'));
    expect(resolvePathFromObject(outlines()[0], selection.objectPathMap)).toBe('Root/Body/Shape');
  });

  it('follows the `disabled` an animation drives', async () => {
    const { renderer, outlines, animated } = await mount(BODY + collisionNode(type, 'Body'));
    const key = animatedValueKey('Root/Body/Shape', 'disabled');
    await ReactThreeTestRenderer.act(async () => animated.set(key, [1]));
    expect(outlines()).toEqual([]);
    await ReactThreeTestRenderer.act(async () => animated.set(key, [0]));
    expect(outlines()).toHaveLength(1);
    await renderer.unmount();
  });
});
