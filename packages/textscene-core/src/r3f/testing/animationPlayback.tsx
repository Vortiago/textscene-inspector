/**
 * Test-only: mounts a scene with an AnimationPlayer selected, plays it for half a second, and gives
 * the three scene back, so a test reads where the tracks moved the nodes.
 */

import { Fragment, Profiler } from 'react';
import {
  AnimationDriverProvider,
  useAnimationDriver,
  type AnimationDriverEntry,
} from '../contexts/AnimationDriverContext';
import { afterEach, onTestFinished, vi } from 'vitest';
import { Object3D } from 'three';
import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { DispatchedScene } from './DispatchedScene';
import { useOptionalSelection, type SelectionContextValue } from '../contexts/SelectionContext';
import {
  AnimatedValueProvider,
  useAnimatedValueRegistry,
  type AnimatedValueRegistry,
} from '../contexts/AnimatedValueContext';
import {
  AnimatedBonePosesProvider,
  useAnimatedBonePoses,
  type AnimatedBonePoseRegistry,
} from '../contexts/AnimatedBonePosesContext';
import {
  AnimationTransportProvider,
  useAnimationTransport,
  type AnimationTransport,
  type LoopOverride,
} from '../contexts/AnimationTransportContext';
import {
  createFakeResourceLoader,
  type FakeResourceLoader,
} from '../../resources/testing/createFakeResourceLoader';
import { TscnParser } from '../../parser/TscnParser';
import { createSceneGraphFromTscnScene } from '../../core/SceneGraph.testkit';

import { createGLBMesh } from '../../resources/formats/glb/glbProcessing';
import { NO_SIDECAR } from '../../resources/formats/glb/testing/noSidecar';
import { seedGlbInstance } from '../../resources/testing/seedGlbInstance';
import type { NodeHandle } from '../../scene/nodeHandle';
import { openScene, type Scene } from '../../scene/openScene';
import { HierarchyProvider } from '../contexts/HierarchyContext';
import { SceneStack } from './SceneStack';
import { NodeDispatcher } from '../NodeDispatcher';
import { RuntimePlaybackScope } from '../animation/runtimeTransport';
import '../nodes/index';

const mounted: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>[] = [];
afterEach(async () => {
  for (const renderer of mounted.splice(0)) await renderer.unmount();
});

let transport: AnimationTransport;
let values: AnimatedValueRegistry;
let bonePoses: AnimatedBonePoseRegistry;
let selection: SelectionContextValue | null;
let driver: AnimationDriverEntry | null;
function Capture({ playerPath }: { playerPath: string }) {
  driver = useAnimationDriver(playerPath);
  transport = useAnimationTransport();
  values = useAnimatedValueRegistry();
  bonePoses = useAnimatedBonePoses();
  selection = useOptionalSelection();
  return null;
}

/** One animation, "move", sliding the node at `trackPath` from x=0 to x=10 over one second. */
export function moveAnimation(trackPath: string): string {
  return `[sub_resource type="Animation" id="Move"]
resource_name = "move"
length = 1.0
tracks/0/type = "value"
tracks/0/path = NodePath("${trackPath}:position")
tracks/0/interp = 1
tracks/0/keys = {
"times": PackedFloat32Array(0, 1),
"transitions": PackedFloat32Array(1, 1),
"update": 0,
"values": [Vector3(0, 0, 0), Vector3(10, 0, 0)]
}

[sub_resource type="AnimationLibrary" id="Lib"]
_data = {
"move": SubResource("Move")
}
`;
}

export const PLAYER_BODY = 'libraries/ = SubResource("Lib")';

/**
 * Mounts `tscn` through the dispatcher with `playerPath` selected, before any resource loads that
 * `seed` did not hand the loader first.
 */
export async function mountWithPlayer(
  tscn: string,
  playerPath: string,
  {
    workspace = '3d',
    seed,
    withTree = false,
    showGizmos,
    onCommit = () => {},
  }: {
    workspace?: '2d' | '3d';
    seed?: (fake: FakeResourceLoader) => void;
    withTree?: boolean;
    showGizmos?: boolean;
    /** Runs on each React commit that renders a node of the scene. */
    onCommit?: () => void;
  } = {}
) {
  const fake = createFakeResourceLoader();
  seed?.(fake);
  const Drivers = withTree ? AnimationDriverProvider : Fragment;
  const view = (source: string) => (
    <AnimationTransportProvider>
      <Drivers>
        <AnimatedValueProvider>
          <AnimatedBonePosesProvider>
            <DispatchedScene
              sceneGraph={createSceneGraphFromTscnScene(new TscnParser().parse(source))}
              loader={fake.loader}
              workspace={workspace}
              selectedPath={playerPath}
              showGizmos={showGizmos}
              around={(nodes) => (
                <>
                  <Capture playerPath={playerPath} />
                  <Profiler id="nodes" onRender={onCommit}>
                    {nodes}
                  </Profiler>
                </>
              )}
            />
          </AnimatedBonePosesProvider>
        </AnimatedValueProvider>
      </Drivers>
    </AnimationTransportProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(view(tscn));
  mounted.push(renderer);
  const update = (source: string) => renderer.update(view(source));
  return { renderer, fake, transport, values, bonePoses, update };
}

/** The root of the three scene `renderer` mounted. */
export function sceneRoot(renderer: Awaited<ReturnType<typeof mountWithPlayer>>['renderer']): THREE.Object3D {
  const first = (renderer.scene as unknown as { children?: Array<{ instance?: THREE.Object3D }> })
    .children?.[0]?.instance;
  let root: THREE.Object3D | null | undefined = first;
  while (root?.parent) root = root.parent;
  if (!root) throw new Error('the dispatcher mounted nothing');
  return root;
}

export async function play(): Promise<void> {
  await ReactThreeTestRenderer.act(async () => transport.play());
}

/** Selects the node at `path`, or none. */
export async function select(path: string | null): Promise<void> {
  await ReactThreeTestRenderer.act(async () => {
    selection?.setSelectedNodePath(path);
    transport.setActivePath(path);
  });
}

export async function selectClip(name: string): Promise<void> {
  await ReactThreeTestRenderer.act(async () => transport.selectClip(name));
}

export async function pause(): Promise<void> {
  await ReactThreeTestRenderer.act(async () => transport.pause());
}

export async function seek(time: number): Promise<void> {
  await ReactThreeTestRenderer.act(async () => transport.seek(time));
}

export async function pauseAt(time: number): Promise<void> {
  await ReactThreeTestRenderer.act(async () => {
    transport.pause();
    transport.seek(time);
  });
}

/** Binds the clips of the selected player for another mixer, as an AnimationTree does. */
export async function bindForAnotherMixer(rootMotionTrack: string): Promise<void> {
  await ReactThreeTestRenderer.act(async () => void driver!.bind(rootMotionTrack));
}

/** Runs `run` while no bind finds an object to move at `path`. */
export async function withoutTargetAt(path: string, run: () => Promise<void>): Promise<void> {
  const objects = selection!.nodeObjectMap;
  const object = objects.get(path)!;
  // Not a delete: a bind would then find the object by its name.
  objects.set(path, new Object3D());
  try {
    await run();
  } finally {
    objects.set(path, object);
  }
}

export async function stop(): Promise<void> {
  await ReactThreeTestRenderer.act(async () => transport.stop());
}

/** The time that the Animation tab shows. */
export function tabTime(): number {
  return transport.time;
}

export async function overrideLoop(loopOverride: LoopOverride): Promise<void> {
  await ReactThreeTestRenderer.act(async () => transport.setLoopOverride(loopOverride));
}

/**
 * Mounts `tscn` with `playerPath` selected, lets `load` finish the loads the scene waits for, each
 * in its own `act`, plays, and runs half a second.
 */
export async function playHalfway(
  tscn: string,
  playerPath: string,
  load: (fake: FakeResourceLoader) => Promise<void> = async () => {}
): Promise<THREE.Object3D> {
  const { renderer, fake } = await mountWithPlayer(tscn, playerPath);
  await load(fake);
  await play();
  await renderer.advanceFrames(1, 0.5);
  return sceneRoot(renderer);
}

/** The named group at `names`, walking one name per level from the scene. */
export function objectAt(root: THREE.Object3D, ...names: string[]): THREE.Object3D {
  let object: THREE.Object3D | undefined = root;
  for (const name of names) object = object?.getObjectByName(name);
  if (!object) throw new Error(`nothing at ${names.join('/')}`);
  return object;
}

/**
 * @canonical Mount players driven by scene calls with the runtime transport.
 *
 * @param glbs the GLB files the scene and the view load, by path
 */
export async function mountRuntimePlayers(
  source: string,
  glbs: Readonly<Record<string, ArrayBuffer>> = {},
  beforeMount: (scene: Scene) => Promise<unknown> = async () => {}
) {
  const scene = openScene({
    source,
    rootScenePath: 'res://main.tscn',
    provider: { loadResource: async (path) => glbs[path] ?? null },
  });
  await beforeMount(scene);
  const graph = scene.written()!;
  const parsed = graph.scenes.get(graph.rootScene)!;
  const fake = createFakeResourceLoader();
  for (const [path, data] of Object.entries(glbs))
    seedGlbInstance(fake, path, await createGLBMesh(data, NO_SIDECAR));
  const { loader } = fake;
  const renderer = await ReactThreeTestRenderer.create(
    <HierarchyProvider value={{ scene, sceneGraph: graph, panelId: 'p' }}>
      <RuntimePlaybackScope>
        <AnimatedBonePosesProvider>
          <SceneStack loader={loader} scene={parsed} workspace="3d">
            <NodeDispatcher nodes={parsed.nodes} />
          </SceneStack>
        </AnimatedBonePosesProvider>
      </RuntimePlaybackScope>
    </HierarchyProvider>
  );
  onTestFinished(async () => {
    await renderer.unmount();
    scene.dispose();
  });
  const root = sceneRoot(renderer);
  async function call(player: string, method: string, ...args: (string | number | boolean)[]) {
    await ReactThreeTestRenderer.act(async () => {
      await scene.getNode(player).call(method, ...args);
    });
  }
  async function set(path: string, property: string, value: Parameters<NodeHandle['set']>[1]) {
    const node = await vi.waitFor(() => scene.getNode(path));
    await ReactThreeTestRenderer.act(async () => node.set(property, value));
  }
  return { root, call, set, renderer };
}
