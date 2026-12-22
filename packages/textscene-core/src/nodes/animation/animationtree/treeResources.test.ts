/**
 * `resolveTreeRoot` turns an AnimationTree's `tree_root` SubResource into a typed `AnimNode` graph
 * by following the AnimationNode* SubResources and a BlendTree's `node_connections`. THREE-free
 * and React-free, like `resolveAnimations`.
 */

import { describe, it, expect } from 'vitest';
import { TscnParser } from '../../../parser/TscnParser';
import type { TscnInternalResource } from '../../../parser/types';
import { resolveTreeRoot, type AnimNode } from './treeResources';
import { subResource } from '../../../testing/subResource';

/** The node on the output of a root that is a BlendTree. */
function outputOf(root: AnimNode | null): AnimNode {
  if (root?.kind !== 'blendtree') throw new Error(`expected a BlendTree at the root, got ${root?.kind}`);
  return root.output;
}

describe('resolveTreeRoot — leaves', () => {
  it('resolves an AnimationNodeAnimation reference to an animation leaf', () => {
    const resources = [subResource('AnimationNodeAnimation', '17', { animation: '&"idle"' })];
    const root = resolveTreeRoot('SubResource("17")', resources);
    expect(root).toEqual({ kind: 'animation', clip: 'idle' });
  });
});

describe('resolveTreeRoot — blend tree', () => {
  it('wires a Blend2 from output through node_connections to its two clips', () => {
    const resources = [
      subResource('AnimationNodeAnimation', 'idle', { animation: '&"idle"' }),
      subResource('AnimationNodeAnimation', 'walk', { animation: '&"walk"' }),
      subResource('AnimationNodeBlend2', 'blend', {}),
      subResource('AnimationNodeBlendTree', 'tree', {
        'nodes/mix/node': 'SubResource("blend")',
        'nodes/a/node': 'SubResource("idle")',
        'nodes/b/node': 'SubResource("walk")',
        node_connections: '[&"output", 0, &"mix", &"mix", 0, &"a", &"mix", 1, &"b"]',
      }),
    ];

    expect(outputOf(resolveTreeRoot('SubResource("tree")', resources))).toEqual({
      kind: 'blend2',
      name: 'mix',
      filtered: false,
      in0: { kind: 'animation', clip: 'idle' },
      in1: { kind: 'animation', clip: 'walk' },
    });
  });

  it('threads a TimeScale node through to its single input', () => {
    const resources = [
      subResource('AnimationNodeAnimation', 'run', { animation: '&"run"' }),
      subResource('AnimationNodeTimeScale', 'ts', {}),
      subResource('AnimationNodeBlendTree', 'tree', {
        'nodes/scale/node': 'SubResource("ts")',
        'nodes/clip/node': 'SubResource("run")',
        node_connections: '[&"output", 0, &"scale", &"scale", 0, &"clip"]',
      }),
    ];

    expect(outputOf(resolveTreeRoot('SubResource("tree")', resources))).toEqual({
      kind: 'timescale',
      name: 'scale',
      input: { kind: 'animation', clip: 'run' },
    });
  });
});

describe('resolveTreeRoot — a BlendTree inside another node', () => {
  const nested = [
    subResource('AnimationNodeAnimation', 'idle', { animation: '&"idle"' }),
    subResource('AnimationNodeBlendTree', 'nested', {
      'nodes/a/node': 'SubResource("idle")',
      node_connections: '[&"output", 0, &"a"]',
    }),
  ];
  const IDLE = { kind: 'animation', clip: 'idle' };

  it('keeps its name in the BlendTree that holds it', () => {
    const root = resolveTreeRoot('SubResource("tree")', [
      ...nested,
      subResource('AnimationNodeBlendTree', 'tree', {
        'nodes/inner/node': 'SubResource("nested")',
        node_connections: '[&"output", 0, &"inner"]',
      }),
    ]);
    expect(root).toEqual({
      kind: 'blendtree',
      name: '',
      output: { kind: 'blendtree', name: 'inner', output: IDLE },
    });
  });

  it('has the name of its state on the state alone', () => {
    const root = resolveTreeRoot('SubResource("sm")', [
      ...nested,
      subResource('AnimationNodeStateMachine', 'sm', { 'states/walk/node': 'SubResource("nested")' }),
    ]);
    expect(root).toMatchObject({
      kind: 'statemachine',
      states: [{ name: 'walk', node: { kind: 'blendtree', name: '', output: IDLE } }],
    });
  });
});

describe('resolveTreeRoot — blend tree nodes with three inputs', () => {
  const clips = ['a', 'b', 'c'].map((clip) =>
    subResource('AnimationNodeAnimation', clip, { animation: `&"${clip}"` })
  );

  /** The output `mix` of a BlendTree, a node of `type` with `clips` on its first three ports. */
  function outputWithInputs(type: string, data: Record<string, string> = {}) {
    const root = resolveTreeRoot('SubResource("tree")', [
      ...clips,
      subResource(type, 'mix', data),
      subResource('AnimationNodeBlendTree', 'tree', {
        'nodes/mix/node': 'SubResource("mix")',
        'nodes/a/node': 'SubResource("a")',
        'nodes/b/node': 'SubResource("b")',
        'nodes/c/node': 'SubResource("c")',
        node_connections: '[&"output", 0, &"mix", &"mix", 0, &"a", &"mix", 1, &"b", &"mix", 2, &"c"]',
      }),
    ]);
    return outputOf(root);
  }

  it.each([
    ['AnimationNodeAdd3', 'add3'],
    ['AnimationNodeBlend3', 'blend3'],
  ])('wires the three ports of an %s', (type, kind) => {
    expect(outputWithInputs(type)).toEqual({
      kind,
      name: 'mix',
      minus: { kind: 'animation', clip: 'a' },
      base: { kind: 'animation', clip: 'b' },
      plus: { kind: 'animation', clip: 'c' },
    });
  });

  it.each([
    ['true', true],
    ['false', false],
  ])(
    'wires the inputs of a Transition in port order with sync = %s, each with its name',
    (sync, isSynced) => {
      const names = { 'input_0/name': '"stand"', 'input_1/name': '"go"', 'input_2/name': '"fly"' };
      expect(outputWithInputs('AnimationNodeTransition', { ...names, sync })).toEqual({
        kind: 'transition',
        name: 'mix',
        isSynced,
        repairsIndex: false,
        inputs: [
          { name: 'stand', node: { kind: 'animation', clip: 'a' } },
          { name: 'go', node: { kind: 'animation', clip: 'b' } },
          { name: 'fly', node: { kind: 'animation', clip: 'c' } },
        ],
      });
    }
  );

  it('gives a Transition the inputs that only its count adds, and the repair of its index', () => {
    expect(outputWithInputs('AnimationNodeTransition', { input_count: '1' })).toEqual({
      kind: 'transition',
      name: 'mix',
      isSynced: false,
      repairsIndex: true,
      inputs: [{ name: 'state_0', node: { kind: 'animation', clip: 'a' } }],
    });
  });
});

describe('resolveTreeRoot — state machine', () => {
  it('resolves states and picks the Start-transition target as the start state', () => {
    const resources = [
      subResource('AnimationNodeAnimation', 'idle', { animation: '&"idle"' }),
      subResource('AnimationNodeAnimation', 'walk', { animation: '&"walk"' }),
      subResource('AnimationNodeStateMachine', 'sm', {
        'states/idle/node': 'SubResource("idle")',
        'states/walk/node': 'SubResource("walk")',
        transitions: '["Start", "walk", SubResource("t1")]',
      }),
    ];

    const root = resolveTreeRoot('SubResource("sm")', resources);

    expect(root).toEqual({
      kind: 'statemachine',
      name: '',
      startState: 'walk',
      states: [
        { name: 'idle', node: { kind: 'animation', clip: 'idle' } },
        { name: 'walk', node: { kind: 'animation', clip: 'walk' } },
      ],
    });
  });
});

describe('resolveTreeRoot — an input Godot refuses to play', () => {
  const idle = subResource('AnimationNodeAnimation', 'idle', { animation: '&"idle"' });
  const unconnected = (input: string) => ({
    kind: 'invalid',
    reason: `reaches ${input}, which nothing is connected to`,
  });

  /** The output `mix` of a BlendTree, a node of `type` with nothing on any port. */
  function outputWithNoInputs(type: string) {
    const root = resolveTreeRoot('SubResource("tree")', [
      subResource(type, 'mix', {}),
      subResource('AnimationNodeBlendTree', 'tree', {
        'nodes/mix/node': 'SubResource("mix")',
        node_connections: '[&"output", 0, &"mix"]',
      }),
    ]);
    return outputOf(root);
  }

  /** A BlendTree with `connections`, which holds the clip node `a` and a node `file` from a file. */
  function rootWithConnections(connections: string) {
    return resolveTreeRoot('SubResource("tree")', [
      idle,
      subResource('AnimationNodeBlendTree', 'tree', {
        'nodes/a/node': 'SubResource("idle")',
        'nodes/file/node': 'ExtResource("1_file")',
        node_connections: connections,
      }),
    ]);
  }

  // animation_blend_tree.cpp:125
  it.each([['&""'], [undefined]])('is an animation node whose animation is %s', (animation) => {
    const data: Record<string, string> = animation === undefined ? {} : { animation };
    const resources = [subResource('AnimationNodeAnimation', 'a', data)];
    expect(resolveTreeRoot('SubResource("a")', resources)).toEqual({
      kind: 'invalid',
      reason: 'reaches an animation node that names no clip',
    });
  });

  it('is the output of a BlendTree with nothing connected to it', () => {
    expect(outputOf(rootWithConnections('[]'))).toEqual(unconnected('the output of a BlendTree'));
  });

  // animation_blend_tree.cpp:1616 refuses the connection.
  it('is an input connected to a node the BlendTree does not hold', () => {
    const root = rootWithConnections('[&"output", 0, &"gone"]');
    expect(outputOf(root)).toEqual(unconnected('the output of a BlendTree'));
  });

  it('is not an input connected to a node from a file, which is unread', () => {
    expect(rootWithConnections('[&"output", 0, &"file"]')).toBeNull();
  });

  it.each([['AnimationNodeOneShot'], ['AnimationNodeTimeSeek']])(
    'is the unconnected input of an %s',
    (type) => {
      expect(outputWithNoInputs(type)).toMatchObject({
        kind: 'passthrough',
        input: unconnected('input 0 of "mix"'),
      });
    }
  );

  it.each([['AnimationNodeBlendSpace1D'], ['AnimationNodeExtension']])(
    'is not the first port of an %s, which may have no inputs',
    (type) => {
      expect(outputWithNoInputs(type)).toMatchObject({ kind: 'passthrough', input: null });
    }
  );

  it('is each unconnected input of a Sub2', () => {
    expect(outputWithNoInputs('AnimationNodeSub2')).toEqual({
      kind: 'sub2',
      name: 'mix',
      base: unconnected('input 0 of "mix"'),
      subtracted: unconnected('input 1 of "mix"'),
    });
  });
});

/**
 * A node name may hold `"`: `add_node` refuses only `/` and `output`
 * (animation_blend_tree.cpp:1490-1493), and `property_name_encode` escapes it into a quoted key
 * (ustring.cpp:5061-5062). The key and the `&"…"` token that names the node must read the same.
 */
describe('resolveTreeRoot — node names that hold a quote', () => {
  function subResources(body: string): readonly TscnInternalResource[] {
    return new TscnParser().parse(`[gd_scene format=3]\n\n${body}`).internalResources;
  }

  it('wires a BlendTree node whose name holds an escaped quote', () => {
    const resources = subResources(`[sub_resource type="AnimationNodeAnimation" id="clip"]
animation = &"idle"

[sub_resource type="AnimationNodeBlendTree" id="tree"]
"nodes/Say \\"hi\\"/node" = SubResource("clip")
node_connections = [&"output", 0, &"Say \\"hi\\""]
`);
    expect(outputOf(resolveTreeRoot('SubResource("tree")', resources))).toEqual({
      kind: 'animation',
      clip: 'idle',
    });
  });

  it('starts a StateMachine at a state whose name holds an escaped quote', () => {
    const resources = subResources(`[sub_resource type="AnimationNodeAnimation" id="clip"]
animation = &"idle"

[sub_resource type="AnimationNodeStateMachine" id="sm"]
"states/Say \\"hi\\"/node" = SubResource("clip")
transitions = [&"Start", &"Say \\"hi\\"", SubResource("t1")]
`);
    const root = resolveTreeRoot('SubResource("sm")', resources);
    expect(root).toMatchObject({
      kind: 'statemachine',
      startState: 'Say "hi"',
      states: [{ name: 'Say "hi"', node: { kind: 'animation', clip: 'idle' } }],
    });
  });

  it('still reads a plain name and a bare port through the same readers', () => {
    const resources = subResources(`[sub_resource type="AnimationNodeAnimation" id="clip"]
animation = &"idle"

[sub_resource type="AnimationNodeBlendTree" id="tree"]
nodes/clip/node = SubResource("clip")
node_connections = [&"output", 0, &"clip"]
`);
    expect(outputOf(resolveTreeRoot('SubResource("tree")', resources))).toEqual({
      kind: 'animation',
      clip: 'idle',
    });
  });
});

/**
 * A BlendTree may hold another BlendTree, and nothing stops that chain closing on itself: `add_node`
 * guards only the name, null and `/` (animation_blend_tree.cpp:1489-1493) and `connect_node` only a
 * node feeding itself (:1615-1619). `resolveTreeRoot` runs in a render-phase `useMemo` with no
 * error boundary, so a stack overflow here blanks the whole preview.
 */
describe('resolveTreeRoot — cyclic sub-resource references', () => {
  it('yields no root for a BlendTree that holds itself', () => {
    const resources = [
      subResource('AnimationNodeBlendTree', 'A', {
        'nodes/Self/node': 'SubResource("A")',
        node_connections: '[&"output", 0, &"Self"]',
      }),
    ];

    expect(resolveTreeRoot('SubResource("A")', resources)).toBeNull();
  });

  it('yields no root for two BlendTrees that hold each other', () => {
    const resources = [
      subResource('AnimationNodeBlendTree', 'A', {
        'nodes/Nested/node': 'SubResource("B")',
        node_connections: '[&"output", 0, &"Nested"]',
      }),
      subResource('AnimationNodeBlendTree', 'B', {
        'nodes/Back/node': 'SubResource("A")',
        node_connections: '[&"output", 0, &"Back"]',
      }),
    ];

    expect(resolveTreeRoot('SubResource("A")', resources)).toBeNull();
  });

  // The guard is per path, not per tree: one sub-resource wired into two ports
  // is ordinary reuse, and refusing the second would silence half the blend.
  it('still resolves one clip sub-resource wired into both Blend2 inputs', () => {
    const resources = [
      subResource('AnimationNodeAnimation', 'idle', { animation: '&"idle"' }),
      subResource('AnimationNodeBlend2', 'blend', {}),
      subResource('AnimationNodeBlendTree', 'tree', {
        'nodes/mix/node': 'SubResource("blend")',
        'nodes/a/node': 'SubResource("idle")',
        'nodes/b/node': 'SubResource("idle")',
        node_connections: '[&"output", 0, &"mix", &"mix", 0, &"a", &"mix", 1, &"b"]',
      }),
    ];

    expect(outputOf(resolveTreeRoot('SubResource("tree")', resources))).toEqual({
      kind: 'blend2',
      name: 'mix',
      filtered: false,
      in0: { kind: 'animation', clip: 'idle' },
      in1: { kind: 'animation', clip: 'idle' },
    });
  });
});
