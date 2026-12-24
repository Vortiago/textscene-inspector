import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { GLBSceneRoot } from './Component';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { ResourceLoader } from '../../../resources/ResourceLoader';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import {
  AnimationTransportProvider,
  ProvidedAnimationTransport,
  useAnimationTransport,
  type AnimationTransport,
} from '../../contexts/AnimationTransportContext';
import { SelectionProvider } from '../../contexts/SelectionContext';
import { NodePathProvider } from '../../contexts/NodePathContext';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { AnimationLoopMode } from '../../../godot/scene/animation';
import { setClipLoopMode } from '../../animation/clipLoopMode';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { animatedGlb } from '../../../resources/formats/glb/testing/animatedGlb';
import { blendShapesGlb } from '../../../resources/formats/glb/testing/blendShapesGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { tagAsLoadedGlb } from '../../../resources/formats/glb/testing/loadedGlbTags';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import type { LiveNode } from '../../../resources/liveNode';
import { synthesiseGLBScene } from '../../../resources/glbRoot';
import { worldPosition } from './glbGraph.testkit';

const GLB_PATH = 'res://player.glb';
// A .glb opened as the scene is its own root, named after the file.
const GLB_NODE_PATH = 'player';
// As in Godot, clips surface on an AnimationPlayer child, so selecting this path, not the GLB
// root, activates the driver.
const GLB_ANIM_PATH = 'player/AnimationPlayer';

/** A GLB-like object: a Scene group with a movable child, carrying clips. 'slide' imports as `slideLoopMode`. */
function makeAnimatedGlb(slideLoopMode: number): THREE.Object3D {
  const root = new THREE.Group();
  root.name = 'Scene';
  const mover = new THREE.Object3D();
  mover.name = 'Mover';
  root.add(mover);

  // 'slide' moves Mover x 0 -> 10 over 1s; 'idle' is a no-op marker clip.
  const slide = new THREE.AnimationClip('slide', 1, [
    new THREE.VectorKeyframeTrack('Mover.position', [0, 1], [0, 0, 0, 10, 0, 0]),
  ]);
  const idle = new THREE.AnimationClip('idle', 1, [
    new THREE.VectorKeyframeTrack('Mover.position', [0, 1], [0, 0, 0, 0, 0, 0]),
  ]);
  setClipLoopMode(slide, slideLoopMode);
  root.animations = [idle, slide];
  tagAsLoadedGlb(root);
  return root;
}

/** The node by which an instancing scene sets properties on the AnimationPlayer of the GLB. */
function playerOverride(rawProperties: Record<string, string>): LiveNode {
  return {
    name: 'AnimationPlayer',
    type: '',
    rawProperties,
    properties: {},
    children: [],
    overridesExistingNode: true,
  };
}

function makeLoader(glb: THREE.Object3D): ResourceLoader {
  const fake = createFakeResourceLoader();
  fake.glbMeshes.seed(GLB_PATH, glb);
  return fake.loader;
}

// Every mounted root is torn down after its test. A root left alive can still re-render its
// Capture after the next test mounts, pointing `transport` at the stale scene.
const mounted: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>[] = [];
afterEach(async () => {
  for (const renderer of mounted.splice(0)) await renderer.unmount();
});

let transport: AnimationTransport;
function Capture() {
  transport = useAnimationTransport();
  return null;
}

async function setSelection(path: string | null) {
  await ReactThreeTestRenderer.act(async () => transport.setActivePath(path));
}

function sceneTree(loader: ResourceLoader, instance: LiveNode) {
  return (
    <ResourceLoaderProvider loader={loader}>
      <SelectionProvider>
        <AnimationTransportProvider>
          <Capture />
          <group name="Root">
            <NodePathProvider path={GLB_NODE_PATH}>
              <GLBSceneRoot node={instance} />
            </NodePathProvider>
          </group>
        </AnimationTransportProvider>
      </SelectionProvider>
    </ResourceLoaderProvider>
  );
}

async function mountScene({
  select = GLB_ANIM_PATH,
  slideLoopMode = AnimationLoopMode.LINEAR,
  template,
  instance = synthesiseGLBScene(GLB_PATH).nodes[0]!,
  loader = makeLoader(template ?? makeAnimatedGlb(slideLoopMode)),
}: {
  select?: string | null;
  slideLoopMode?: number;
  template?: THREE.Object3D;
  instance?: LiveNode;
  loader?: ResourceLoader;
} = {}) {
  const renderer = await ReactThreeTestRenderer.create(sceneTree(loader, instance));
  mounted.push(renderer);
  await setSelection(select);
  return renderer;
}

function moverX(renderer: Awaited<ReturnType<typeof mountScene>>): number {
  // Mover lives inside the mounted <primitive>, the cloned GLB, so it is no fiber node: traverse
  // the THREE scene by name.
  const root = renderer.scene.instance as THREE.Object3D;
  const mover = root.getObjectByName('Mover');
  if (!mover) throw new Error('Mover not found in mounted GLB');
  return mover.position.x;
}

describe('GLBSceneRoot animation driver — transport registration', () => {
  it('registers its GLB-embedded clips only when its AnimationPlayer node is selected', async () => {
    const renderer = await mountScene({ select: null });
    expect(transport.clips).toEqual([]); // not selected -> not registered

    await setSelection(GLB_NODE_PATH);
    expect(transport.clips).toEqual([]); // the GLB root does not drive the tab

    await setSelection(GLB_ANIM_PATH);
    expect(transport.clips).toEqual(['idle', 'slide']); // the AnimationPlayer node does

    await renderer.unmount();
  });

  it('shows the Animation tab (hasPlayer) once selected', async () => {
    const renderer = await mountScene();
    expect(transport.hasPlayer).toBe(true);
    await renderer.unmount();
  });

  /** What the driver registers on a transport on which it is selected. */
  async function registrationOf(slideLoopMode: number, overrides: LiveNode[] = []) {
    await mountScene();
    const registerPlayer = vi.fn<AnimationTransport['registerPlayer']>(() => () => {});
    const provided = { ...transport, registerPlayer };
    const loader = makeLoader(makeAnimatedGlb(slideLoopMode));
    const instance = { ...synthesiseGLBScene(GLB_PATH).nodes[0]!, children: overrides };
    mounted.push(
      await ReactThreeTestRenderer.create(
        <ResourceLoaderProvider loader={loader}>
          <ProvidedAnimationTransport transport={provided}>
            <NodePathProvider path={GLB_NODE_PATH}>
              <GLBSceneRoot node={instance} />
            </NodePathProvider>
          </ProvidedAnimationTransport>
        </ResourceLoaderProvider>
      )
    );
    return registerPlayer.mock.lastCall![0];
  }

  it.each([
    ['none', AnimationLoopMode.NONE, false],
    ['linear', AnimationLoopMode.LINEAR, true],
    ['ping-pong', AnimationLoopMode.PINGPONG, true],
  ])('registers whether a clip of loop mode %s loops', async (_mode, slideLoopMode, isLooping) => {
    expect((await registrationOf(slideLoopMode)).loops).toEqual({ idle: false, slide: isLooping });
  });

  it('registers the speed that the scene sets on its AnimationPlayer', async () => {
    const { speedScale } = await registrationOf(AnimationLoopMode.NONE, [
      playerOverride({ speed_scale: '-1.0' }),
    ]);
    expect(speedScale).toBe(-1);
  });
});

describe('GLBSceneRoot animation driver — playback', () => {
  it('applies nothing while stopped — the GLB keeps its authored pose', async () => {
    const renderer = await mountScene();
    await renderer.advanceFrames(2, 0.5);
    expect(moverX(renderer)).toBeCloseTo(0);
  });

  it('drives the GLB while playing the selected clip', async () => {
    const renderer = await mountScene();
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5); // t=0.5 -> x=5
    expect(moverX(renderer)).toBeCloseTo(5, 1);
  });

  describe('a transform that the scene sets on a node of the GLB', () => {
    const moverAt = (x: number): LiveNode => ({
      ...synthesiseGLBScene(GLB_PATH).nodes[0]!,
      children: [
        {
          ...playerOverride({}),
          name: 'Mover',
          properties: { transform: { ...identityTransform3D(), origin: { x, y: 0, z: 0 } } },
        },
      ],
    });

    const rootX = (renderer: Awaited<ReturnType<typeof mountScene>>) => {
      const mover = (renderer.scene.instance as THREE.Object3D).getObjectByName('Mover')!;
      return mover.parent!.getWorldPosition(new THREE.Vector3()).x;
    };

    async function sliding() {
      const loader = makeLoader(makeAnimatedGlb(AnimationLoopMode.LINEAR));
      const renderer = await mountScene({ loader, instance: moverAt(2) });
      await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
      await ReactThreeTestRenderer.act(async () => transport.play());
      await renderer.advanceFrames(1, 0.5);
      const setTo = (x: number) => renderer.update(sceneTree(loader, moverAt(x)));
      return { renderer, setTo };
    }

    it('shows after a stop where it changed while the clip played', async () => {
      const { renderer, setTo } = await sliding();
      await setTo(4);
      await renderer.advanceFrames(1, 0.1);
      expect(moverX(renderer)).toBeCloseTo(6);
      await ReactThreeTestRenderer.act(async () => transport.stop());
      await renderer.advanceFrames(1, 0.1);
      expect(moverX(renderer)).toBe(4);
    });

    it.each([true, false])('keeps the root where it is once the text has a transform: %s', async (hasOne) => {
      const template = makeAnimatedGlb(AnimationLoopMode.LINEAR);
      template.position.x = 3;
      const loader = makeLoader(template);
      const instance = synthesiseGLBScene(GLB_PATH).nodes[0]!;
      const placed = { ...instance, properties: { transform: identityTransform3D() } };
      const renderer = await mountScene({ loader, instance: hasOne ? instance : placed });
      await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
      await ReactThreeTestRenderer.act(async () => transport.play());
      await renderer.advanceFrames(1, 0.5);
      await renderer.update(sceneTree(loader, hasOne ? placed : instance));
      await ReactThreeTestRenderer.act(async () => transport.stop());
      await renderer.advanceFrames(1, 0.1);
      expect(rootX(renderer)).toBe(hasOne ? 0 : 3);
    });

    it('gives a root that a clip moves its own transform back, also after an edit during the clip', async () => {
      const template = makeAnimatedGlb(AnimationLoopMode.LINEAR);
      template.position.x = 3;
      const moveRoot = new THREE.VectorKeyframeTrack('Scene.position', [0, 1], [0, 0, 0, 10, 0, 0]);
      template.animations = [new THREE.AnimationClip('slide', 1, [moveRoot])];
      const loader = makeLoader(template);
      const instance = synthesiseGLBScene(GLB_PATH).nodes[0]!;
      const placed = { ...instance, properties: { transform: identityTransform3D() } };
      const renderer = await mountScene({ loader, instance });
      await ReactThreeTestRenderer.act(async () => transport.play());
      await renderer.advanceFrames(1, 0.5);
      expect(rootX(renderer)).toBeCloseTo(5);
      for (const next of [placed, instance]) await renderer.update(sceneTree(loader, next));
      await ReactThreeTestRenderer.act(async () => transport.stop());
      await renderer.advanceFrames(1, 0.1);
      expect(rootX(renderer)).toBe(3);
    });

    it('leaves the node on a paused clip', async () => {
      const { renderer, setTo } = await sliding();
      await ReactThreeTestRenderer.act(async () => transport.pause());
      await renderer.advanceFrames(1, 0.1);
      await setTo(4);
      await renderer.advanceFrames(1, 0.1);
      expect(moverX(renderer)).toBeCloseTo(5);
    });
  });

  it('leaves a node that no clip of the GLB moves, over a stop and a change of the clip', async () => {
    const template = makeAnimatedGlb(AnimationLoopMode.LINEAR);
    const held = new THREE.Object3D();
    held.name = 'Held';
    template.add(held);
    const renderer = await mountScene({ template });
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5);
    const drawn = (renderer.scene.instance as THREE.Object3D).getObjectByName('Held')!;
    drawn.position.x = 8;
    await ReactThreeTestRenderer.act(async () => transport.selectClip('idle'));
    await renderer.advanceFrames(1, 0.1);
    expect(drawn.position.x).toBe(8);
    await ReactThreeTestRenderer.act(async () => transport.stop());
    await renderer.advanceFrames(1, 0.1);
    expect(drawn.position.x).toBe(8);
  });

  it('restores the authored pose on stop', async () => {
    const renderer = await mountScene();
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5);
    expect(moverX(renderer)).toBeGreaterThan(1);
    await ReactThreeTestRenderer.act(async () => transport.stop());
    await renderer.advanceFrames(1, 0);
    expect(moverX(renderer)).toBeCloseTo(0);
  });

  it.each(['active', 'playback_active'])('holds its pose while the scene sets `%s` to false', async (key) => {
    const instance = synthesiseGLBScene(GLB_PATH).nodes[0]!;
    const loader = makeLoader(makeAnimatedGlb(AnimationLoopMode.LINEAR));
    const renderer = await mountScene({ loader, instance });
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5);
    await renderer.update(sceneTree(loader, { ...instance, children: [playerOverride({ [key]: 'false' })] }));
    await renderer.advanceFrames(2, 0.1);
    expect(moverX(renderer)).toBeCloseTo(5);
  });

  it('folds the properties of two scenes that override its AnimationPlayer, the outer scene last', async () => {
    const instance = synthesiseGLBScene(GLB_PATH).nodes[0]!;
    const inner = playerOverride({ speed_scale: '2.0', active: 'false' });
    const outer = playerOverride({ active: 'true' });
    const renderer = await mountScene({ instance: { ...instance, children: [inner, outer] } });
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.25);
    expect(moverX(renderer)).toBeCloseTo(5);
  });

  it.each([
    ['that the scene adds below its root', { type: 'AnimationPlayer', overridesExistingNode: false }],
    ['that stands deeper in the file', { instanceSubPath: 'Mover' }],
  ])('reads no property of another AnimationPlayer %s', async (_where, heading) => {
    const instance = synthesiseGLBScene(GLB_PATH).nodes[0]!;
    const added = { ...playerOverride({ speed_scale: '2.0', active: 'false' }), ...heading };
    const renderer = await mountScene({ instance: { ...instance, children: [added] } });
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.25);
    expect(moverX(renderer)).toBeCloseTo(2.5);
  });

  it('plays at the `speed_scale` that the scene sets on its AnimationPlayer', async () => {
    const instance = synthesiseGLBScene(GLB_PATH).nodes[0]!;
    const children = [playerOverride({ speed_scale: '2.0' })];
    const renderer = await mountScene({ instance: { ...instance, children } });
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.25);
    expect(moverX(renderer)).toBeCloseTo(5);
  });

  it('restores the authored pose when it loses selection mid-playback', async () => {
    const renderer = await mountScene();
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5);
    expect(moverX(renderer)).toBeGreaterThan(1);
    await setSelection('Root/SomethingElse'); // deselect the GLB driver
    await renderer.advanceFrames(1, 0);
    expect(moverX(renderer)).toBeCloseTo(0);
  });
});

it('plays a clip that moves the root of a GLB opened as the scene', async () => {
  const nodes = [{ name: 'Thing', mesh: 0, translation: [5, 0, 0] }];
  const file = animatedGlb(nodesGlb(nodes, { extensionsUsed: ['GODOT_single_root'] }));
  const template = await createGLBMesh(file, NO_SIDECAR);
  const track = new THREE.VectorKeyframeTrack('Thing.position', [0, 1], [5, 0, 0, 6, 0, 0]);
  template.animations = [new THREE.AnimationClip('move', 1, [track])];
  const renderer = await mountScene({ template });
  const originAfter = async (seconds: number) => {
    await renderer.advanceFrames(1, seconds);
    return worldPosition(renderer.scene.instance, 'Thing');
  };
  expect(await originAfter(0)).toEqual([5, 0, 0]);
  await ReactThreeTestRenderer.act(async () => transport.play());
  expect(await originAfter(0.5)).toEqual([5.5, 0, 0]);
  await ReactThreeTestRenderer.act(async () => transport.stop());
  expect(await originAfter(0)).toEqual([5, 0, 0]);
});

describe('GLBSceneRoot animation driver — a clip that plays', () => {
  const STEP_SECONDS = 0.25;
  const { NONE, LINEAR, PINGPONG } = AnimationLoopMode;
  const act = (change: () => void) => ReactThreeTestRenderer.act(async () => change());

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function playing(slideLoopMode: number) {
    const renderer = await mountScene({ slideLoopMode });
    await act(() => transport.selectClip('slide'));
    await act(() => transport.play());
    return {
      /** The x of `Mover` after each of `steps` frames. */
      async walk(steps: number): Promise<number[]> {
        const xs: number[] = [];
        for (let step = 0; step < steps; step++) {
          await renderer.advanceFrames(1, STEP_SECONDS);
          await act(() => {});
          xs.push(moverX(renderer));
        }
        return xs;
      },
    };
  }

  const near = (xs: readonly number[]) => xs.map((x) => expect.closeTo(x, 4) as number);

  it('goes on from a seek', async () => {
    const { walk } = await playing(LINEAR);
    await walk(1);
    await act(() => transport.seek(0.5));
    expect(await walk(2)).toEqual(near([7.5, 0]));
  });

  it.each([
    ['once', LINEAR, [7.5, 10, 10]],
    ['loop', NONE, [7.5, 0, 2.5]],
  ] as const)('takes the %s override', async (override, loopMode, xs) => {
    const { walk } = await playing(loopMode);
    await walk(2);
    await act(() => transport.setLoopOverride(override));
    expect(await walk(xs.length)).toEqual(near(xs));
  });

  // A frozen clock lets only the first report through, so the second time comes from the pause.
  it('reports the time of the clip as it plays and as it pauses', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const { walk } = await playing(LINEAR);
    await walk(1);
    expect(transport.time).toBeCloseTo(0.25);
    await walk(1);
    await act(() => transport.pause());
    await walk(1);
    expect(transport.time).toBeCloseTo(0.5);
  });

  it('plays forward when a ping-pong clip resumes from a pause on its return pass', async () => {
    const { walk } = await playing(PINGPONG);
    expect(await walk(6)).toEqual(near([2.5, 5, 7.5, 10, 7.5, 5]));
    await act(() => transport.pause());
    expect(await walk(1)).toEqual(near([5]));
    await act(() => transport.play());
    expect(await walk(1)).toEqual(near([7.5]));
  });
});

describe('GLBSceneRoot blend shape animation', () => {
  it('morphs a glTF node whose name the instance has too', async () => {
    const template = await createGLBMesh(blendShapesGlb({ animated: true }), NO_SIDECAR);
    const instance = { ...synthesiseGLBScene(GLB_PATH).nodes[0]!, name: 'Quad' };
    const renderer = await mountScene({ template, instance });
    await ReactThreeTestRenderer.act(async () => transport.selectClip('Raise'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.5);
    const quads = renderer.scene.instance.getObjectsByProperty('name', 'Quad') as THREE.Mesh[];
    expect(quads.map((quad) => quad.morphTargetInfluences)).toEqual([undefined, [0.5]]);
  });

  async function editDuringMorphPlayback(constantWeight = false) {
    const template = await createGLBMesh(
      blendShapesGlb({ animated: true, singleRoot: true, targetNames: ['lift'] }),
      NO_SIDECAR
    );
    if (constantWeight) template.animations[0]!.tracks[0]!.values.fill(0.75);
    template.animations.push(
      new THREE.AnimationClip('Slide', 1, [
        new THREE.VectorKeyframeTrack('Quad.position', [0, 1], [0, 0, 0, 1, 0, 0]),
      ])
    );
    const instance = synthesiseGLBScene(GLB_PATH).nodes[0]!;
    instance.rawProperties = { 'blend_shapes/lift': '0.25' };
    const loader = makeLoader(template);
    const renderer = await mountScene({ loader, instance });
    const quad = renderer.scene.instance.getObjectByName('Quad') as THREE.Mesh;
    await ReactThreeTestRenderer.act(async () => transport.selectClip('Raise'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(2, 0.25);
    expect(quad.morphTargetInfluences).toEqual([constantWeight ? 0.75 : 0.5]);
    await renderer.update(sceneTree(loader, { ...instance, rawProperties: {} }));
    return { renderer, quad };
  }

  it('preserves a constant animated weight while deleting its override', async () => {
    const { renderer, quad } = await editDuringMorphPlayback(true);
    await renderer.advanceFrames(1, 0.25);

    expect(quad.morphTargetInfluences).toEqual([0.75]);
    await ReactThreeTestRenderer.act(async () => transport.stop());
    await renderer.advanceFrames(1, 0);
    expect(quad.morphTargetInfluences).toEqual([0]);
  });

  it('restores the edited weight when switching to a clip that leaves it alone', async () => {
    const { renderer, quad } = await editDuringMorphPlayback();
    await ReactThreeTestRenderer.act(async () => transport.selectClip('Slide'));
    await renderer.advanceFrames(1, 0.25);

    expect(quad.morphTargetInfluences).toEqual([0]);
    expect(quad.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(0.25);
  });

  it('draws the base position for an animated weight at the Godot cutoff', async () => {
    const template = await createGLBMesh(blendShapesGlb({ animated: true, deltaScale: 10_000 }), NO_SIDECAR);
    const renderer = await mountScene({ template });
    const quad = renderer.scene.instance.getObjectByName('Quad') as THREE.Mesh;

    await ReactThreeTestRenderer.act(async () => transport.selectClip('Raise'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.0001);

    expect(quad.getVertexPosition(2, new THREE.Vector3()).y).toBe(0.5);
  });

  it.each(['default', 'child override', 'root override', 'removed root override'])(
    'restores its %s after playback',
    async (mode) => {
      const removed = mode === 'removed root override';
      const singleRoot = mode === 'root override' || removed;
      const template = await createGLBMesh(
        blendShapesGlb({ animated: true, meshWeights: [1], targetNames: ['lift'], singleRoot }),
        NO_SIDECAR
      );
      const rawProperties = { 'blend_shapes/lift': '0.25' };
      const instance = synthesiseGLBScene(GLB_PATH).nodes[0]!;
      if (singleRoot) instance.rawProperties = rawProperties;
      if (mode === 'child override') {
        instance.children.push({
          children: [],
          name: 'Quad',
          type: '',
          properties: {},
          rawProperties,
          overridesExistingNode: true,
        });
      }
      const loader = makeLoader(template);
      const renderer = await mountScene({ loader, instance });
      const quad = renderer.scene.instance.getObjectByName('Quad') as THREE.Mesh;
      expect(quad.morphTargetInfluences).toEqual([mode === 'default' ? 0 : 0.25]);

      await ReactThreeTestRenderer.act(async () => transport.selectClip('Raise'));
      await ReactThreeTestRenderer.act(async () => transport.play());
      await renderer.advanceFrames(1, 0.5);
      expect(quad.morphTargetInfluences).toEqual([0.5]);

      if (removed) {
        await renderer.update(sceneTree(loader, { ...instance, rawProperties: {} }));
        expect(renderer.scene.instance.getObjectByName('Quad')).toBe(quad);
      }
      await ReactThreeTestRenderer.act(async () => transport.stop());
      await renderer.advanceFrames(1, 0);
      expect(quad.morphTargetInfluences).toEqual([mode === 'default' || removed ? 0 : 0.25]);
    }
  );
});

describe('GLBSceneRoot animation driver — preview speed + loop override (#224)', () => {
  it('scales the advance rate by the preview playbackSpeed multiplier', async () => {
    const renderer = await mountScene();
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.setPlaybackSpeed(2));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 0.25); // 0.25 * 2 = 0.5 -> x=5
    expect(moverX(renderer)).toBeCloseTo(5, 1);
  });

  it('loops a LOOP_LINEAR clip forever under "auto", wrapping around past the clip length', async () => {
    const renderer = await mountScene();
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 1.5); // 1.5 mod 1.0 = 0.5 -> x=5, not clamped at 10
    expect(moverX(renderer)).toBeCloseTo(5, 1);
  });

  it('"once" forces a single clamped pass on a LOOP_LINEAR clip', async () => {
    const renderer = await mountScene();
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.setLoopOverride('once'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 1.5); // past the 1s length -> clamped at the final key
    expect(moverX(renderer)).toBeCloseTo(10, 1);
  });

  it('plays a LOOP_NONE clip as one clamped pass under "auto"', async () => {
    const renderer = await mountScene({ slideLoopMode: AnimationLoopMode.NONE });
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 1.5);
    expect(moverX(renderer)).toBeCloseTo(10, 1);
  });

  it('plays a LOOP_PINGPONG clip forwards and then backwards under "auto"', async () => {
    const renderer = await mountScene({ slideLoopMode: AnimationLoopMode.PINGPONG });
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 1.25); // forward 1s, back 0.25s -> t=0.75 -> x=7.5
    expect(moverX(renderer)).toBeCloseTo(7.5, 1);
  });

  it('"loop" repeats a LOOP_NONE clip', async () => {
    const renderer = await mountScene({ slideLoopMode: AnimationLoopMode.NONE });
    await ReactThreeTestRenderer.act(async () => transport.selectClip('slide'));
    await ReactThreeTestRenderer.act(async () => transport.setLoopOverride('loop'));
    await ReactThreeTestRenderer.act(async () => transport.play());
    await renderer.advanceFrames(1, 1.5);
    expect(moverX(renderer)).toBeCloseTo(5, 1);
  });
});
