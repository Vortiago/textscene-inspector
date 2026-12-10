/**
 * <PathFollow2D> places its group at the sampled curve point (conjugated to
 * three space), falls back to the authored transform when no curve is in scope,
 * and draws a previewer-only follow dot while selected.
 */
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../parser/types';
import { PathFollow2D } from './Component';
import { samplerProbe } from '../../../r3f/testing/samplerProbe';
import { parsePathFollow2D } from './parser';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { Path2DCurveProvider } from '../../../r3f/contexts/Path2DCurveContext';
import { CURVE_2D, tessellateCurve2D, type Curve2DSampler } from '../../../resources/curves/curve2d';
import { decodedCurve } from '../../../resources/curves/shared/curveKind.testkit';
import { GizmoScene } from '../../../r3f/testing/GizmoScene';
import { type CanvasItemTextureSampler } from '../../../r3f/canvasItemTextureSampler';

// Straight horizontal curve (0,0) → (100,0), length 100.
const STRAIGHT: Curve2DSampler = tessellateCurve2D(
  decodedCurve(CURVE_2D, { _data: '{"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,100,0)}' })
);
// Straight downward curve (0,0) → (0,100), tangent angle π/2.
const DOWNWARD: Curve2DSampler = tessellateCurve2D(
  decodedCurve(CURVE_2D, { _data: '{"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,0,100)}' })
);
const PATH = 'Path';
const FOLLOW_PATH = 'Path/MyFollow';

function followNode(name = 'MyFollow', props: Record<string, string> = {}): TscnNode {
  return {
    rawProperties: {},
    name,
    type: 'PathFollow2D',
    children: [],
    properties: parsePathFollow2D({ type: 'node', attributes: { type: 'PathFollow2D', name } }, props),
  };
}

async function render(
  sampler: Curve2DSampler | null,
  props: Record<string, string>,
  selectedPath: string | null = null,
  showGizmos = true
) {
  return ReactThreeTestRenderer.create(
    <NodePathProvider path={PATH}>
      <Path2DCurveProvider value={sampler}>
        <GizmoScene nodePath={FOLLOW_PATH} selectedPath={selectedPath} showGizmos={showGizmos}>
          <PathFollow2D node={followNode('MyFollow', props)} />
        </GizmoScene>
      </Path2DCurveProvider>
    </NodePathProvider>
  );
}

function namedGroup(renderer: Awaited<ReturnType<typeof render>>): THREE.Object3D | undefined {
  return renderer.scene
    .findAllByType('Group')
    .map((g) => g.instance as unknown as THREE.Object3D)
    .find((o) => o.name === 'MyFollow');
}

describe('<PathFollow2D>', () => {
  it('places the group at the curve midpoint for progress = half the length', async () => {
    const renderer = await render(STRAIGHT, { progress: '50' });
    const group = namedGroup(renderer);
    expect(group).toBeDefined();
    expect(group!.position.x).toBeCloseTo(50, 3);
    expect(group!.position.y).toBeCloseTo(0, 3);
  });

  it('ignores progress_ratio, which a scene file cannot deliver to the node', async () => {
    // `set_progress_ratio` needs the Path2D parent bound, which happens on
    // enter-tree, after the loader has applied properties (path_2d.cpp:472).
    // A ratio of 1.0 on a 100 px curve would be the far end; Godot loads 0.
    const renderer = await render(STRAIGHT, { progress_ratio: '1.0' });
    expect(namedGroup(renderer)!.position.x).toBeCloseTo(0, 3);
  });

  it('clamps rather than wrapping a progress past the end, whatever loop says', async () => {
    // The sampler clamps (curve.cpp:1079) and nothing wraps a scene-loaded
    // progress, so 150 on a 100 px curve is the end, not 50 in from the start.
    const renderer = await render(STRAIGHT, { progress: '150', loop: 'true' });
    expect(namedGroup(renderer)!.position.x).toBeCloseTo(100, 3);
  });

  it('uses absolute progress', async () => {
    const renderer = await render(STRAIGHT, { progress: '25' });
    expect(namedGroup(renderer)!.position.x).toBeCloseTo(25, 3);
  });

  it('applies v_offset perpendicular to the curve (Y-negated to three space)', async () => {
    // Straight +X tangent → normal is +Y in Godot; v_offset=10 → Godot (x,10) → three y=-10.
    const renderer = await render(STRAIGHT, { progress: '50', v_offset: '10' });
    const group = namedGroup(renderer)!;
    expect(group.position.x).toBeCloseTo(50, 3);
    expect(group.position.y).toBeCloseTo(-10, 3);
  });

  it('keeps its authored skew on the curve, which _update_transform leaves alone', async () => {
    const group = namedGroup(await render(STRAIGHT, { progress: '50', skew: '0.3' }));
    expect((group as THREE.Object3D & { skew: number }).skew).toBeCloseTo(0.3, 6);
  });

  it('keeps its authored rotation and adds the offsets on the axes when it does not rotate', async () => {
    const props = { progress: '50', rotates: 'false', rotation: '0.5', h_offset: '10', v_offset: '4' };
    const group = namedGroup(await render(DOWNWARD, props))!;
    expect(group.position.x).toBeCloseTo(10, 3);
    expect(group.position.y).toBeCloseTo(-54, 3);
    expect(group.rotation.z).toBeCloseTo(-0.5, 6);
  });

  it('falls back to the authored Node2D transform when no curve is in scope', async () => {
    const renderer = await render(null, { position: 'Vector2(30, 40)' });
    const group = namedGroup(renderer)!;
    // Authored (30,40) Godot → three (30,-40).
    expect(group.position.x).toBeCloseTo(30, 3);
    expect(group.position.y).toBeCloseTo(-40, 3);
  });

  it('hides the follow dot unless selected', async () => {
    const hidden = await render(STRAIGHT, { progress: '50' }, null);
    expect(hidden.scene.findAllByType('LineSegments')).toHaveLength(0);
    const shown = await render(STRAIGHT, { progress: '50' }, FOLLOW_PATH);
    expect(shown.scene.findAllByType('LineSegments')).toHaveLength(1);
  });

  it('hides the follow dot with the Gizmos toggle off, selected', async () => {
    const off = await render(STRAIGHT, { progress: '50' }, FOLLOW_PATH, false);
    expect(off.scene.findAllByType('LineSegments')).toHaveLength(0);
  });

  it('places its group on the curve the same with the Gizmos toggle on and off', async () => {
    const on = namedGroup(await render(STRAIGHT, { progress: '50' }, FOLLOW_PATH))!;
    const off = namedGroup(await render(STRAIGHT, { progress: '50' }, FOLLOW_PATH, false))!;
    expect([off.position.toArray(), off.rotation.toArray()]).toEqual([
      on.position.toArray(),
      on.rotation.toArray(),
    ]);
    expect(off.position.x).toBeCloseTo(50, 3);
  });
});

describe('<PathFollow2D> texture sampler', () => {
  const NEAREST = 1;
  const REPEAT_ENABLED = 2;

  /** The sampler a child Sprite2D would inherit from the follower. */
  async function inheritedSampler(
    sampler: Curve2DSampler | null,
    props: Record<string, string>
  ): Promise<CanvasItemTextureSampler> {
    const { Probe, resolved } = samplerProbe();
    await ReactThreeTestRenderer.create(
      <NodePathProvider path={PATH}>
        <Path2DCurveProvider value={sampler}>
          <NodePathProvider path={FOLLOW_PATH}>
            <PathFollow2D node={followNode('MyFollow', props)}>
              <Probe />
            </PathFollow2D>
          </NodePathProvider>
        </Path2DCurveProvider>
      </NodePathProvider>
    );
    return resolved();
  }

  it('hands its texture_filter and texture_repeat to its children when it follows a curve', async () => {
    const inherited = await inheritedSampler(STRAIGHT, {
      texture_filter: String(NEAREST),
      texture_repeat: String(REPEAT_ENABLED),
    });
    expect(inherited).toEqual({ filter: NEAREST, repeat: REPEAT_ENABLED });
  });

  it('hands them over with no curve in scope too', async () => {
    const inherited = await inheritedSampler(null, { texture_filter: String(NEAREST) });
    expect(inherited.filter).toBe(NEAREST);
  });
});
