import { describe, expect, it } from 'vitest';
import { TscnParser } from '../parser/TscnParser';
import { synthesiseGLBScene } from '../resources/glbRoot';
import { standaloneViewportContent } from '../nodes/viewport/subviewport/viewportContent';
import {
  at,
  GLB_KINDS,
  hostSource,
  MODEL,
  modelOf,
  mountGlbScene,
  seedModel,
  RELAY,
} from './glbRoot.testkit';
import { liveGlobalTransform3D } from './liveGlobalTransform';
import { liveTreeOf } from './liveSceneTree';
import { contextOver, sceneCacheOver, sourcesOver } from './liveSceneTree.testkit';
import { node2dWorldPosition } from './node2dWorldTransform';
import { nodeEscapesParent } from './nodeEscapesParent';
import { translated } from '../parser/testing/parserKit';

const HEADINGS = ['', 'type="Node3D"', 'type="StaticBody3D"', 'type="Node2D"'];
const CASES = HEADINGS.flatMap((type) => GLB_KINDS.map((kind) => ({ type, kind })));

describe.each(CASES)('the root of a $kind GLB under a heading with type "$type"', ({ type, kind }) => {
  it('stands where the importer put it when the heading writes no transform', async () => {
    const { isDrawn, x } = await mountGlbScene(hostSource({ type }), await seedModel(kind));
    expect([isDrawn(), x()]).toEqual([true, 15]);
  });

  it('hides the model with visible = false', async () => {
    const source = hostSource({ type, lines: 'visible = false' });
    const { isDrawn } = await mountGlbScene(source, await seedModel(kind));
    expect(isDrawn()).toBe(false);
  });

  it('leaves its parent with top_level = true', async () => {
    const source = hostSource({ type, lines: `${at(3)}\ntop_level = true` });
    const { x } = await mountGlbScene(source, await seedModel(kind));
    expect(x()).toBe(3);
  });

  it('follows a RemoteTransform3D', async () => {
    const source = hostSource({ type, lines: at(-2), siblings: RELAY });
    const { x } = await mountGlbScene(source, await seedModel(kind));
    expect(x()).toBeCloseTo(12);
  });

  it('follows an edit of its heading', async () => {
    const source = hostSource({ type, lines: 'visible = false' });
    const { isDrawn, x, edit } = await mountGlbScene(source, await seedModel(kind));
    await edit(hostSource({ type, lines: at(3) }));
    expect([isDrawn(), x()]).toEqual([true, 13]);
    await edit(hostSource({ type, lines: `${at(3)}\ntop_level = true\nvisible = false` }));
    expect([isDrawn(), x()]).toEqual([false, 3]);
    await edit(hostSource({ type }));
    expect([isDrawn(), x()]).toEqual([true, 15]);
  });

  it('takes a host write of transform, visible and top_level', async () => {
    const { isDrawn, x, write } = await mountGlbScene(
      hostSource({ type, lines: at(3) }),
      await seedModel(kind)
    );
    await write('Root/Target', { transform: translated(4, 0, 0) });
    expect([isDrawn(), x()]).toEqual([true, 14]);
    await write('Root/Target', { visible: 'false', top_level: 'true' });
    expect([isDrawn(), x()]).toEqual([false, 3]);
  });

  it('takes an animated visible value and gives it back', async () => {
    const { isDrawn, animateVisible } = await mountGlbScene(hostSource({ type }), await seedModel(kind));
    await animateVisible('Root/Target', [0]);
    expect(isDrawn()).toBe(false);
    await animateVisible('Root/Target', null);
    expect(isDrawn()).toBe(true);
  });

  it('carries a direct child and a child below a GLB object', async () => {
    const siblings = `[node name="Direct" type="Node3D" parent="Target"]
${at(1)}
[node name="Attached" type="Node3D" parent="Target/Part"]
${at(1)}`;
    const source = hostSource({ type, lines: at(-2), siblings });
    const { x } = await mountGlbScene(source, await seedModel(kind));
    expect([x('Direct'), x('Attached')]).toEqual([9, 9]);
  });

  it('carries a direct child from where the importer put it', async () => {
    const siblings = `[node name="Direct" type="Node3D" parent="Target"]\n${at(1)}`;
    const { x } = await mountGlbScene(hostSource({ type, siblings }), await seedModel(kind));
    expect(x('Direct')).toBe(16);
  });
});

describe('an instance of a scene that instances a GLB', () => {
  const INNER = 'res://inner.tscn';
  const inner = `[gd_scene format=3]
[ext_resource type="PackedScene" path="${MODEL}" id="1"]
[node name="Inner" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${at(2)}
`;

  it.each([
    ['visible = false', false, 12],
    ['top_level = true', true, 2],
    [at(4), true, 14],
  ])('takes %s from the outer scene', async (lines, isDrawn, x) => {
    const override = `[node name="Model" parent="Target" index="0"]\n${lines}`;
    const source = hostSource({ path: INNER, siblings: override });
    const view = await mountGlbScene(source, await seedModel('plain'), { scenes: { [INNER]: inner } });
    expect([view.isDrawn(), view.x()]).toEqual([isDrawn, x]);
  });
});

describe('a GLB opened on its own', () => {
  it.each(GLB_KINDS)('draws the %s model', async (kind) => {
    const { isDrawn, x } = await mountGlbScene('', await seedModel(kind), { file: MODEL });
    expect([isDrawn(), x()]).toEqual([true, 5]);
  });

  it.each(GLB_KINDS)('keeps the %s model after a host write', async (kind) => {
    const { isMounted, isDrawn, write } = await mountGlbScene('', await seedModel(kind), { file: MODEL });
    await write('model', { visible: 'false' });
    expect([isMounted('Part'), isDrawn()]).toEqual([true, false]);
  });
});

describe('a write below a GLB opened on its own', () => {
  it.each(GLB_KINDS)('hides an object of a %s GLB', async (kind) => {
    const { write, isDrawn } = await mountGlbScene('', await seedModel(kind), { file: MODEL });
    expect(isDrawn()).toBe(true);
    await write('model/Part', { visible: 'false' });
    expect(isDrawn()).toBe(false);
  });

  it.each(['model/Part', 'model/Part/Tip', 'model/Absent'])(
    'adds no node for a write to %s',
    async (path) => {
      const { write, objectCount } = await mountGlbScene('', await seedModel('plain'), { file: MODEL });
      const opened = objectCount();
      await write(path, { visible: 'false' });
      expect(objectCount()).toBe(opened);
    }
  );
});

describe('a GLB with no object', () => {
  const child = '[node name="Direct" type="Node3D" parent="Target"]';

  it.each([
    ['loads', () => {}],
    ['failed to load', (fake) => fake.scenes.seed(MODEL, null)],
    [
      'failed to parse',
      (fake) => {
        fake.scenes.seed(MODEL, synthesiseGLBScene(MODEL));
        fake.glbMeshes.seed(MODEL, null);
      },
    ],
  ] satisfies [string, Parameters<typeof mountGlbScene>[1]][])(
    'hides its own children with visible = false while the file %s',
    async (_, seed) => {
      const shown = await mountGlbScene(hostSource({ siblings: child }), seed);
      expect(shown.isDrawn('Direct')).toBe(true);
      const hidden = await mountGlbScene(hostSource({ lines: 'visible = false', siblings: child }), seed);
      expect(hidden.isDrawn('Direct')).toBe(false);
    }
  );
});

describe('a GLB whose load fails after the scene opens', () => {
  it.each([
    ['the scene, then the model', ['scenes', 'glbMeshes']],
    ['the model, then the scene', ['glbMeshes', 'scenes']],
  ] as const)('keeps the nodes the host adds below it mounted: %s', async (_, order) => {
    const siblings = '[node name="Direct" type="Node3D" parent="Target"]';
    const { named, failLoad } = await mountGlbScene(hostSource({ siblings }), () => {});
    const direct = named('Direct');
    for (const cache of order) {
      await failLoad(cache);
      expect(named('Direct')).toBe(direct);
    }
  });
});

describe('a reader of the live tree', () => {
  async function treeOf(source: string) {
    const main = new TscnParser().parse(source);
    const ctx = contextOver(
      main,
      { [MODEL]: synthesiseGLBScene(MODEL) },
      { [MODEL]: await modelOf('plain') }
    );
    return { main, ctx, tree: liveTreeOf(main.nodes, ctx) };
  }

  it('reads the global transform a joint and a look-at target take', async () => {
    const { tree } = await treeOf(hostSource({ lines: at(-2) }));
    expect(liveGlobalTransform3D(tree, 'Root/Target')?.origin.x).toBe(8);
  });

  it('reads the import transform of the root under a heading that writes none', async () => {
    const { tree } = await treeOf(hostSource({}));
    expect(liveGlobalTransform3D(tree, 'Root/Target')?.origin.x).toBe(15);
    expect(liveGlobalTransform3D(tree, 'Root/Target/Part/Tip')?.origin.x).toBe(15);
  });

  it('starts a Node2D below the root at its own position', async () => {
    const flat = '[node name="Flat" type="Node2D" parent="Target"]\nposition = Vector2(7, 0)';
    const { main, ctx } = await treeOf(hostSource({ siblings: flat }));
    expect(node2dWorldPosition(main.nodes, ctx, 'Root/Target/Flat')?.x).toBe(7);
  });

  it('starts the root clear of a CanvasItem parent and keeps it with a Node3D one', async () => {
    const { tree } = await treeOf(hostSource({}));
    const { node } = tree.at('Root/Target')!.step;
    expect(nodeEscapesParent(node, 'CanvasItem')).toBe(true);
    expect(nodeEscapesParent(node, 'Node3D')).toBe(false);
  });

  it('makes a SubViewport with a Sprite2D beside the GLB a 3D viewport', () => {
    const main = new TscnParser().parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="${MODEL}" id="mesh"]
[node name="View" type="SubViewport"]
[node name="Flat" type="Sprite2D" parent="."]
[node name="Target" parent="." instance=ExtResource("mesh")]
`);
    const sources = sourcesOver(sceneCacheOver({ [MODEL]: synthesiseGLBScene(MODEL) }));
    expect(standaloneViewportContent(main.nodes[0]!, main.externalResources, sources).kind).toBe('3d');
  });
});
