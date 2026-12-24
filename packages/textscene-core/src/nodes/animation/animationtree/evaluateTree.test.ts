/**
 * `evaluateTree` walks a resolved `AnimNode` graph at the authored `parameters/*` state into
 * per-clip weights and time scales, at a clip-weight approximation of Godot's blend math: Blend2
 * `in0·(1−amount) + in1·amount`, Add2 `base + add·amount`, and TimeScale multiplies the playback
 * rate of its input.
 */

import { describe, it, expect } from 'vitest';
import { evaluateTree } from './evaluateTree';
import { resolveTreeRoot, type AnimNode, type TransitionNode } from './treeResources';
import type { AnimationTreeProperties } from './types';
import { TscnParser } from '../../../parser/TscnParser';
import type { TscnInternalResource } from '../../../parser/types';
import { subResource } from '../../../testing/subResource';

const leaf = (clip: string): AnimNode => ({ kind: 'animation', clip });

describe('evaluateTree — leaf', () => {
  it('plays a single clip at full weight and unit time scale', () => {
    expect(evaluateTree(leaf('idle'), {}).program).toEqual([{ clip: 'idle', weight: 1, timeScale: 1 }]);
  });

  it('returns an empty program for a null tree', () => {
    expect(evaluateTree(null, {}).program).toEqual([]);
  });
});

describe('evaluateTree — Blend2', () => {
  const tree = (): AnimNode => ({
    kind: 'blend2',
    name: 'mix',
    filtered: false,
    in0: leaf('idle'),
    in1: leaf('walk'),
  });

  it('plays only input 0 at the default blend_amount of 0', () => {
    expect(evaluateTree(tree(), {}).program).toEqual([{ clip: 'idle', weight: 1, timeScale: 1 }]);
  });

  it('splits weight by blend_amount', () => {
    expect(evaluateTree(tree(), { 'mix/blend_amount': '0.25' }).program).toEqual([
      { clip: 'idle', weight: 0.75, timeScale: 1 },
      { clip: 'walk', weight: 0.25, timeScale: 1 },
    ]);
  });

  // animation_blend_tree.cpp:905-907
  it.each([
    ['2', 'walk'],
    ['-1', 'idle'],
  ])('plays one input at weight 2 at a blend_amount of %s', (amount, clip) => {
    expect(evaluateTree(tree(), { 'mix/blend_amount': amount }).program).toEqual([
      { clip, weight: 2, timeScale: 1 },
    ]);
  });
});

describe('evaluateTree — Add2', () => {
  it('keeps the base at full weight and scales the additive input', () => {
    const node: AnimNode = { kind: 'add2', name: 'gun', base: leaf('idle'), add: leaf('shoot') };
    expect(evaluateTree(node, { 'gun/add_amount': '0.5' }).program).toEqual([
      { clip: 'idle', weight: 1, timeScale: 1 },
      { clip: 'shoot', weight: 0.5, timeScale: 1 },
    ]);
  });
});

describe('evaluateTree — Add3', () => {
  const tree: AnimNode = {
    kind: 'add3',
    name: 'lean',
    minus: leaf('left'),
    base: leaf('idle'),
    plus: leaf('right'),
  };

  // animation_blend_tree.cpp:861-872
  it('plays its second input alone at the default add_amount of 0', () => {
    expect(evaluateTree(tree, {}).program).toEqual([{ clip: 'idle', weight: 1, timeScale: 1 }]);
  });

  it('adds its third input for an amount above 0', () => {
    expect(evaluateTree(tree, { 'lean/add_amount': '0.25' }).program).toEqual([
      { clip: 'idle', weight: 1, timeScale: 1 },
      { clip: 'right', weight: 0.25, timeScale: 1 },
    ]);
  });

  it('adds its first input for an amount below 0', () => {
    expect(evaluateTree(tree, { 'lean/add_amount': '-0.25' }).program).toEqual([
      { clip: 'left', weight: 0.25, timeScale: 1 },
      { clip: 'idle', weight: 1, timeScale: 1 },
    ]);
  });
});

describe('evaluateTree — Blend3', () => {
  const tree: AnimNode = {
    kind: 'blend3',
    name: 'turn',
    minus: leaf('left'),
    base: leaf('idle'),
    plus: leaf('right'),
  };

  // animation_blend_tree.cpp:942-955
  it('plays its second input alone at the default blend_amount of 0', () => {
    expect(evaluateTree(tree, {}).program).toEqual([{ clip: 'idle', weight: 1, timeScale: 1 }]);
  });

  it('blends from its second input to its third above 0', () => {
    expect(evaluateTree(tree, { 'turn/blend_amount': '0.25' }).program).toEqual([
      { clip: 'idle', weight: 0.75, timeScale: 1 },
      { clip: 'right', weight: 0.25, timeScale: 1 },
    ]);
  });

  it('blends from its second input to its first below 0', () => {
    expect(evaluateTree(tree, { 'turn/blend_amount': '-0.25' }).program).toEqual([
      { clip: 'left', weight: 0.25, timeScale: 1 },
      { clip: 'idle', weight: 0.75, timeScale: 1 },
    ]);
  });

  // animation_blend_tree.cpp:946-950
  it.each([
    ['2', 'right'],
    ['-2', 'left'],
  ])('plays one input at weight 2 at a blend_amount of %s', (amount, clip) => {
    expect(evaluateTree(tree, { 'turn/blend_amount': amount }).program).toEqual([
      { clip, weight: 2, timeScale: 1 },
    ]);
  });
});

describe('evaluateTree — Transition', () => {
  /** A Transition over `stand`, `go` and `fly`, whose file does or does not make Godot repair its index. */
  function transition(repairsIndex: boolean): TransitionNode {
    return {
      kind: 'transition',
      name: 'state',
      isSynced: false,
      repairsIndex,
      inputs: [
        { name: 'stand', node: leaf('idle') },
        { name: 'go', node: leaf('walk') },
        { name: 'fly', node: leaf('fly') },
      ],
    };
  }

  function playedClips(repairsIndex: boolean, parameters: Record<string, string>): string[] {
    return evaluateTree(transition(repairsIndex), parameters).program.map(({ clip }) => clip);
  }

  // animation_blend_tree.cpp:1328-1350
  describe.each([
    ['repairs', true],
    ['keeps', false],
  ])('whose file %s its index', (_what, repairsIndex) => {
    it.each([
      ['a saved index', { 'state/current_index': '1' }, 'walk'],
      [
        'a saved name against a saved index',
        { 'state/current_state': '"go"', 'state/current_index': '2' },
        'fly',
      ],
      ['a request alone', { 'state/transition_request': '"go"' }, 'walk'],
      [
        'a request against an index',
        { 'state/transition_request': '"go"', 'state/current_index': '2' },
        'walk',
      ],
      [
        'a request against an index past the inputs',
        { 'state/transition_request': '"go"', 'state/current_index': '9' },
        'walk',
      ],
      [
        'a request that names no input',
        { 'state/transition_request': '"swim"', 'state/current_index': '2' },
        'fly',
      ],
      ['an empty request', { 'state/transition_request': '""', 'state/current_index': '1' }, 'walk'],
    ])('plays one input for %s', (_case, parameters, clip) => {
      expect(playedClips(repairsIndex, parameters)).toEqual([clip]);
    });
  });

  // animation_blend_tree.cpp:1304-1318, :1373
  it.each([
    ['no saved index', {}],
    ['an index of -1', { 'state/current_index': '-1' }],
    ['an index one past the inputs', { 'state/current_index': '3' }],
    ['a saved name alone', { 'state/current_state': '"go"' }],
    [
      'a request that names no input, and no index',
      { 'state/transition_request': '"swim"', 'state/current_index': '-1' },
    ],
  ])('plays its first input for %s only where its file repairs the index', (_case, parameters) => {
    expect(playedClips(true, parameters)).toEqual(['idle']);
    expect(playedClips(false, parameters)).toEqual([]);
  });

  it('plays nothing with no inputs', () => {
    expect(evaluateTree({ ...transition(true), inputs: [] }, {}).program).toEqual([]);
  });

  it('leaves the rest of the tree playing where it stands on no input', () => {
    const add2: AnimNode = { kind: 'add2', name: 'lean', base: leaf('run'), add: transition(false) };
    expect(evaluateTree(add2, { 'lean/add_amount': '1' }).program).toEqual([
      { clip: 'run', weight: 1, timeScale: 1 },
    ]);
  });
});

describe('evaluateTree — TimeScale', () => {
  it('multiplies the time scale of its input', () => {
    const node: AnimNode = { kind: 'timescale', name: 'scale', input: leaf('run') };
    expect(evaluateTree(node, { 'scale/scale': '1.5' }).program).toEqual([
      { clip: 'run', weight: 1, timeScale: 1.5 },
    ]);
  });
});

describe('evaluateTree — StateMachine', () => {
  const sm: AnimNode = {
    kind: 'statemachine',
    name: '',
    startState: 'idle',
    states: [
      { name: 'idle', node: leaf('idle') },
      { name: 'walk', node: leaf('walk') },
    ],
  };

  it('plays the start state when no current_state is authored', () => {
    expect(evaluateTree(sm, {}).program).toEqual([{ clip: 'idle', weight: 1, timeScale: 1 }]);
  });

  it('honors an authored current_state parameter (top-level, bare key)', () => {
    expect(evaluateTree(sm, { current_state: '&"walk"' }).program).toEqual([
      { clip: 'walk', weight: 1, timeScale: 1 },
    ]);
  });

  it('scopes current_state under the node name when nested in a blend tree', () => {
    const nested: AnimNode = {
      kind: 'statemachine',
      name: 'sm',
      startState: 'idle',
      states: [
        { name: 'idle', node: leaf('idle') },
        { name: 'walk', node: leaf('walk') },
      ],
    };
    expect(evaluateTree(nested, { 'sm/current_state': '&"walk"' }).program).toEqual([
      { clip: 'walk', weight: 1, timeScale: 1 },
    ]);
    expect(evaluateTree(nested, { current_state: '&"walk"' }).program).toEqual([
      { clip: 'idle', weight: 1, timeScale: 1 }, // falls back to startState
    ]);
  });
});

describe('evaluateTree — the parameters of a nested tree', () => {
  /** How far each clip moves x in 0.1 s, so a case states what Godot 4.6.3 measures. */
  const X_PER_STEP: Record<string, number> = { left: -1, still: 0, right: 1 };
  const CLIP_NODES = Object.keys(X_PER_STEP).map((clip) =>
    subResource('AnimationNodeAnimation', clip, { animation: `&"${clip}"` })
  );

  function xPerStep(root: AnimNode | null, parameters: Record<string, string>): number {
    return evaluateTree(root, parameters).program.reduce(
      (x, { clip, weight, timeScale }) => x + weight * timeScale * X_PER_STEP[clip]!,
      0
    );
  }

  function resolved(rootId: string, resources: TscnInternalResource[]): AnimNode | null {
    return resolveTreeRoot(`SubResource("${rootId}")`, [...CLIP_NODES, ...resources]);
  }

  /** A BlendTree of `nodes`, sub-resource id by name. `wires` holds the source of each `node:port`. */
  function blendTree(
    id: string,
    nodes: Record<string, string>,
    wires: Record<string, string>
  ): TscnInternalResource {
    const connections = Object.entries(wires).map(([to, from]) => {
      const [node, port] = to.split(':');
      return `&"${node}", ${port}, &"${from}"`;
    });
    return subResource('AnimationNodeBlendTree', id, {
      ...Object.fromEntries(
        Object.entries(nodes).map(([name, nodeId]) => [`nodes/${name}/node`, `SubResource("${nodeId}")`])
      ),
      node_connections: `[${connections.join(', ')}]`,
    });
  }

  /** The BlendTree `id`, whose output is `mix`: a node of `type` over `clips`, in port order. */
  function mixTree(id: string, type: string, clips: string[]): TscnInternalResource[] {
    // Only a Transition reads a name for its inputs.
    const inputNames = Object.fromEntries(
      clips.map((_clip, port) => [`input_${port}/name`, `"state_${port}"`])
    );
    return [
      subResource(type, `${id}_mix`, inputNames),
      blendTree(
        id,
        { mix: `${id}_mix`, ...Object.fromEntries(clips.map((clip) => [clip, clip])) },
        { 'output:0': 'mix', ...Object.fromEntries(clips.map((clip, port) => [`mix:${port}`, clip])) }
      ),
    ];
  }

  /** The BlendTree `id`, whose output is `name`, the sub-resource `nodeId`. */
  function treeHolding(id: string, name: string, nodeId: string): TscnInternalResource {
    return blendTree(id, { [name]: nodeId }, { 'output:0': name });
  }

  /** A StateMachine that starts at the first of `states`, sub-resource id by name. */
  function machine(id: string, states: Record<string, string>): TscnInternalResource {
    return subResource('AnimationNodeStateMachine', id, {
      ...Object.fromEntries(
        Object.entries(states).map(([name, nodeId]) => [`states/${name}/node`, `SubResource("${nodeId}")`])
      ),
      transitions: `[&"Start", &"${Object.keys(states)[0]}", SubResource("auto")]`,
    });
  }

  const LEFT_RIGHT = mixTree('pair', 'AnimationNodeBlend2', ['left', 'right']);

  describe.each([
    ['AnimationNodeBlend2', 'blend_amount', '0.75', ['left', 'right'], -1, 0.5],
    ['AnimationNodeAdd2', 'add_amount', '0.75', ['still', 'right'], 0, 0.75],
    ['AnimationNodeAdd3', 'add_amount', '-0.5', ['left', 'still', 'right'], 0, -0.5],
    ['AnimationNodeBlend3', 'blend_amount', '-0.5', ['left', 'still', 'right'], 0, -0.5],
    ['AnimationNodeTransition', 'current_index', '1', ['left', 'right'], 0, 1],
    ['AnimationNodeTransition', 'transition_request', '"state_1"', ['left', 'right'], 0, 1],
    ['AnimationNodeTimeScale', 'scale', '2.0', ['right'], 1, 2],
  ])('the %s parameter %s', (type, parameter, value, clips, unset, set) => {
    const root = resolved('root', [
      ...mixTree('nested', type, clips),
      treeHolding('root', 'inner', 'nested'),
    ]);

    // animation_tree.cpp:304
    it('is read by its whole path', () => {
      expect(xPerStep(root, { [`inner/mix/${parameter}`]: value })).toBeCloseTo(set);
    });

    it('is not read by the name of its node alone', () => {
      expect(xPerStep(root, { [`mix/${parameter}`]: value })).toBeCloseTo(unset);
    });
  });

  it.each([
    [{ 'mix/blend_amount': '1.0' }, -1],
    [{ 'mix/blend_amount': '1.0', 'inner/mix/blend_amount': '0.75' }, 0.5],
    [{ 'mix/blend_amount': '0.5', 'inner/mix/blend_amount': '1.0' }, 0.5],
    [{ 'inner/mix/blend_amount': '1.0' }, 0],
  ])('keeps two nodes named `mix` apart by their trees at %o', (parameters, x) => {
    const root = resolved('root', [
      ...LEFT_RIGHT,
      subResource('AnimationNodeBlend2', 'outer', {}),
      blendTree(
        'root',
        { still: 'still', inner: 'pair', mix: 'outer' },
        { 'mix:0': 'still', 'mix:1': 'inner', 'output:0': 'mix' }
      ),
    ]);
    expect(xPerStep(root, parameters)).toBeCloseTo(x);
  });

  const TWO_PLACES: Array<[Record<string, string>, number]> = [
    [{ 'p/mix/blend_amount': '1.0', 'q/mix/blend_amount': '0.0', 'sum/add_amount': '0.5' }, 0.5],
    [{ 'p/mix/blend_amount': '0.0', 'q/mix/blend_amount': '1.0', 'sum/add_amount': '0.5' }, -0.5],
    [{ 'p/mix/blend_amount': '0.75' }, 0.5],
  ];

  it.each(TWO_PLACES)('gives one sub-resource at two places a path for each at %o', (parameters, x) => {
    const root = resolved('root', [
      ...LEFT_RIGHT,
      subResource('AnimationNodeAdd2', 'sum', {}),
      blendTree(
        'root',
        { p: 'pair', q: 'pair', sum: 'sum' },
        { 'sum:0': 'p', 'sum:1': 'q', 'output:0': 'sum' }
      ),
    ]);
    expect(xPerStep(root, parameters)).toBeCloseTo(x);
  });

  it.each(TWO_PLACES)('gives one resolved node at two places a path for each at %o', (parameters, x) => {
    const mix: AnimNode = {
      kind: 'blend2',
      name: 'mix',
      filtered: false,
      in0: leaf('left'),
      in1: leaf('right'),
    };
    const root: AnimNode = {
      kind: 'add2',
      name: 'sum',
      base: { kind: 'blendtree', name: 'p', output: mix },
      add: { kind: 'blendtree', name: 'q', output: mix },
    };
    expect(xPerStep(root, parameters)).toBeCloseTo(x);
  });

  it.each([
    ['inner/b/mix/blend_amount', 0.5],
    ['b/mix/blend_amount', -1],
  ])('reads %s of a tree two levels down as x %s', (key, x) => {
    const root = resolved('root', [
      ...LEFT_RIGHT,
      treeHolding('middle', 'b', 'pair'),
      treeHolding('root', 'inner', 'middle'),
    ]);
    expect(xPerStep(root, { [key]: '0.75' })).toBeCloseTo(x);
  });

  // animation_node_state_machine.cpp:876
  describe('a BlendTree that is a state', () => {
    it.each([
      ['walk/mix/blend_amount', 0.5],
      ['mix/blend_amount', -1],
    ])('reads %s under a root machine as x %s', (key, x) => {
      const root = resolved('root', [...LEFT_RIGHT, machine('root', { walk: 'pair' })]);
      expect(xPerStep(root, { [key]: '0.75' })).toBeCloseTo(x);
    });

    it.each([
      ['inner/walk/mix/blend_amount', 0.5],
      ['walk/mix/blend_amount', -1],
      ['inner/mix/blend_amount', -1],
    ])('reads %s under a machine in a BlendTree as x %s', (key, x) => {
      const root = resolved('root', [
        ...LEFT_RIGHT,
        machine('sm', { walk: 'pair' }),
        treeHolding('root', 'inner', 'sm'),
      ]);
      expect(xPerStep(root, { [key]: '0.75' })).toBeCloseTo(x);
    });

    it('is read under both states where a machine is a state', () => {
      const root = resolved('root', [
        ...LEFT_RIGHT,
        machine('sm', { walk: 'pair' }),
        machine('root', { go: 'sm' }),
      ]);
      expect(xPerStep(root, { 'go/walk/mix/blend_amount': '0.75' })).toBeCloseTo(0.5);
    });

    it('is read under the state the machine is in, where two states share it', () => {
      const root = resolved('root', [...LEFT_RIGHT, machine('root', { run: 'pair', walk: 'pair' })]);
      const parameters = { 'walk/mix/blend_amount': '0.75', 'run/mix/blend_amount': '0.25' };
      expect(xPerStep(root, parameters)).toBeCloseTo(-0.5);
    });
  });

  // animation_tree.cpp:308
  it.each([
    ['AnimationNodeTimeScale', { 'over/scale': '2.0' }, 1],
    ['AnimationNodeOneShot', {}, 0.5],
  ])('adds nothing to the path for an %s above the nested tree', (type, parameters, x) => {
    const root = resolved('root', [
      ...LEFT_RIGHT,
      subResource(type, 'over', {}),
      blendTree('root', { inner: 'pair', over: 'over' }, { 'over:0': 'inner', 'output:0': 'over' }),
    ]);
    expect(xPerStep(root, { ...parameters, 'inner/mix/blend_amount': '0.75' })).toBeCloseTo(x);
  });

  it.each([
    ['inner/mix/current_index', ['right']],
    ['mix/current_index', []],
  ])('reaches the input that %s names in a nested Transition', (key, clips) => {
    const root = resolved('root', [
      ...mixTree('nested', 'AnimationNodeTransition', ['left', 'right']),
      treeHolding('root', 'inner', 'nested'),
    ]);
    expect(evaluateTree(root, { [key]: '1' }).reached).toEqual(clips);
  });

  it('reads a key that the scene stores in quotes', () => {
    const { internalResources, nodes } = new TscnParser().parse(`[gd_scene format=3]

[sub_resource type="AnimationNodeAnimation" id="left"]
animation = &"left"

[sub_resource type="AnimationNodeAnimation" id="right"]
animation = &"right"

[sub_resource type="AnimationNodeBlend2" id="mix"]

[sub_resource type="AnimationNodeBlendTree" id="nested"]
nodes/left/node = SubResource("left")
nodes/right/node = SubResource("right")
"nodes/Blend2 2/node" = SubResource("mix")
node_connections = [&"output", 0, &"Blend2 2", &"Blend2 2", 0, &"left", &"Blend2 2", 1, &"right"]

[sub_resource type="AnimationNodeBlendTree" id="root"]
"nodes/Upper body/node" = SubResource("nested")
node_connections = [&"output", 0, &"Upper body"]

[node name="Tree" type="AnimationTree"]
tree_root = SubResource("root")
"parameters/Upper body/Blend2 2/blend_amount" = 0.75
`);
    const { tree_root, parameters } = nodes[0]!.properties as AnimationTreeProperties;
    expect(xPerStep(resolveTreeRoot(tree_root, internalResources), parameters)).toBeCloseTo(0.5);
  });
});

describe('evaluateTree — the clips it reaches', () => {
  const blend2: AnimNode = {
    kind: 'blend2',
    name: 'mix',
    filtered: true,
    in0: leaf('left'),
    in1: leaf('right'),
  };

  // `blend_input` animation_tree.cpp:189
  it.each(['0', '0.25', '1'])('holds both inputs of a Blend2 at blend_amount %s', (blendAmount) => {
    expect(evaluateTree(blend2, { 'mix/blend_amount': blendAmount }).reached).toEqual(['left', 'right']);
  });

  it('holds the added input of an Add2 at add_amount 0', () => {
    const add2: AnimNode = { kind: 'add2', name: 'lean', base: leaf('left'), add: leaf('right') };
    expect(evaluateTree(add2, {}).reached).toEqual(['left', 'right']);
  });

  // animation_blend_tree.cpp:991
  it('adds the subtracted input of a Sub2 at a sub_amount below 0', () => {
    const sub2: AnimNode = { kind: 'sub2', name: 'less', base: leaf('left'), subtracted: leaf('right') };
    expect(evaluateTree(sub2, { 'less/sub_amount': '-0.5' }).program).toEqual([
      { clip: 'left', weight: 1, timeScale: 1 },
      { clip: 'right', weight: 0.5, timeScale: 1 },
    ]);
  });

  // Godot 4.6.3 gives 1, -0.5 and 0.25, and the program leaves out the negative one.
  it('adds an input that two nodes subtract', () => {
    const inner: AnimNode = { kind: 'sub2', name: 'b', base: leaf('idle'), subtracted: leaf('right') };
    const outer: AnimNode = { kind: 'sub2', name: 'a', base: leaf('left'), subtracted: inner };
    expect(evaluateTree(outer, { 'a/sub_amount': '0.5', 'b/sub_amount': '0.5' }).program).toEqual([
      { clip: 'left', weight: 1, timeScale: 1 },
      { clip: 'right', weight: 0.25, timeScale: 1 },
    ]);
  });

  it.each(['add3', 'blend3'] as const)(
    'plays no outer input that is off, of an inner %s below a Sub2',
    (kind) => {
      const inner: AnimNode = {
        kind,
        name: 'b',
        minus: leaf('idle'),
        base: leaf('still'),
        plus: leaf('right'),
      };
      const outer: AnimNode = { kind: 'sub2', name: 'a', base: leaf('left'), subtracted: inner };
      for (const amount of ['0.5', '-0.5']) {
        const parameters = { 'a/sub_amount': '0.5', 'b/add_amount': amount, 'b/blend_amount': amount };
        expect(evaluateTree(outer, parameters).program).toEqual([{ clip: 'left', weight: 1, timeScale: 1 }]);
      }
    }
  );

  // Godot 4.6.3 plays the clip at 0.75.
  it('takes the subtracted share of a clip from its added one', () => {
    const sub2: AnimNode = { kind: 'sub2', name: 'less', base: leaf('left'), subtracted: leaf('left') };
    expect(evaluateTree(sub2, { 'less/sub_amount': '0.25' }).program).toEqual([
      { clip: 'left', weight: 0.75, timeScale: 1 },
    ]);
  });

  // Godot 4.6.3 moves the clip relative to its first frame.
  it('plays a clip that a Sub2 subtracts at another time scale', () => {
    const still: AnimNode = { kind: 'timescale', name: 'still', input: leaf('left') };
    const sub2: AnimNode = { kind: 'sub2', name: 'less', base: leaf('left'), subtracted: still };
    expect(evaluateTree(sub2, { 'less/sub_amount': '1', 'still/scale': '0' }).program).toEqual([
      { clip: 'left', weight: 1, timeScale: 1 },
    ]);
  });

  it('cancels a clip whose equal time scales multiply in another order', () => {
    const scaled = (...names: string[]): AnimNode =>
      names.reduceRight<AnimNode>((input, name) => ({ kind: 'timescale', name, input }), leaf('left'));
    const sub2: AnimNode = {
      kind: 'sub2',
      name: 'less',
      base: scaled('a', 'b', 'c'),
      subtracted: scaled('c', 'b', 'a'),
    };
    const parameters = { 'less/sub_amount': '1', 'a/scale': '0.1', 'b/scale': '0.2', 'c/scale': '0.3' };
    expect(evaluateTree(sub2, parameters).program).toEqual([]);
  });

  it('gives a clip the time scale that has the most weight in total', () => {
    const twice: AnimNode = { kind: 'timescale', name: 'twice', input: leaf('left') };
    const shared: AnimNode = { kind: 'add2', name: 'inner', base: leaf('left'), add: twice };
    const add2: AnimNode = { kind: 'add2', name: 'outer', base: shared, add: leaf('left') };
    const parameters = { 'inner/add_amount': '1.5', 'outer/add_amount': '1', 'twice/scale': '2' };
    expect(evaluateTree(add2, parameters).program).toEqual([{ clip: 'left', weight: 3.5, timeScale: 1 }]);
  });

  const UNREAD = 'has its weight on a node that the previewer cannot read';
  const CANCELLED: AnimNode = { kind: 'sub2', name: 'less', base: leaf('left'), subtracted: leaf('left') };
  const IDLE: AnimNode = {
    kind: 'transition',
    name: 'state',
    isSynced: false,
    repairsIndex: false,
    inputs: [],
  };

  it.each([
    ['an unread node, not a clip at weight 0', null, leaf('left'), UNREAD],
    ['an unread node, not an idle Transition at weight 0', null, IDLE, UNREAD],
    ['clips that cancel, not an unread node at weight 0', CANCELLED, null, 'gives no clip a weight above 0'],
    [
      'clips that cancel, not an idle Transition at weight 0',
      CANCELLED,
      IDLE,
      'gives no clip a weight above 0',
    ],
  ])('names %s', (_what, in0, in1, stopReason) => {
    const blend2: AnimNode = { kind: 'blend2', name: 'mix', filtered: false, in0, in1 };
    expect(evaluateTree(blend2, { 'less/sub_amount': '1' })).toMatchObject({ program: [], stopReason });
  });

  it('says why a tree plays nothing where the weights of its clips cancel', () => {
    const sub2: AnimNode = { kind: 'sub2', name: 'less', base: leaf('left'), subtracted: leaf('left') };
    expect(evaluateTree(sub2, { 'less/sub_amount': '1' })).toEqual({
      program: [],
      reached: ['left'],
      stopReason: 'gives no clip a weight above 0',
    });
  });

  it('holds the subtracted input of a Sub2, which the program does not play', () => {
    const sub2: AnimNode = { kind: 'sub2', name: 'less', base: leaf('left'), subtracted: leaf('right') };
    expect(evaluateTree(sub2, { 'less/sub_amount': '0.5' })).toMatchObject({
      reached: ['left', 'right'],
      program: [{ clip: 'left', weight: 1, timeScale: 1 }],
    });
  });

  it.each(['add3', 'blend3'] as const)('holds all three inputs of an %s at an amount of 0', (kind) => {
    const threeWay: AnimNode = {
      kind,
      name: 'turn',
      minus: leaf('left'),
      base: leaf('idle'),
      plus: leaf('right'),
    };
    expect(evaluateTree(threeWay, {}).reached).toEqual(['left', 'idle', 'right']);
  });

  it('holds only the current input of a Transition', () => {
    expect(evaluateTree(transition(false), { 'state/current_index': '1' }).reached).toEqual(['right']);
  });

  // animation_blend_tree.cpp:1377-1384
  it('holds every input of a Transition with `sync` on, and plays only the current one', () => {
    const parameters = { 'state/current_index': '1' };
    expect(evaluateTree(transition(true), parameters)).toMatchObject({
      reached: ['left', 'right'],
      program: [{ clip: 'right', weight: 1, timeScale: 1 }],
    });
  });

  // animation_blend_tree.cpp:1373
  it('holds no input of a Transition with `sync` on that stands on none', () => {
    expect(evaluateTree(transition(true), {}).reached).toEqual([]);
  });

  it('holds only the current state of a state machine', () => {
    const machine: AnimNode = {
      kind: 'statemachine',
      name: '',
      startState: 'stand',
      states: [
        { name: 'stand', node: leaf('left') },
        { name: 'go', node: leaf('right') },
      ],
    };
    expect(evaluateTree(machine, {}).reached).toEqual(['left']);
  });

  it('holds each clip once', () => {
    expect(evaluateTree({ ...blend2, in1: leaf('left') }, {}).reached).toEqual(['left']);
  });

  function transition(isSynced: boolean): AnimNode {
    return {
      kind: 'transition',
      name: 'state',
      isSynced,
      repairsIndex: false,
      inputs: [
        { name: 'stand', node: leaf('left') },
        { name: 'go', node: leaf('right') },
      ],
    };
  }
});

describe('evaluateTree — a node Godot refuses to play', () => {
  const invalidAtZero: AnimNode = {
    kind: 'blend2',
    name: 'mix',
    filtered: false,
    in0: leaf('left'),
    in1: { kind: 'invalid', reason: 'reaches input 1' },
  };

  // animation_tree.cpp:180, :685
  it('plays nothing where the tree reaches one, even at no weight', () => {
    expect(evaluateTree(invalidAtZero, {}).program).toEqual([]);
  });

  it('plays on where the tree does not reach it', () => {
    const machine: AnimNode = {
      kind: 'statemachine',
      name: '',
      startState: 'stand',
      states: [
        { name: 'stand', node: leaf('left') },
        { name: 'go', node: invalidAtZero },
      ],
    };
    expect(evaluateTree(machine, {}).program).toEqual([{ clip: 'left', weight: 1, timeScale: 1 }]);
  });
});

describe('evaluateTree — the reason it stops', () => {
  const invalid: AnimNode = { kind: 'invalid', reason: 'reaches input 1' };
  const onNoInput: AnimNode = {
    kind: 'transition',
    name: 'state',
    isSynced: false,
    repairsIndex: false,
    inputs: [{ name: 'stand', node: leaf('left') }],
  };

  it('names the node Godot refuses to play', () => {
    expect(evaluateTree(invalid, {}).stopReason).toBe('reaches input 1');
  });

  it('names a Transition that stands on no input', () => {
    expect(evaluateTree(onNoInput, {}).stopReason).toBe('leaves the Transition "state" on no input');
  });

  it('prefers the node that stops the whole tree', () => {
    const add2: AnimNode = { kind: 'add2', name: 'lean', base: onNoInput, add: invalid };
    expect(evaluateTree(add2, {}).stopReason).toBe('reaches input 1');
  });

  it('is null where the tree reaches neither', () => {
    expect(evaluateTree(leaf('left'), {}).stopReason).toBeNull();
  });
});

describe('evaluateTree — duplicate clip merging', () => {
  it('sums the weights of the same clip reached through two paths', () => {
    const node: AnimNode = {
      kind: 'blend2',
      name: 'mix',
      filtered: false,
      in0: leaf('idle'),
      in1: leaf('idle'),
    };
    expect(evaluateTree(node, { 'mix/blend_amount': '0.5' }).program).toEqual([
      { clip: 'idle', weight: 1, timeScale: 1 },
    ]);
  });
});

describe('evaluateTree — platformer blend tree (real fixture)', () => {
  // SubResource 23 from scenes/demos/3d/platformer/player/player.tscn, verbatim.
  const resources: TscnInternalResource[] = [
    subResource('AnimationNodeAnimation', '13', { animation: '&"run"' }),
    subResource('AnimationNodeAnimation', '14', { animation: '&"jump"' }),
    subResource('AnimationNodeAnimation', '15', { animation: '&"falling"' }),
    subResource('AnimationNodeAnimation', '16', { animation: '&"shooting_standing"' }),
    subResource('AnimationNodeAnimation', 'AnimationNodeAnimation_jij26', { animation: '&"walk"' }),
    subResource('AnimationNodeAnimation', '17', { animation: '&"idle"' }),
    subResource('AnimationNodeBlend2', '18', {}),
    subResource('AnimationNodeBlend2', '19', { filter_enabled: 'true' }),
    subResource('AnimationNodeBlend2', '22', {}),
    subResource('AnimationNodeTimeScale', '20', {}),
    subResource('AnimationNodeBlend2', 'AnimationNodeBlend2_lxtyk', {}),
    subResource('AnimationNodeBlend2', 'AnimationNodeBlend2_bivc5', {}),
    subResource('AnimationNodeBlendTree', '23', {
      'nodes/Animation/node': 'SubResource("17")',
      'nodes/Animation 2/node': 'SubResource("13")',
      'nodes/Animation 3/node': 'SubResource("14")',
      'nodes/Animation 4/node': 'SubResource("15")',
      'nodes/Animation 5/node': 'SubResource("16")',
      'nodes/Animation 6/node': 'SubResource("AnimationNodeAnimation_jij26")',
      'nodes/air_dir/node': 'SubResource("18")',
      'nodes/gun/node': 'SubResource("19")',
      'nodes/run/node': 'SubResource("22")',
      'nodes/scale/node': 'SubResource("20")',
      'nodes/speed/node': 'SubResource("AnimationNodeBlend2_lxtyk")',
      'nodes/state/node': 'SubResource("AnimationNodeBlend2_bivc5")',
      node_connections:
        '[&"output", 0, &"gun", &"air_dir", 0, &"Animation 3", &"air_dir", 1, &"Animation 4", &"gun", 0, &"state", &"gun", 1, &"Animation 5", &"run", 0, &"Animation", &"run", 1, &"speed", &"scale", 0, &"run", &"speed", 0, &"Animation 6", &"speed", 1, &"Animation 2", &"state", 0, &"scale", &"state", 1, &"air_dir"]',
    }),
  ];

  const authoredParams = {
    'air_dir/blend_amount': '0.0',
    'gun/blend_amount': '0.0',
    'run/blend_amount': '0.0',
    'scale/scale': '1.5',
    'speed/blend_amount': '0.0',
    'state/blend_amount': '0.0',
  };

  it('resolves and evaluates to idle at 1.5x with the authored parameter state', () => {
    const root = resolveTreeRoot('SubResource("23")', resources);
    expect(evaluateTree(root, authoredParams).program).toEqual([{ clip: 'idle', weight: 1, timeScale: 1.5 }]);
  });

  it('switches to the run clip when the run/speed branch is driven up (runtime parity)', () => {
    const root = resolveTreeRoot('SubResource("23")', resources);
    const program = evaluateTree(root, {
      ...authoredParams,
      'run/blend_amount': '1.0',
      'speed/blend_amount': '1.0',
    }).program;
    // run(1.0) → speed(1.0) → Animation 2 (run clip); gun/state still 0 so this branch reaches output.
    expect(program).toEqual([{ clip: 'run', weight: 1, timeScale: 1.5 }]);
  });
});

describe('a blend parameter the tokenizer cannot read', () => {
  it('falls back rather than reading a prefix of it', () => {
    // Godot refuses to load `0.5abc`, so it gives the default, not a half-and-half blend.
    const tree: AnimNode = {
      kind: 'blend2',
      name: 'mix',
      filtered: false,
      in0: leaf('idle'),
      in1: leaf('walk'),
    };

    expect(evaluateTree(tree, { 'mix/blend_amount': '0.5abc' }).program).toEqual([
      { clip: 'idle', weight: 1, timeScale: 1 },
    ]);
  });
});
