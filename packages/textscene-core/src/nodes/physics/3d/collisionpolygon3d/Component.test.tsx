import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../../parser/TscnParser';
import { lineOpacities } from '../../../../r3f/testing/GizmoScene';
import { settlePendingLoads } from '../../../../r3f/testing/settleLoads';
import { ViewShowProvider } from '../../../../r3f/viewShow/ViewShowContext';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { createPendingProbe } from '../../../../resources/testing/pendingProbe';
import { BodyChild } from '../../shared/BodyChild.testkit';
import { CollisionPolygon3D } from './Component';

const L_SHAPE = 'polygon = PackedVector2Array(-1, -1, 1, -1, 1, 0, 0, 0, 0, 1, -1, 1)';

const polygonNode = (...lines: string[]) =>
  new TscnParser().parse(
    `[gd_scene format=3]\n[node name="Polygon" type="CollisionPolygon3D"]\n${lines.join('\n')}\n`
  ).nodes[0]!;

/** `node` below a body once the lazy modules have loaded. */
async function drawn(node: React.ReactElement) {
  const probe = createPendingProbe();
  const tree = (
    <ResourceLoaderProvider loader={createFakeResourceLoader().loader}>
      <probe.Probe />
      <ViewShowProvider show={{ collisions: true }}>
        <BodyChild type="CollisionPolygon3D">{node}</BodyChild>
      </ViewShowProvider>
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(tree);
  await settlePendingLoads(probe);
  await renderer.update(tree);
  return renderer;
}

describe('<CollisionPolygon3D>', () => {
  it('draws the outline and the fill of each convex piece in its colour', async () => {
    const node = polygonNode(L_SHAPE, 'debug_color = Color(1, 0, 0, 0.5)');
    const renderer = await drawn(<CollisionPolygon3D node={node} />);
    expect(lineOpacities(renderer)).toEqual([127 / 255, 127 / 255]);
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(2);
  });

  it('draws the outlines alone with debug_fill off', async () => {
    const renderer = await drawn(<CollisionPolygon3D node={polygonNode(L_SHAPE, 'debug_fill = false')} />);
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(2);
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('moves its children, and draws nothing, with no polygon', async () => {
    const node = polygonNode('transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 0)');
    const renderer = await drawn(
      <CollisionPolygon3D node={node}>
        <object3D name="Child" />
      </CollisionPolygon3D>
    );
    renderer.scene.instance.updateMatrixWorld();
    const child = renderer.scene.findByProps({ name: 'Child' }).instance as unknown as THREE.Object3D;
    expect(child.matrixWorld.elements[12]).toBe(3);
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(0);
  });
});
