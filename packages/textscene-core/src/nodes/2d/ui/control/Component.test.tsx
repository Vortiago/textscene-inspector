/**
 * <Control>: alone it draws nothing, whatever its transform says.
 * Through `ControlCanvasWalker` and the real registry, its children still render,
 * and the walker's rotate and scale about the pivot reaches the node.
 */
import { afterEach, describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type * as THREE from 'three';
import {
  transform2DGetRotation,
  transform2DXform,
  type Transform2DColumns,
} from '../../../../godot/math/transform2d';
import { transform2DFromThreeMatrix } from '../../../../r3f/node2dTransform';
import type { TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import {
  controlSolverRegistry,
  type ContainerLayoutFn,
} from '../../../../r3f/controls/native/solverRegistry';
import { ControlCanvasWalker } from '../../../../r3f/controls/native/ControlCanvasWalker';
import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import { Control } from './Component';
import { painterEnv } from '../../../../r3f/controls/native/testing/painterProps';
import { controlNode, solveNode as emptySolveNode } from '../../../../r3f/controls/native/testing/solveNode';

const VIEWPORT: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };
const THEME = nativeTheme(1);

function solveNode(
  path: string,
  type: string,
  properties: Record<string, unknown>,
  children: SolveNode[] = []
): SolveNode {
  const name = path.split('/').pop()!;
  const tscnNode: TscnNode = controlNode(name, type, { name, ...properties });
  return { ...emptySolveNode(), path, node: tscnNode, children };
}

interface WrapperInstance {
  name: string;
  visible: boolean;
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  scale: { x: number; y: number; z: number };
  matrix: THREE.Matrix4;
  updateMatrix: () => void;
}

/** The Godot transform of the one group that holds a Control's own rotation, scale and pivot. */
function ownTransformOf(groups: WrapperInstance[]): Transform2DColumns {
  const own = groups.filter((g) => 'skew' in g);
  expect(own).toHaveLength(1);
  own[0]!.updateMatrix();
  return transform2DFromThreeMatrix(own[0]!.matrix);
}

function allGroups(scene: {
  findAllByType: (t: string) => { instance: WrapperInstance }[];
}): WrapperInstance[] {
  return scene.findAllByType('Group').map((g) => g.instance);
}

function namedGroup(scene: { findAllByType: (t: string) => { instance: WrapperInstance }[] }, name: string) {
  return allGroups(scene).find((g) => g.name === name) ?? null;
}

describe('<Control> (isolated painter contract)', () => {
  it('draws no mesh or line geometry of its own', async () => {
    const node = solveNode('Root', 'Control', {});
    const renderer = await ReactThreeTestRenderer.create(
      <Control {...painterEnv()} solveNode={node} rect={{ x: 0, y: 0, w: 80, h: 40 }} renderOrder={0} />
    );
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(0);
  });

  it('draws nothing even when the node carries rotation/scale/pivot properties (edge case)', async () => {
    const node = solveNode('Root', 'Control', {
      rotation: Math.PI / 2,
      scale: { x: 2, y: 2 },
      pivotOffset: { x: 10, y: 5 },
    });
    const renderer = await ReactThreeTestRenderer.create(
      <Control {...painterEnv()} solveNode={node} rect={{ x: 0, y: 0, w: 80, h: 40 }} renderOrder={0} />
    );
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });
});

describe('<Control> registered through <ControlCanvasWalker> (end-to-end walker plumbing)', () => {
  afterEach(() => {
    controlComponentRegistry.clear();
    controlSolverRegistry.clear();
  });

  it('replaces the debug fallback outline with no visible chrome once registered', async () => {
    controlComponentRegistry.register({ typeName: 'Control', Component: Control });
    const root = solveNode('Root', 'Control', { anchorsPreset: 15 });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    expect(renderer.scene.findAllByType('LineSegments')).toHaveLength(0);
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it("still renders a Control's children as the walker's siblings", async () => {
    controlComponentRegistry.register({ typeName: 'Control', Component: Control });
    const child = solveNode('Root/Child', 'Control', { anchorsPreset: 15 });
    const root = solveNode('Root', 'Control', { anchorsPreset: 15 }, [child]);

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    expect(namedGroup(renderer.scene, 'Control:Root')).not.toBeNull();
    expect(namedGroup(renderer.scene, 'Control:Child')).not.toBeNull();
  });

  it('applies the free-Control rotation/scale about pivot_offset alone (no ratio)', async () => {
    controlComponentRegistry.register({ typeName: 'Control', Component: Control });
    const root = solveNode('Root', 'Control', {
      anchorLeft: 0,
      anchorTop: 0,
      anchorRight: 0,
      anchorBottom: 0,
      offsetLeft: 0,
      offsetTop: 0,
      offsetRight: 80,
      offsetBottom: 40,
      rotation: Math.PI / 2,
      pivotOffset: { x: 10, y: 5 },
    });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    // pivot = pivotOffset + pivotOffsetRatio * size = (10, 5) + (0,0) * (80,40) = (10, 5).
    const own = ownTransformOf(allGroups(renderer.scene));
    expect(transform2DGetRotation(own)).toBeCloseTo(Math.PI / 2, 5);
    // The pivot is the fixed point of `T(pivot) * R * S * T(-pivot)`.
    const fixed = transform2DXform(own, { x: 10, y: 5 });
    expect(fixed.x).toBeCloseTo(10, 4);
    expect(fixed.y).toBeCloseTo(5, 4);
  });

  it('applies the free-Control rotation/scale about pivot_offset_ratio alone (no offset)', async () => {
    controlComponentRegistry.register({ typeName: 'Control', Component: Control });
    const root = solveNode('Root', 'Control', {
      anchorLeft: 0,
      anchorTop: 0,
      anchorRight: 0,
      anchorBottom: 0,
      offsetLeft: 0,
      offsetTop: 0,
      offsetRight: 80,
      offsetBottom: 40,
      rotation: Math.PI / 4,
      pivotOffsetRatio: { x: 0.5, y: 0.25 },
    });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    // pivot = (0,0) + (0.5, 0.25) * (80, 40) = (40, 10).
    const own = ownTransformOf(allGroups(renderer.scene));
    expect(transform2DGetRotation(own)).toBeCloseTo(Math.PI / 4, 5);
    // The pivot is the fixed point of `T(pivot) * R * S * T(-pivot)`.
    const fixed = transform2DXform(own, { x: 40, y: 10 });
    expect(fixed.x).toBeCloseTo(40, 4);
    expect(fixed.y).toBeCloseTo(10, 4);
  });

  it('combines pivot_offset and pivot_offset_ratio into one effective pivot', async () => {
    controlComponentRegistry.register({ typeName: 'Control', Component: Control });
    const root = solveNode('Root', 'Control', {
      anchorLeft: 0,
      anchorTop: 0,
      anchorRight: 0,
      anchorBottom: 0,
      offsetLeft: 0,
      offsetTop: 0,
      offsetRight: 80,
      offsetBottom: 40,
      rotation: Math.PI,
      pivotOffset: { x: 10, y: 5 },
      pivotOffsetRatio: { x: 0.25, y: 0.5 },
    });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    // pivot = (10, 5) + (0.25, 0.5) * (80, 40) = (30, 25).
    const own = ownTransformOf(allGroups(renderer.scene));
    // `get_rotation` reads a half turn as -π, its float atan2 below π.
    expect(Math.abs(transform2DGetRotation(own))).toBeCloseTo(Math.PI, 5);
    // The pivot is the fixed point of `T(pivot) * R * S * T(-pivot)`.
    const fixed = transform2DXform(own, { x: 30, y: 25 });
    expect(fixed.x).toBeCloseTo(30, 4);
    expect(fixed.y).toBeCloseTo(25, 4);
  });

  it("does NOT apply a Control's own rotation/scale when its parent imposes a container layout", async () => {
    controlComponentRegistry.register({ typeName: 'Control', Component: Control });
    const CONTAINER_TYPE = 'TestP6aContainer';
    const stack: ContainerLayoutFn = (_n, children, contentRect) => {
      const out = new Map<string, Rect2>();
      children.forEach((c) => out.set(c.node.path, contentRect));
      return out;
    };
    controlSolverRegistry.registerContainerLayout(CONTAINER_TYPE, stack);

    const child = solveNode('Stack/Child', 'Control', {
      anchorsPreset: 15,
      rotation: Math.PI / 4,
      scale: { x: 2, y: 2 },
    });
    const root = solveNode('Stack', CONTAINER_TYPE, { anchorsPreset: 15 }, [child]);

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    const groups = allGroups(renderer.scene);
    expect(groups.every((g) => g.rotation.z === 0)).toBe(true);
    expect(groups.every((g) => g.scale.x === 1 && g.scale.y === 1)).toBe(true);
  });
});
