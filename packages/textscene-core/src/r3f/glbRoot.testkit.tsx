import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { SceneGraph } from '../core/SceneGraph';
import { parseTscnContent } from '../scene/parseScene';
import { TscnParser } from '../parser/TscnParser';
import { translated } from '../parser/testing/parserKit';
import { writtenSceneGraph } from '../scene/writtenScene';
import {
  createFakeResourceLoader,
  type FakeResourceLoader,
} from '../resources/testing/createFakeResourceLoader';
import { createGLBMesh } from '../resources/formats/glb/glbProcessing';
import { importedBoneTables } from '../resources/formats/glb/godotNodes';
import { nodesGlb } from '../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../resources/formats/glb/testing/noSidecar';
import { seedGlbInstance } from '../resources/testing/seedGlbInstance';
import {
  AnimatedValueProvider,
  animatedValueKey,
  useAnimatedValueRegistry,
  type AnimatedValueRegistry,
} from './contexts/AnimatedValueContext';
import { worldPosition } from './internal/glb-scene-root/glbGraph.testkit';
import { DispatchedScene } from './testing/DispatchedScene';
import { settleLoads } from './testing/settleLoads';
import { visibleInTree } from './visibleInTree';
import '../nodes/node/index';
import './nodes/index';

export const MODEL = 'res://model.glb';
export const GLB_KINDS = ['plain', 'rigged'] as const;
export type GlbKind = (typeof GLB_KINDS)[number];

/** The imported root stands here, so a heading that writes no transform is told from one at the origin. */
const IMPORTED_ROOT_X = 5;

export const at = (x: number) => `transform = ${translated(x, 0, 0)}`;

/** A relay at x = 2 that drives `Target`. */
export const RELAY = `[node name="Relay" type="RemoteTransform3D" parent="."]
${at(2)}
remote_path = NodePath("../Target")`;

/** @param basis The rotation and the scale of the imported root, as glTF writes them. */
export async function modelOf(kind: GlbKind, basis: object = {}): Promise<THREE.Object3D> {
  const root = { name: 'Model', translation: [IMPORTED_ROOT_X, 0, 0], ...basis };
  const singleRoot = { extensionsUsed: ['GODOT_single_root'] };
  const part = { name: 'Part', mesh: 0, children: [2] };
  const tip = { name: 'Tip', mesh: 0 };
  const bytes =
    kind === 'plain'
      ? nodesGlb([{ ...root, children: [1] }, part, tip], singleRoot)
      : nodesGlb(
          [{ ...root, children: [1, 3, 4] }, part, tip, { name: 'Bone' }, { name: 'Body', mesh: 0, skin: 0 }],
          { ...singleRoot, skins: [{ joints: [3] }] }
        );
  const model = await createGLBMesh(bytes, NO_SIDECAR);
  if (Boolean(importedBoneTables(model)) !== (kind === 'rigged')) throw new Error(`expected a ${kind} GLB`);
  return model;
}

/** A scene whose root stands at x = 10 and holds `Target`, an instance of the file at `path`. */
export function hostSource({
  type = '',
  lines = '',
  siblings = '',
  path = MODEL,
}: {
  type?: string;
  lines?: string;
  siblings?: string;
  path?: string;
}): string {
  return `[gd_scene format=3]
[ext_resource type="PackedScene" path="${path}" id="mesh"]
[node name="Root" type="Node3D"]
${at(10)}
[node name="Target" ${type} parent="." instance=ExtResource("mesh")]
${lines}
${siblings}
`;
}

let animatedValues: AnimatedValueRegistry;
function AnimatedValues() {
  animatedValues = useAnimatedValueRegistry();
  return null;
}

type Seed = (fake: FakeResourceLoader) => void;

export async function seedModel(kind: GlbKind): Promise<Seed> {
  const model = await modelOf(kind);
  return (fake) => seedGlbInstance(fake, MODEL, model);
}

/** The mounted scene of `source`, and what a user or a host then does to it. */
export async function mountGlbScene(
  source: string,
  seed: Seed,
  { file = 'res://main.tscn', scenes = {} }: { file?: string; scenes?: Record<string, string> } = {}
) {
  const fake = createFakeResourceLoader();
  seed(fake);
  for (const [path, text] of Object.entries(scenes)) fake.scenes.seed(path, new TscnParser().parse(text));
  const graphOf = (text: string) => {
    const { sceneGraph, error } = parseTscnContent(text, file);
    if (!sceneGraph) throw new Error(`expected a scene, got ${error}`);
    return sceneGraph;
  };
  const scene = (graph: SceneGraph, writes: Record<string, Record<string, string>> = {}) => (
    <AnimatedValueProvider>
      <AnimatedValues />
      <DispatchedScene
        sceneGraph={writtenSceneGraph(graph, new Map(Object.entries(writes)), [])}
        loader={fake.loader}
      />
    </AnimatedValueProvider>
  );
  const opened = graphOf(source);
  const renderer = await ReactThreeTestRenderer.create(scene(opened));
  await settleLoads();
  const root = renderer.scene.instance as unknown as THREE.Object3D;
  const named = (name: string) => {
    const object = root.getObjectByName(name);
    if (!object) throw new Error(`expected ${name} in the mounted scene`);
    return object;
  };
  return {
    named,
    objectCount: () => {
      let count = 0;
      root.traverse(() => count++);
      return count;
    },
    failLoad: async (cache: 'scenes' | 'glbMeshes') => {
      await ReactThreeTestRenderer.act(async () => fake[cache]._fail(MODEL, 'expected failure'));
      await settleLoads();
    },
    isMounted: (name: string) => root.getObjectByName(name) !== undefined,
    isDrawn: (name = 'Part') => visibleInTree(named(name)),
    x: (name = 'Part') => worldPosition(root, name)[0]!,
    edit: async (text: string) => {
      await renderer.update(scene(graphOf(text)));
      await settleLoads();
    },
    write: async (path: string, texts: Record<string, string>) => {
      await renderer.update(scene(opened, { [path]: texts }));
      await settleLoads();
    },
    animateVisible: async (path: string, value: number[] | null) => {
      await ReactThreeTestRenderer.act(async () =>
        animatedValues.set(animatedValueKey(path, 'visible'), value)
      );
    },
  };
}
