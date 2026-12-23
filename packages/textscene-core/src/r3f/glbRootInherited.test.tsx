import { describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import {
  at,
  GLB_KINDS,
  hostSource,
  MODEL,
  modelOf,
  mountGlbScene,
  seedModel,
  type GlbKind,
} from './glbRoot.testkit';
import { contextOver, livePathsOf } from './liveSceneTree.testkit';
import { liveTreeOf } from './liveSceneTree';
import { TscnParser } from '../parser/TscnParser';
import { createGLBMesh } from '../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../resources/formats/glb/testing/noSidecar';

const BASE = 'res://base.tscn';
const MID = 'res://mid.tscn';
const NODE3D = (name: string, parent: string, lines = '') =>
  `[node name="${name}" type="Node3D" parent="${parent}"]\n${lines}\n`;
const OVERRIDE = (name: string, parent: string, lines: string) =>
  `[node name="${name}" parent="${parent}"]\n${lines}\n`;

/** A scene whose root instances the file at `path`. */
const inheriting = (lines = '', below = '', path = MODEL) => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${path}" id="7"]
[node name="Base" instance=ExtResource("7")]
${lines}
${below}
`;

const mountHost = async (
  kind: GlbKind,
  host: Omit<Parameters<typeof hostSource>[0], 'path'>,
  base: string,
  mid?: string
) =>
  mountGlbScene(hostSource({ ...host, path: mid ? MID : BASE }), await seedModel(kind), {
    scenes: { [BASE]: base, ...(mid ? { [MID]: mid } : {}) },
  });

describe.each(GLB_KINDS)('an instance of a scene whose root instances a %s GLB', (kind) => {
  it('draws the model with the transform and the children of the inheriting scene', async () => {
    const { isDrawn, x } = await mountHost(kind, {}, inheriting(at(-2), NODE3D('Below', 'Part', at(1))));
    expect([isDrawn(), x(), x('Below')]).toEqual([true, 8, 9]);
  });

  it('takes visible and top_level from the inheriting scene', async () => {
    const { isDrawn, x } = await mountHost(
      kind,
      { lines: at(3) },
      inheriting('visible = false\ntop_level = true')
    );
    expect([isDrawn(), x()]).toEqual([false, 3]);
  });

  it('lets the instance win over the inheriting scene', async () => {
    const { isDrawn, x } = await mountHost(
      kind,
      { lines: `${at(3)}\nvisible = true` },
      inheriting('visible = false')
    );
    expect([isDrawn(), x()]).toEqual([true, 13]);
  });

  it('draws the inheriting scene when it is the opened one', async () => {
    const { isDrawn, x } = await mountGlbScene(inheriting(at(3)), await seedModel(kind));
    expect([isDrawn(), x()]).toEqual([true, 3]);
  });

  it('seats the children of the instance below the GLB objects and below the nodes the base adds', async () => {
    const base = inheriting('', NODE3D('Deep', 'Part', at(1)) + NODE3D('Own', '.', at(2)));
    const siblings =
      NODE3D('Attached', 'Target/Part', at(2)) +
      NODE3D('BelowDeep', 'Target/Part/Deep', at(3)) +
      NODE3D('BelowOwn', 'Target/Own', at(4));
    const { x } = await mountHost(kind, { lines: at(0), siblings }, base);
    expect([x('Attached'), x('BelowDeep'), x('BelowOwn')]).toEqual([12, 14, 16]);
  });

  it('takes the overrides of the instance on the GLB objects and on the nodes the base adds', async () => {
    const base = inheriting('', OVERRIDE('Part', '.', 'visible = false') + NODE3D('Deep', 'Part', at(1)));
    const siblings = OVERRIDE('Part', 'Target', 'visible = true') + OVERRIDE('Deep', 'Target/Part', at(4));
    const { isDrawn, x } = await mountHost(kind, { lines: at(0), siblings }, base);
    expect([isDrawn(), x('Deep')]).toEqual([true, 14]);
  });

  it('draws through a second scene that inherits the first', async () => {
    const mid = inheriting('', NODE3D('MidDeep', 'Part', at(2)) + OVERRIDE('Deep', 'Part', at(5)), BASE);
    const siblings =
      NODE3D('BelowMid', 'Target/Part/MidDeep', at(1)) + NODE3D('HostDeep', 'Target/Part', at(3));
    const { isDrawn, x } = await mountHost(
      kind,
      { siblings },
      inheriting(at(-2), NODE3D('Deep', 'Part', at(1))),
      mid
    );
    expect([isDrawn(), x(), x('Deep'), x('MidDeep'), x('BelowMid'), x('HostDeep')]).toEqual([
      true,
      8,
      13,
      10,
      11,
      11,
    ]);
  });
});

const UNIQUE = 'unique_name_in_owner = true';
const RELAY = (target: string) =>
  `[node name="Relay" type="RemoteTransform3D" parent="."]\n${at(40)}\nremote_path = NodePath("${target}")\n`;

describe('a %Name in a scene whose root instances a GLB', () => {
  const base = (target: string) => inheriting(at(0), NODE3D('Own', '.', UNIQUE) + RELAY(target));

  it.each(['%Own', '../%Own'])('finds a node of that scene for the NodePath %s', async (target) => {
    const { x } = await mountHost('plain', { lines: at(0) }, base(target));
    expect(x('Own')).toBeCloseTo(50);
  });

  it('finds a node of that scene when it is the opened one', async () => {
    const { x } = await mountGlbScene(base('%Own'), await seedModel('plain'));
    expect(x('Own')).toBeCloseTo(40);
  });

  it('leaves the names of the outer scene to the nodes that the outer scene adds', async () => {
    const siblings =
      NODE3D('Outer', '.', UNIQUE) +
      `[node name="HostRelay" type="RemoteTransform3D" parent="Target"]\n${at(7)}\nremote_path = NodePath("%Outer")\n`;
    const { x } = await mountHost('plain', { lines: at(0), siblings }, inheriting());
    expect(x('Outer')).toBeCloseTo(17);
  });
});

describe('a %Name on an object of the inherited GLB', () => {
  const base = inheriting('', OVERRIDE('Part', '.', UNIQUE) + OVERRIDE('Tip', 'Part', UNIQUE));

  it.each([
    ['Target/%Part', 12],
    ['Target/%Tip', 12],
    ['Target/%Part/Tip', 12],
  ])('seats a child of the instance below %s', async (parent, expected) => {
    const { x } = await mountHost('plain', { lines: at(0), siblings: NODE3D('C', parent, at(2)) }, base);
    expect(x('C')).toBe(expected);
  });

  it('takes an override of the instance below it', async () => {
    const siblings = OVERRIDE('Tip', 'Target/%Part', at(3));
    const { x } = await mountHost('plain', { lines: at(0), siblings }, base);
    expect(x('Tip')).toBe(13);
  });
});

describe('a %Name that a second inheriting scene sets', () => {
  const deep = NODE3D('Deep', 'Part', `${at(1)}\n${UNIQUE}`);

  it('seats a child of the instance below a node that scene adds to a GLB object', async () => {
    const siblings = NODE3D('K', 'Target/%Deep', at(2));
    const { x } = await mountHost(
      'plain',
      { lines: at(0), siblings },
      inheriting(),
      inheriting('', deep, BASE)
    );
    expect(x('K')).toBe(13);
  });

  it('resolves for a NodePath of that scene when it is the opened one', async () => {
    const mid = inheriting(at(0), deep + RELAY('../%Deep'), BASE);
    const { x } = await mountGlbScene(mid, await seedModel('plain'), { scenes: { [BASE]: inheriting() } });
    expect(x('Deep')).toBeCloseTo(40);
  });

  it('seats a child of the instance below a GLB object that scene names', async () => {
    const mid = inheriting('', OVERRIDE('Tip', 'Part', UNIQUE), BASE);
    const siblings = NODE3D('K', 'Target/%Tip', at(2));
    const { x } = await mountHost('plain', { lines: at(0), siblings }, inheriting(), mid);
    expect(x('K')).toBe(12);
  });
});

it('seats a child of the instance below a %Name of an instance that the base adds to a GLB object', async () => {
  const INNER = 'res://inner.tscn';
  const inner = `[gd_scene format=3]\n[node name="In" type="Node3D"]\n${NODE3D('Core', '.', `${at(1)}\n${UNIQUE}`)}`;
  const base = `[gd_scene format=3]
[ext_resource type="PackedScene" path="${MODEL}" id="7"]
[ext_resource type="PackedScene" path="${INNER}" id="8"]
[node name="Base" instance=ExtResource("7")]
[node name="I" parent="Part" instance=ExtResource("8")]
`;
  const siblings = NODE3D('K', 'Target/Part/I/%Core', at(2));
  const source = hostSource({ lines: at(0), siblings, path: BASE });
  const { x } = await mountGlbScene(source, await seedModel('plain'), {
    scenes: { [BASE]: base, [INNER]: inner },
  });
  expect(x('K')).toBe(13);
});

describe('a parent_id_path into a scene whose root instances a GLB', () => {
  const base = inheriting('', NODE3D('Renamed', '.', at(1)).replace(' parent', ' unique_id=77 parent'));
  const childByTrail = (parent: string, trail: string) =>
    `[node name="K" type="Node3D" parent="${parent}" parent_id_path=PackedInt32Array(${trail})]\n${at(2)}\n`;

  it('finds the renamed parent of a child of a second inheriting scene', async () => {
    const mid = inheriting('', childByTrail('Old', '77'), BASE);
    const { x } = await mountHost('plain', { lines: at(0) }, base, mid);
    expect(x('K')).toBe(13);
  });

  it('finds the renamed parent of a child of the instance', async () => {
    const source = hostSource({ lines: at(0), siblings: childByTrail('Target/Old', '5, 77'), path: BASE });
    const { x } = await mountGlbScene(
      source.replace('name="Target"', 'name="Target" unique_id=5'),
      await seedModel('plain'),
      { scenes: { [BASE]: base } }
    );
    expect(x('K')).toBe(13);
  });

  const placesOfK = async (main: string, scenes: Record<string, string> = {}) => {
    const parse = (text: string) => new TscnParser().parse(text);
    const cached = Object.entries({ [BASE]: base, ...scenes }).map(([path, text]) => [path, parse(text)]);
    const opened = parse(main);
    const ctx = contextOver(opened, Object.fromEntries(cached), { [MODEL]: await modelOf('plain') });
    return livePathsOf(liveTreeOf(opened.nodes, ctx)).filter((path) => path.endsWith('K'));
  };

  it('leaves a child at its GLB object where the trail enters another instance of the same name', async () => {
    const main = `[gd_scene format=3]
[ext_resource type="PackedScene" path="${BASE}" id="1"]
[node name="Root" type="Node3D"]
[node name="Inst" parent="." instance=ExtResource("1") unique_id=5]
[node name="Group" type="Node3D" parent="."]
[node name="Inst" parent="Group" instance=ExtResource("1") unique_id=6]
${childByTrail('Inst/Part', '6, 77')}`;
    expect(await placesOfK(main)).toEqual(['Root/Inst/Part/K']);
  });

  it('leaves a child at its GLB object where the trail enters an outer instance of the same name', async () => {
    const outer = `[gd_scene format=3]
[ext_resource type="PackedScene" path="${BASE}" id="1"]
[node name="Outer" type="Node3D"]
[node name="Inst" parent="." instance=ExtResource("1") unique_id=6]
`;
    const main = `[gd_scene format=3]
[ext_resource type="PackedScene" path="${MID}" id="1"]
[node name="Root" type="Node3D"]
[node name="Inst" parent="." instance=ExtResource("1") unique_id=5]
${childByTrail('Inst/Inst/Part', '5, 77')}`;
    expect(await placesOfK(main, { [MID]: outer })).toEqual(['Root/Inst/Inst/Part/K']);
  });
});

it.each([
  ['a node the base adds', 'Target/Own/Missing', 'Root/Target_Own_Missing#K'],
  ['a node the base adds to a GLB object', 'Target/Part/Deep/Missing', 'Root/Target_Part_Deep_Missing#K'],
  ['a GLB object the base overrides', 'Target/Part/Tip', 'Root/Target/Part/Tip/K'],
])('seats a child whose parent is below %s', async (_, parent, expected) => {
  const parse = (text: string) => new TscnParser().parse(text);
  const added = NODE3D('Own', '.') + OVERRIDE('Part', '.', at(1)) + NODE3D('Deep', 'Part');
  const main = parse(hostSource({ siblings: NODE3D('K', parent), path: BASE }));
  const ctx = contextOver(
    main,
    { [BASE]: parse(inheriting('', added)) },
    { [MODEL]: await modelOf('plain') }
  );
  expect(livePathsOf(liveTreeOf(main.nodes, ctx)).filter((path) => path.endsWith('K'))).toEqual([expected]);
});

it('orders the children of the instance among the GLB objects by the index each heading states', async () => {
  const added = (name: string, index: number, parent = '.') =>
    `[node name="${name}" type="Node3D" parent="${parent}" index="${index}"]\n`;
  const parse = (text: string) => new TscnParser().parse(text);
  const base = parse(inheriting('', added('Own', 3) + added('Own2', 4)));
  const main = parse(hostSource({ siblings: added('K', 1, 'Target'), path: BASE }));
  const parts = nodesGlb([{ name: 'Part' }, { name: 'Arm' }, { name: 'Leg' }]);
  const ctx = contextOver(main, { [BASE]: base }, { [MODEL]: await createGLBMesh(parts, NO_SIDECAR) });
  const below = livePathsOf(liveTreeOf(main.nodes, ctx)).flatMap(
    (path) => /^Root\/Target\/([^/]+)$/.exec(path)?.[1] ?? []
  );
  expect(below).toEqual(['Part', 'K', 'Arm', 'Leg', 'Own', 'Own2']);
});

describe('the index= of a child of the instance, with no object of the GLB', () => {
  const added = (name: string, parent: string, index?: number) =>
    `[node name="${name}" type="Node3D" parent="${parent}"${index === undefined ? '' : ` index="${index}"`}]\n`;
  const base = inheriting('', added('Own', '.') + added('Own2', '.'));
  const siblings = added('Deep', 'Target/Part', 0) + added('Last', 'Target') + added('First', 'Target', 0);

  it('orders the live tree while the GLB loads', () => {
    const parse = (text: string) => new TscnParser().parse(text);
    const main = parse(hostSource({ siblings, path: BASE }));
    const ctx = contextOver(main, { [BASE]: parse(base) });
    const below = livePathsOf(liveTreeOf(main.nodes, ctx)).flatMap(
      (path) => /^Root\/Target\/([^/]+)$/.exec(path)?.[1] ?? []
    );
    expect(below.filter((name) => name !== 'Deep')).toEqual(['First', 'Own', 'Own2', 'Last']);
  });

  it('orders what the viewport draws where the GLB failed to load', async () => {
    const { named, failLoad } = await mountHost('plain', { siblings }, base);
    await failLoad('glbMeshes');
    const order: string[] = [];
    named('Target').traverse(({ name }) => order.push(name));
    expect(order.filter((name) => /^(First|Own2?|Last)$/.test(name))).toEqual([
      'First',
      'Own',
      'Own2',
      'Last',
    ]);
  });
});

it('seats an override of a GLB object with no warning', async () => {
  const warn = vi.spyOn(logger, 'warn');
  await mountHost('plain', { siblings: OVERRIDE('Part', 'Target', 'visible = false') }, inheriting());
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});
