/**
 * AnimationTree playback (ADR-0019): a selected, `active = true` tree resolves `anim_player` to a
 * registered driver, evaluates its blend tree at the authored parameter state and drives the
 * driver's object with weighted actions. It drives only while selected and active.
 */

import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { AnimationTree } from './Component';
import type { AnimationTreeProperties } from './types';
import * as logger from '@textscene/utils/logger';

import type { TscnNode, TscnInternalResource } from '../../../parser/types';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import {
  AnimationTransportProvider,
  useAnimationTransport,
  type AnimationTransport,
} from '../../../r3f/contexts/AnimationTransportContext';
import { SelectionProvider } from '../../../r3f/contexts/SelectionContext';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { AnimationDriverProvider, useRegisterDriver } from '../../../r3f/contexts/AnimationDriverContext';
import { subtreeObjects } from '../../../r3f/animation/poseSnapshot';
import { setClipLoopMode } from '../../../r3f/animation/clipLoopMode';
import { applyGlbNodeOverrides } from '../../../r3f/internal/glb-scene-root/glbNodeOverrides';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { blendShapesGlb } from '../../../resources/formats/glb/testing/blendShapesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import {
  AnimationCallbackModeProcess,
  AnimationCallbackModeDiscrete,
  AnimationCallbackModeMethod,
  AnimationLoopMode,
} from '../../../godot/scene/animation';

const TREE_PATH = 'Root/Tree';
const DRIVER_PATH = 'Root/Player';

interface Driver {
  object: THREE.Object3D;
  clips: THREE.AnimationClip[];
  hasUnreadClips?: boolean;
}

/** Driver object: a root group with a movable child, plus two opposing clips of `loopMode`. */
function makeDriver(loopMode: number = AnimationLoopMode.NONE): Driver {
  const object = new THREE.Group();
  object.name = 'DriverRoot';
  const mover = new THREE.Object3D();
  mover.name = 'Mover';
  object.add(mover);
  // 'left' drives Mover.x 0 -> -10 over 1s; 'right' drives 0 -> +10.
  const left = new THREE.AnimationClip('left', 1, [
    new THREE.VectorKeyframeTrack('Mover.position', [0, 1], [0, 0, 0, -10, 0, 0]),
  ]);
  const right = new THREE.AnimationClip('right', 1, [
    new THREE.VectorKeyframeTrack('Mover.position', [0, 1], [0, 0, 0, 10, 0, 0]),
  ]);
  for (const clip of [left, right]) setClipLoopMode(clip, loopMode);
  return { object, clips: [left, right] };
}

function moverX(object: THREE.Object3D): number {
  const mover = object.getObjectByName('Mover');
  if (!mover) throw new Error('Mover not found');
  return mover.position.x;
}

// A Blend2(in0='left', in1='right') BlendTree, blendable through parameters/mix/blend_amount.
const RESOURCES: TscnInternalResource[] = [
  {
    id: 'left',
    type: 'AnimationNodeAnimation',
    data: { animation: '&"left"' },
  },
  {
    id: 'right',
    type: 'AnimationNodeAnimation',
    data: { animation: '&"right"' },
  },
  {
    id: 'ghost',
    type: 'AnimationNodeAnimation',
    data: { animation: '&"ghost"' },
  },
  { id: 'blend', type: 'AnimationNodeBlend2', data: {} },
  { id: 'ts', type: 'AnimationNodeTimeScale', data: {} },
  {
    id: 'tree',
    type: 'AnimationNodeBlendTree',
    data: {
      'nodes/a/node': 'SubResource("left")',
      'nodes/b/node': 'SubResource("right")',
      'nodes/mix/node': 'SubResource("blend")',
      node_connections: '[&"output", 0, &"mix", &"mix", 0, &"a", &"mix", 1, &"b"]',
    },
  },
  // Blend2(in0='left', in1='ghost'): a clip the driver lacks, dominant past blend_amount 0.5.
  {
    id: 'tree_ghost',
    type: 'AnimationNodeBlendTree',
    data: {
      'nodes/a/node': 'SubResource("left")',
      'nodes/g/node': 'SubResource("ghost")',
      'nodes/mix/node': 'SubResource("blend")',
      node_connections: '[&"output", 0, &"mix", &"mix", 0, &"a", &"mix", 1, &"g"]',
    },
  },
  // Blend2(in0='left') with nothing on its other input.
  {
    id: 'tree_open',
    type: 'AnimationNodeBlendTree',
    data: {
      'nodes/a/node': 'SubResource("left")',
      'nodes/mix/node': 'SubResource("blend")',
      node_connections: '[&"output", 0, &"mix", &"mix", 0, &"a"]',
    },
  },
  {
    id: 'transition',
    type: 'AnimationNodeTransition',
    data: { 'input_0/name': '"stand"' },
  },
  {
    id: 'tree_transition',
    type: 'AnimationNodeBlendTree',
    data: {
      'nodes/a/node': 'SubResource("left")',
      'nodes/state/node': 'SubResource("transition")',
      node_connections: '[&"output", 0, &"state", &"state", 0, &"a"]',
    },
  },
  // The Blend2 tree as the node `inner` of another tree.
  {
    id: 'tree_nested',
    type: 'AnimationNodeBlendTree',
    data: {
      'nodes/inner/node': 'SubResource("tree")',
      node_connections: '[&"output", 0, &"inner"]',
    },
  },
  // A timescale variant feeding the 'right' clip, wired output -> scale -> right.
  {
    id: 'tree_ts',
    type: 'AnimationNodeBlendTree',
    data: {
      'nodes/b/node': 'SubResource("right")',
      'nodes/scale/node': 'SubResource("ts")',
      node_connections: '[&"output", 0, &"scale", &"scale", 0, &"b"]',
    },
  },
  // Blend2(in0='left', in1=scale -> 'right'), so the two clips can run at different rates.
  {
    id: 'tree_rates',
    type: 'AnimationNodeBlendTree',
    data: {
      'nodes/a/node': 'SubResource("left")',
      'nodes/b/node': 'SubResource("right")',
      'nodes/scale/node': 'SubResource("ts")',
      'nodes/mix/node': 'SubResource("blend")',
      node_connections: '[&"output", 0, &"mix", &"mix", 0, &"a", &"mix", 1, &"scale", &"scale", 0, &"b"]',
    },
  },
];

/** `left` at weight 0.25, and at weight 0.75 a clip that {@link makeDriver} does not hold. */
const HEAVIER_CLIP_UNREAD = {
  tree_root: 'SubResource("tree_ghost")',
  parameters: { 'mix/blend_amount': '0.75' },
};

/** `left` at weight 0.25, and `right` at weight 0.75 and three times its rate. */
const TWO_RATES = {
  tree_root: 'SubResource("tree_rates")',
  parameters: { 'mix/blend_amount': '0.75', 'scale/scale': '3' },
};

function makeTreeNode(overrides: Partial<AnimationTreeProperties> = {}): TscnNode {
  const props: AnimationTreeProperties = {
    name: 'Tree',
    active: true,
    tree_root: 'SubResource("tree")',
    parameters: {},
    anim_player: 'NodePath("../Player")',
    process_callback: AnimationCallbackModeProcess.IDLE,
    callback_mode_process: AnimationCallbackModeProcess.IDLE,
    callback_mode_method: AnimationCallbackModeMethod.DEFERRED,
    callback_mode_discrete: AnimationCallbackModeDiscrete.DOMINANT,
    root_motion_track: 'NodePath("")',
    advance_expression_base_node: 'NodePath("..")',
    audio_max_polyphony: 32,
    root_node: 'NodePath("..")',
    deterministic: false,
    reset_on_save: true,
    root_motion_local: false,
    ...overrides,
  };
  return { rawProperties: {}, name: 'Tree', type: 'AnimationTree', children: [], properties: props };
}

let transport: AnimationTransport;
function Capture() {
  transport = useAnimationTransport();
  return null;
}

function RegisterDriver({ object, clips, hasUnreadClips = false }: Driver) {
  const registerDriver = useRegisterDriver();
  // glTF-style ready-made clips, bound by name, as GLBSceneRoot publishes them.
  useEffect(
    () =>
      registerDriver(DRIVER_PATH, {
        object,
        clips,
        hasUnreadClips,
        bind: () => ({
          clips,
          targets: subtreeObjects(object),
          isStale: () => false,
        }),
      }),
    [registerDriver, object, clips, hasUnreadClips]
  );
  return null;
}

async function setSelection(path: string | null) {
  await ReactThreeTestRenderer.act(async () => transport.setActivePath(path));
}

function sceneOf(driver: Driver, node: TscnNode) {
  return (
    <SceneResourcesProvider internalResources={RESOURCES}>
      <SelectionProvider>
        <AnimationTransportProvider>
          <AnimationDriverProvider>
            <Capture />
            <RegisterDriver {...driver} />
            <group name="Root">
              <NodePathProvider path={TREE_PATH}>
                <AnimationTree node={node} />
              </NodePathProvider>
            </group>
          </AnimationDriverProvider>
        </AnimationTransportProvider>
      </SelectionProvider>
    </SceneResourcesProvider>
  );
}

async function mountTree(
  driver: Driver,
  node: TscnNode,
  { select = TREE_PATH }: { select?: string | null } = {}
) {
  const renderer = await ReactThreeTestRenderer.create(sceneOf(driver, node));
  await setSelection(select);
  return renderer;
}

describe('AnimationTree — transport registration', () => {
  it('shows the Animation tab only while selected', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode(), { select: null });
    expect(transport.hasPlayer).toBe(false);

    await setSelection(TREE_PATH);
    expect(transport.hasPlayer).toBe(true);
    await renderer.unmount();
  });

  it('lists its lead clip while it is inactive, as an AnimationPlayer lists its clips', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode({ active: false }), {
      select: TREE_PATH,
    });
    expect(transport.clips).toEqual(['left']);
    await renderer.unmount();
  });
});

describe('AnimationTree — weighted blend playback', () => {
  it('drives the resolved driver with a weighted blend of two clips', async () => {
    const driver = makeDriver();
    // blend_amount 0.75 -> left weight 0.25, right weight 0.75 (total 1).
    // At t=0.5: left=-5, right=5; weighted blend -> 0.25*(-5) + 0.75*(5) = 2.5.
    const renderer = await mountTree(driver, makeTreeNode({ parameters: { 'mix/blend_amount': '0.75' } }));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5);
    expect(moverX(driver.object)).toBeCloseTo(2.5, 0);
    await renderer.unmount();
  });

  it('plays only input 0 at the default blend_amount (full left)', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode());
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5); // t=0.5 -> left x=-5
    expect(moverX(driver.object)).toBeCloseTo(-5, 0);
    await renderer.unmount();
  });

  it('blends the clips of a nested tree by the parameter at its whole path', async () => {
    const driver = makeDriver();
    const parameters = { 'inner/mix/blend_amount': '0.75' };
    const renderer = await mountTree(
      driver,
      makeTreeNode({ tree_root: 'SubResource("tree_nested")', parameters })
    );
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.25);
    expect(moverX(driver.object)).toBeCloseTo(1.25); // 0.25 * -2.5 + 0.75 * 2.5
    await renderer.unmount();
  });

  it('restores a GLB shape whose override was removed while the tree played', async () => {
    const object = await createGLBMesh(
      blendShapesGlb({ animated: true, singleRoot: true, targetNames: ['lift'] }),
      NO_SIDECAR
    );
    const clip = object.animations[0]!;
    clip.name = 'left';
    const quad = object.getObjectByName('Quad') as THREE.Mesh;
    applyGlbNodeOverrides(object, [], undefined, { 'blend_shapes/lift': '0.25' });
    expect(quad.morphTargetInfluences).toEqual([0.25]);

    const clips = [clip, new THREE.AnimationClip('right', 1, [])];
    const renderer = await mountTree({ object, clips }, makeTreeNode());
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5);
    expect(quad.morphTargetInfluences).toEqual([0.5]);

    applyGlbNodeOverrides(object, [], undefined, {});
    await ReactThreeTestRenderer.act(async () => transport.stop());
    await renderer.advanceFrames(1, 0);

    expect(quad.morphTargetInfluences).toEqual([0]);
    await renderer.unmount();
  });

  it('preserves blend weights when paused and seeked (not over-blended)', async () => {
    const driver = makeDriver();
    // Stopped → pause → seek (no prior playing frame). Weights must be applied:
    // at t=0.5 the 0.25/0.75 blend gives 2.5, not the unweighted average 0.
    const renderer = await mountTree(driver, makeTreeNode({ parameters: { 'mix/blend_amount': '0.75' } }));
    await ReactThreeTestRenderer.act(async () => transport.pause());
    await ReactThreeTestRenderer.act(async () => transport.seek(0.5));
    await renderer.advanceFrames(1, 0);
    expect(moverX(driver.object)).toBeCloseTo(2.5, 0);
    await renderer.unmount();
  });

  it('honors TimeScale — scale 2 advances twice as far in the same wall time', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(
      driver,
      makeTreeNode({
        tree_root: 'SubResource("tree_ts")',
        parameters: { 'scale/scale': '2' },
      })
    );
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.25); // 0.25s wall * scale 2 -> clip t=0.5 -> x=5
    expect(moverX(driver.object)).toBeCloseTo(5, 0);
    await renderer.unmount();
  });

  it('scales the advance rate by the preview playbackSpeed multiplier (#224)', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode());
    await ReactThreeTestRenderer.act(async () => transport.setPlaybackSpeed(2));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.25); // 0.25 * 2 = 0.5 -> left x=-5 (full-left blend)
    expect(moverX(driver.object)).toBeCloseTo(-5, 0);
    await renderer.unmount();
  });
});

/** Godot 4.6.3 leaves `position.x` at an authored 3 on every step of a tree that reaches a missing clip. */
describe('AnimationTree — a clip the driver does not hold', () => {
  const AUTHORED_X = 3;
  const MISSING_IN1 = 'SubResource("tree_ghost")';

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Plays a tree for half a second over a Mover authored at {@link AUTHORED_X}. */
  async function playHalfSecond(
    overrides: Partial<AnimationTreeProperties>,
    driver: Driver = makeDriver()
  ): Promise<number> {
    driver.object.getObjectByName('Mover')!.position.x = AUTHORED_X;
    const renderer = await mountTree(driver, makeTreeNode(overrides));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(2, 0.25);
    const x = moverX(driver.object);
    await renderer.unmount();
    return x;
  }

  it.each([
    ['0', -5],
    ['0.25', -2.5],
    ['0.75', 2.5],
  ])('leaves the authored pose at blend_amount %s, where a held clip moves it', async (amount, held) => {
    const parameters = { 'mix/blend_amount': amount };
    expect(await playHalfSecond({ tree_root: MISSING_IN1, parameters })).toBe(AUTHORED_X);
    expect(await playHalfSecond({ parameters })).toBeCloseTo(held);
  });

  it('lists no clip in the transport', async () => {
    const renderer = await mountTree(makeDriver(), makeTreeNode({ tree_root: MISSING_IN1 }));
    expect(transport.clips).toEqual([]);
    await renderer.unmount();
  });

  it.each([
    [
      'the clip its driver lacks',
      MISSING_IN1,
      '"Tree" reaches the clip "ghost", which "Root/Player" does not hold',
    ],
    [
      'an input with nothing connected to it',
      'SubResource("tree_open")',
      '"Tree" reaches input 1 of "mix", which nothing is connected to',
    ],
    [
      'a Transition that stands on no input',
      'SubResource("tree_transition")',
      '"Tree" leaves the Transition "state" on no input',
    ],
    ['no root node', undefined, '"Tree" has no tree_root'],
    ['a cleared root', 'null', '"Tree" has no tree_root'],
    [
      'a root in a file',
      'ExtResource("1_file")',
      '"Tree" has its weight on a node that the previewer cannot read',
    ],
  ])('tells the transport of %s', async (_what, tree_root, reason) => {
    const renderer = await mountTree(makeDriver(), makeTreeNode({ tree_root }));
    expect(transport.stopReason).toBe(`${reason}, so it plays nothing`);
    await renderer.unmount();
  });

  it('gives the transport no reason while it has a clip to play', async () => {
    const renderer = await mountTree(makeDriver(), makeTreeNode());
    expect(transport.stopReason).toBeUndefined();
    await renderer.unmount();
  });

  it('warns with the name of the clip', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    await playHalfSecond({ tree_root: MISSING_IN1 });
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      '[AnimationTree] "Tree" reaches the clip "ghost", which "Root/Player" does not hold, so it plays nothing'
    );
  });

  describe('that the driver did not read', () => {
    const withUnreadClips = () => ({ ...makeDriver(), hasUnreadClips: true });

    it('leaves the other clips of the tree playing', async () => {
      expect(await playHalfSecond({ tree_root: MISSING_IN1 }, withUnreadClips())).toBeCloseTo(-5);
    });

    it('is not the one the transport shows, whatever its weight', async () => {
      const renderer = await mountTree(withUnreadClips(), makeTreeNode(HEAVIER_CLIP_UNREAD));
      expect(transport.clips).toEqual(['left']);
      expect(transport.stopReason).toBeUndefined();
      await renderer.unmount();
    });

    it('stops the tree where it is the only clip', async () => {
      const renderer = await mountTree(
        withUnreadClips(),
        makeTreeNode({ tree_root: 'SubResource("ghost")' })
      );
      expect(transport.clips).toEqual([]);
      expect(transport.stopReason).toBe(
        '"Tree" reaches no clip that the previewer reads, so it plays nothing'
      );
      await renderer.unmount();
    });
  });
});

describe('AnimationTree — gating and restore', () => {
  it('does not move the driver while stopped', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode());
    await renderer.advanceFrames(2, 0.5);
    expect(moverX(driver.object)).toBeCloseTo(0);
    await renderer.unmount();
  });

  it('does not move the driver when inactive even if played', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode({ active: false }));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(2, 0.5);
    expect(moverX(driver.object)).toBeCloseTo(0);
    await renderer.unmount();
  });

  it('holds the pose when it becomes inactive, and starts again when it is active', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode());
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5);
    const held = moverX(driver.object);
    await renderer.update(sceneOf(driver, makeTreeNode({ active: false })));
    await renderer.advanceFrames(2, 0.1);
    expect(moverX(driver.object)).toBe(held);
    await renderer.update(sceneOf(driver, makeTreeNode()));
    await renderer.advanceFrames(1, 0.1);
    expect(moverX(driver.object)).toBeCloseTo(held / 5);
  });

  it('restores the authored pose on stop', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode());
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5);
    expect(Math.abs(moverX(driver.object))).toBeGreaterThan(1);
    await ReactThreeTestRenderer.act(async () => transport.stop());
    await renderer.advanceFrames(1, 0);
    expect(moverX(driver.object)).toBeCloseTo(0);
    await renderer.unmount();
  });

  it('restores the authored pose when it loses selection mid-playback', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode());
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5);
    expect(Math.abs(moverX(driver.object))).toBeGreaterThan(1);
    await setSelection('Root/Elsewhere');
    await renderer.advanceFrames(1, 0);
    expect(moverX(driver.object)).toBeCloseTo(0);
    await renderer.unmount();
  });
});

describe('AnimationTree — playing readout', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // A committed report rebuilds the context value, so each frame re-spies `transport`.
  async function frame(renderer: Awaited<ReturnType<typeof mountTree>>, delta: number, calls: unknown[][]) {
    const reportTime = vi.spyOn(transport, 'reportTime');
    await renderer.advanceFrames(1, delta);
    await ReactThreeTestRenderer.act(async () => {});
    calls.push(...reportTime.mock.calls);
    reportTime.mockRestore();
  }

  it('reports the time of the clip that plays when the driver did not read the heavier one', async () => {
    const driver = { ...makeDriver(), hasUnreadClips: true };
    const renderer = await mountTree(driver, makeTreeNode(HEAVIER_CLIP_UNREAD));
    const calls: unknown[][] = [];
    await ReactThreeTestRenderer.act(async () => transport.play());
    for (let step = 0; step < 6; step++) await frame(renderer, 0.1, calls);
    expect(moverX(driver.object)).toBeCloseTo(0.25 * -6);
    expect(calls.map(([time]) => time)).toEqual(
      [0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map((time) => expect.closeTo(time))
    );
    await renderer.unmount();
  });

  it("reports the lead clip's live time while playing, a real 0 included", async () => {
    const renderer = await mountTree(makeDriver(), makeTreeNode());
    const calls: unknown[][] = [];
    await ReactThreeTestRenderer.act(async () => transport.play());
    await frame(renderer, 0, calls);
    expect(calls).toEqual([[0, { isTurned: false }]]);
    vi.spyOn(Date, 'now').mockReturnValue(1_000_100);
    await frame(renderer, 0.5, calls);
    expect(calls).toHaveLength(2);
    expect(calls[1]![0]).toBeCloseTo(0.5, 5);
    await renderer.unmount();
  });
});

// While playing, `reportTime` commits at most once per 100 ms of `Date.now`. A frozen clock lets
// the first report through and throttles every later one, so only the pause flush moves the readout.
describe('AnimationTree — paused readout flush', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** One frame, then the transport state the frame set, which `advanceFrames` leaves unflushed. */
  async function frame(renderer: Awaited<ReturnType<typeof mountTree>>, delta: number) {
    await renderer.advanceFrames(1, delta);
    await ReactThreeTestRenderer.act(async () => {});
  }

  async function act(step: () => void) {
    await ReactThreeTestRenderer.act(async () => step());
  }

  it("flushes the lead clip's live playhead on the playing-to-paused edge", async () => {
    const renderer = await mountTree(makeDriver(), makeTreeNode());
    await act(() => transport.play());
    await frame(renderer, 0.25);
    await frame(renderer, 0.25);
    expect(transport.time).toBeCloseTo(0.25, 5);
    await act(() => transport.pause());
    await frame(renderer, 0);
    expect(transport.time).toBeCloseTo(0.5, 5);
    await renderer.unmount();
  });

  it('flushes the playhead of the clip that plays when the driver did not read the heavier one', async () => {
    const renderer = await mountTree(
      { ...makeDriver(), hasUnreadClips: true },
      makeTreeNode(HEAVIER_CLIP_UNREAD)
    );
    await act(() => transport.play());
    await frame(renderer, 0.25);
    await frame(renderer, 0.25);
    await act(() => transport.pause());
    await frame(renderer, 0);
    expect(transport.time).toBeCloseTo(0.5, 5);
    await renderer.unmount();
  });
});

describe('AnimationTree — a seek while it plays', () => {
  const act = (change: () => void) => ReactThreeTestRenderer.act(async () => change());

  // A frozen clock keeps every report after the first from the transport, as between two reports.
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** A tree that has played `left` at full weight for 0.1 s. */
  async function playing(overrides: Partial<AnimationTreeProperties> = {}) {
    const driver = makeDriver();
    const node = makeTreeNode(overrides);
    const renderer = await mountTree(driver, node);
    await act(() => transport.play());
    await renderer.advanceFrames(1, 0.1);
    /** Registers a driver with fresh clips of the same names, as a load does that rebinds them. */
    const rebuildMixer = () => renderer.update(sceneOf({ ...driver, clips: makeDriver().clips }, node));
    return { renderer, rebuildMixer, x: () => moverX(driver.object) };
  }

  it('lands on the time it was set to, and plays on from there', async () => {
    const { renderer, x } = await playing();
    expect(x()).toBeCloseTo(-1);
    await act(() => transport.seek(0.7));
    await renderer.advanceFrames(1, 0.05);
    expect(x()).toBeCloseTo(-7);
    await renderer.advanceFrames(1, 0.05);
    expect(x()).toBeCloseTo(-7.5);
    await renderer.unmount();
  });

  // animation_blend_tree.cpp:1028
  it('sets every clip of the blend to that time, whatever its rate', async () => {
    const { renderer, x } = await playing(TWO_RATES);
    await act(() => transport.seek(0.2));
    await renderer.advanceFrames(1, 0.1);
    expect(x()).toBeCloseTo(0.25 * -2 + 0.75 * 2);
    await renderer.advanceFrames(1, 0.1);
    // left stands on 0.3 and right on 0.2 + 3 * 0.1.
    expect(x()).toBeCloseTo(0.25 * -3 + 0.75 * 5);
    await renderer.unmount();
  });

  it('folds a paused seek past a shorter clip that loops', async () => {
    const driver = makeDriver(AnimationLoopMode.LINEAR);
    const shorter = new THREE.AnimationClip('right', 0.6, [
      new THREE.VectorKeyframeTrack('Mover.position', [0, 0.6], [0, 0, 0, 6, 0, 0]),
    ]);
    setClipLoopMode(shorter, AnimationLoopMode.LINEAR);
    const renderer = await mountTree(
      { ...driver, clips: [driver.clips[0]!, shorter] },
      makeTreeNode({ parameters: { 'mix/blend_amount': '0.5' } })
    );
    await act(() => {
      transport.pause();
      transport.seek(0.9);
    });
    await renderer.advanceFrames(1, 0.1);
    // left stands on 0.9 and right on 0.9 - 0.6.
    expect(moverX(driver.object)).toBeCloseTo(0.5 * -9 + 0.5 * 3);
    await renderer.unmount();
  });

  it('holds the time it was set to when the same frame pauses it', async () => {
    const { renderer, x } = await playing();
    await act(() => {
      transport.seek(0.7);
      transport.pause();
    });
    await renderer.advanceFrames(1, 0.05);
    await act(() => {});
    await renderer.advanceFrames(1, 0.05);
    expect(x()).toBeCloseTo(-7);
    expect(transport.time).toBeCloseTo(0.7);
    await renderer.unmount();
  });

  it('starts from the time it was set to while it was stopped', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode());
    await act(() => transport.seek(0.7));
    await renderer.advanceFrames(1, 0.05);
    await act(() => transport.play());
    await renderer.advanceFrames(1, 0.05);
    expect(moverX(driver.object)).toBeCloseTo(-7.5);
    await renderer.unmount();
  });

  it('starts again when a stop and a play share a frame', async () => {
    const driver = makeDriver();
    const renderer = await mountTree(driver, makeTreeNode());
    await act(() => transport.play());
    await renderer.advanceFrames(3, 0.1);
    await act(() => transport.stop());
    await act(() => transport.play());
    await renderer.advanceFrames(1, 0.1);
    expect(moverX(driver.object)).toBeCloseTo(-1);
    await renderer.unmount();
  });

  it('keeps each clip of a blend where it stands when it pauses', async () => {
    const { renderer, x } = await playing(TWO_RATES);
    await renderer.advanceFrames(1, 0.1);
    // left stands on 0.2 and right on 0.6.
    const drawn = 0.25 * -2 + 0.75 * 6;
    expect(x()).toBeCloseTo(drawn);
    await act(() => transport.pause());
    await renderer.advanceFrames(1, 0.1);
    await act(() => {});
    await renderer.advanceFrames(1, 0.1);
    expect(x()).toBeCloseTo(drawn);
    await renderer.unmount();
  });

  it('plays each clip on from where it last drew when its mixer is rebuilt', async () => {
    const { renderer, rebuildMixer, x } = await playing(TWO_RATES);
    await renderer.advanceFrames(1, 0.1);
    await rebuildMixer();
    await renderer.advanceFrames(1, 0.05);
    // left goes on from 0.2, and right from 0.6.
    expect(x()).toBeCloseTo(0.25 * -2.5 + 0.75 * 7.5);
    await renderer.unmount();
  });

  it('holds each clip where it last drew when a pause and a rebuilt mixer share a frame', async () => {
    const { renderer, rebuildMixer, x } = await playing(TWO_RATES);
    await renderer.advanceFrames(1, 0.1);
    await act(() => transport.pause());
    await rebuildMixer();
    await renderer.advanceFrames(1, 0.05);
    await act(() => {});
    expect(x()).toBeCloseTo(0.25 * -2 + 0.75 * 6);
    // The time of `right`, the heavier clip.
    expect(transport.time).toBeCloseTo(0.6);
    await renderer.unmount();
  });

  it('plays on when a reload loses one clip of the blend', async () => {
    const driver = makeDriver();
    const node = makeTreeNode({ parameters: { 'mix/blend_amount': '0.5' } });
    const renderer = await mountTree(driver, node);
    await act(() => transport.play());
    await renderer.advanceFrames(2, 0.1);
    const left = makeDriver().clips.filter(({ name }) => name === 'left');
    await renderer.update(sceneOf({ ...driver, clips: left, hasUnreadClips: true }, node));
    await renderer.advanceFrames(1, 0.1);
    // THREE fills the weight of the lost clip with the authored pose.
    expect(moverX(driver.object)).toBeCloseTo(0.5 * -3);
    await renderer.unmount();
  });

  it('plays from a time set in the frame that rebuilds its mixer', async () => {
    const { renderer, rebuildMixer, x } = await playing();
    await act(() => transport.seek(0.7));
    await rebuildMixer();
    await renderer.advanceFrames(1, 0.05);
    expect(x()).toBeCloseTo(-7);
    await renderer.advanceFrames(1, 0.05);
    expect(x()).toBeCloseTo(-7.5);
    await renderer.unmount();
  });
});

// Each expected x is the one Godot 4.6.3 gives a tree over the same clip, advanced by the same step.
describe('AnimationTree — the loop mode of a clip', () => {
  const { NONE, LINEAR, PINGPONG } = AnimationLoopMode;
  const STEP_SECONDS = 0.25;
  const act = (change: () => void) => ReactThreeTestRenderer.act(async () => change());

  /** Plays `right`, a one-second slide from x 0 to 10, through a TimeScale of `scale`. */
  async function playing(loopMode: number, scale = 1) {
    const driver = makeDriver(loopMode);
    const node = makeTreeNode({
      tree_root: 'SubResource("tree_ts")',
      parameters: { 'scale/scale': String(scale) },
    });
    const renderer = await mountTree(driver, node);
    await act(() => transport.play());
    return {
      renderer,
      /** Registers fresh clips of the same names, as a load does that rebinds them. */
      rebuildMixer: () => renderer.update(sceneOf({ ...driver, clips: makeDriver(loopMode).clips }, node)),
      /** The x after each of `steps` frames. */
      async walk(steps: number): Promise<number[]> {
        const xs: number[] = [];
        for (let step = 0; step < steps; step++) {
          await renderer.advanceFrames(1, STEP_SECONDS);
          await act(() => {});
          xs.push(moverX(driver.object));
        }
        return xs;
      },
    };
  }

  const near = (xs: number[]) => xs.map((x) => expect.closeTo(x, 4) as number);

  it.each([
    ['holds the end of a LOOP_NONE clip', NONE, 1, [2.5, 5, 7.5, 10, 10, 10]],
    ['wraps a LOOP_LINEAR clip', LINEAR, 1, [2.5, 5, 7.5, 0, 2.5, 5]],
    ['runs a LOOP_PINGPONG clip there and back', PINGPONG, 1, [2.5, 5, 7.5, 10, 7.5, 5, 2.5, 0, 2.5]],
    ['holds the start of a LOOP_NONE clip at a scale of -1', NONE, -1, [0, 0, 0]],
    ['wraps a LOOP_LINEAR clip back at a scale of -1', LINEAR, -1, [7.5, 5, 2.5, 0, 7.5]],
    ['turns a LOOP_PINGPONG clip at its start at a scale of -1', PINGPONG, -1, [2.5, 5, 7.5, 10, 7.5]],
  ])('%s', async (_what, loopMode, scale, xs) => {
    const { renderer, walk } = await playing(loopMode, scale);
    expect(await walk(xs.length)).toEqual(near(xs));
    await renderer.unmount();
  });

  it.each([
    ['once', LINEAR, [7.5, 10, 10]],
    ['loop', NONE, [7.5, 0, 2.5]],
  ] as const)('takes the %s override while it plays', async (override, loopMode, xs) => {
    const { renderer, walk } = await playing(loopMode);
    await walk(2);
    await act(() => transport.setLoopOverride(override));
    expect(await walk(xs.length)).toEqual(near([...xs]));
    await renderer.unmount();
  });

  it('shows the clip time on the return pass of a ping-pong clip', async () => {
    const { renderer, walk } = await playing(PINGPONG);
    await walk(5);
    await act(() => transport.pause());
    await walk(1);
    expect(transport.time).toBeCloseTo(0.75);
    await renderer.unmount();
  });

  // animation_blend_tree.cpp:145
  it('runs on back from a seek on the return pass of a ping-pong clip', async () => {
    const { renderer, walk } = await playing(PINGPONG);
    await walk(6);
    await act(() => transport.seek(0.75));
    expect(await walk(5)).toEqual(near([7.5, 5, 2.5, 0, 2.5]));
    await renderer.unmount();
  });

  it('runs on back when a ping-pong clip resumes from a pause on its return pass', async () => {
    const { renderer, walk } = await playing(PINGPONG);
    await walk(5);
    await act(() => transport.pause());
    expect(await walk(2)).toEqual(near([7.5, 7.5]));
    await act(() => transport.play());
    expect(await walk(1)).toEqual(near([5]));
    await renderer.unmount();
  });

  describe.each([
    ['its return pass', 1, 6, 5, 2.5],
    ['the pass after its first turn at a scale of -1', -1, 2, 5, 7.5],
  ])('with a mixer rebuilt while a ping-pong clip is on %s', (_pass, scale, steps, drawn, next) => {
    it('plays on along that pass', async () => {
      const { renderer, rebuildMixer, walk } = await playing(PINGPONG, scale);
      await walk(steps);
      await rebuildMixer();
      expect(await walk(1)).toEqual(near([next]));
      await renderer.unmount();
    });

    it('holds the drawn pose under a pause, and resumes along that pass', async () => {
      const { renderer, rebuildMixer, walk } = await playing(PINGPONG, scale);
      await walk(steps);
      await act(() => transport.pause());
      await rebuildMixer();
      expect(await walk(2)).toEqual(near([drawn, drawn]));
      await act(() => transport.play());
      expect(await walk(1)).toEqual(near([next]));
      await renderer.unmount();
    });
  });
});
