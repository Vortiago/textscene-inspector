import { describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import type * as THREE from 'three';
import { TscnParser } from '../../../../parser/TscnParser';
import { debugColours, lineOpacities } from '../../../../r3f/testing/GizmoScene';
import { renderSettled } from '../../../../r3f/testing/renderSettled';
import { ViewShowProvider } from '../../../../r3f/viewShow/ViewShowContext';
import { BodyChild } from '../../shared/BodyChild.testkit';
import { SpentScene } from '../../shared/SpentScene.testkit';
import { CollisionPolygon3D } from './Component';

const L_SHAPE = 'polygon = PackedVector2Array(-1, -1, 1, -1, 1, 0, 0, 0, 0, 1, -1, 1)';

const polygonNode = (...lines: string[]) =>
  new TscnParser().parse(
    `[gd_scene format=3]\n[node name="Polygon" type="CollisionPolygon3D"]\n${lines.join('\n')}\n`
  ).nodes[0]!;

/** `node` below a body, with the collisions on. */
const drawn = (node: ReactNode) =>
  renderSettled(
    <ViewShowProvider show={{ collisions: true }}>
      <BodyChild>{node}</BodyChild>
    </ViewShowProvider>
  );

describe('<CollisionPolygon3D>', () => {
  it('draws the outline and the fill of each convex piece in its colour', async () => {
    const node = polygonNode(L_SHAPE, 'debug_color = Color(1, 0, 0, 0.5)');
    const renderer = await drawn(<CollisionPolygon3D node={node} />);
    expect(lineOpacities(renderer)).toEqual([127 / 255, 127 / 255]);
    expect(debugColours(renderer)).toEqual({ lines: ['ff0000', 'ff0000'], fills: ['ff0000', 'ff0000'] });
  });

  it('draws the outlines alone with debug_fill off', async () => {
    const renderer = await drawn(<CollisionPolygon3D node={polygonNode(L_SHAPE, 'debug_fill = false')} />);
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(2);
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('draws nothing in a scene whose polygons took all its work', async () => {
    const renderer = await drawn(
      <SpentScene>
        <CollisionPolygon3D node={polygonNode(L_SHAPE)} />
      </SpentScene>
    );
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(0);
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
