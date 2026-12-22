/**
 * `evaluateTree` walks a resolved `AnimNode` graph at the authored `parameters/*` state into
 * per-clip weights and time scales, at a clip-weight approximation of Godot's blend math: Blend2
 * `in0·(1−amount) + in1·amount`, Add2 `base + add·amount`, and TimeScale multiplies the playback
 * rate of its input.
 */

import { describe, it, expect } from 'vitest';
import { evaluateTree, reachedClips } from './evaluateTree';
import { resolveTreeRoot, type AnimNode } from './treeResources';
import type { TscnInternalResource } from '../../../parser/types';
import { subResource } from '../../../testing/subResource';

const leaf = (clip: string): AnimNode => ({ kind: 'animation', clip });

describe('evaluateTree — leaf', () => {
  it('plays a single clip at full weight and unit time scale', () => {
    expect(evaluateTree(leaf('idle'), {})).toEqual([{ clip: 'idle', weight: 1, timeScale: 1 }]);
  });

  it('returns an empty program for a null tree', () => {
    expect(evaluateTree(null, {})).toEqual([]);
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
    expect(evaluateTree(tree(), {})).toEqual([{ clip: 'idle', weight: 1, timeScale: 1 }]);
  });

  it('splits weight by blend_amount', () => {
    expect(evaluateTree(tree(), { 'mix/blend_amount': '0.25' })).toEqual([
      { clip: 'idle', weight: 0.75, timeScale: 1 },
      { clip: 'walk', weight: 0.25, timeScale: 1 },
    ]);
  });

  it('clamps blend_amount above 1 to full input 1', () => {
    expect(evaluateTree(tree(), { 'mix/blend_amount': '2' })).toEqual([
      { clip: 'walk', weight: 1, timeScale: 1 },
    ]);
  });
});

describe('evaluateTree — Add2', () => {
  it('keeps the base at full weight and scales the additive input', () => {
    const node: AnimNode = { kind: 'add2', name: 'gun', base: leaf('idle'), add: leaf('shoot') };
    expect(evaluateTree(node, { 'gun/add_amount': '0.5' })).toEqual([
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
    expect(evaluateTree(tree, {})).toEqual([{ clip: 'idle', weight: 1, timeScale: 1 }]);
  });

  it('adds its third input for an amount above 0', () => {
    expect(evaluateTree(tree, { 'lean/add_amount': '0.25' })).toEqual([
      { clip: 'idle', weight: 1, timeScale: 1 },
      { clip: 'right', weight: 0.25, timeScale: 1 },
    ]);
  });

  it('adds its first input for an amount below 0', () => {
    expect(evaluateTree(tree, { 'lean/add_amount': '-0.25' })).toEqual([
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
    expect(evaluateTree(tree, {})).toEqual([{ clip: 'idle', weight: 1, timeScale: 1 }]);
  });

  it('blends from its second input to its third above 0', () => {
    expect(evaluateTree(tree, { 'turn/blend_amount': '0.25' })).toEqual([
      { clip: 'idle', weight: 0.75, timeScale: 1 },
      { clip: 'right', weight: 0.25, timeScale: 1 },
    ]);
  });

  it('blends from its second input to its first below 0', () => {
    expect(evaluateTree(tree, { 'turn/blend_amount': '-0.25' })).toEqual([
      { clip: 'left', weight: 0.25, timeScale: 1 },
      { clip: 'idle', weight: 0.75, timeScale: 1 },
    ]);
  });
});

describe('evaluateTree — Transition', () => {
  const tree: AnimNode = {
    kind: 'transition',
    name: 'state',
    isSynced: false,
    inputs: [
      { name: 'stand', node: leaf('idle') },
      { name: 'go', node: leaf('walk') },
      { name: 'fly', node: leaf('fly') },
    ],
  };

  function playedClips(parameters: Record<string, string>): string[] {
    return evaluateTree(tree, parameters).map(({ clip }) => clip);
  }

  // animation_blend_tree.cpp:1304-1350
  it.each([
    ['no saved index', {}, 'idle'],
    ['a saved index', { 'state/current_index': '1' }, 'walk'],
    ['an index the inputs do not reach', { 'state/current_index': '7' }, 'idle'],
    ['a negative index', { 'state/current_index': '-1' }, 'idle'],
    [
      'a saved name against a saved index',
      { 'state/current_state': '"go"', 'state/current_index': '2' },
      'fly',
    ],
    ['a request that names an input', { 'state/transition_request': '"go"' }, 'walk'],
    [
      'a request that names no input',
      { 'state/transition_request': '"swim"', 'state/current_index': '2' },
      'fly',
    ],
    ['an empty request', { 'state/transition_request': '""', 'state/current_index': '1' }, 'walk'],
  ])('plays one input for %s', (_case, parameters, clip) => {
    expect(playedClips(parameters)).toEqual([clip]);
  });

  it('plays nothing with no inputs', () => {
    expect(evaluateTree({ ...tree, inputs: [] }, {})).toEqual([]);
  });
});

describe('evaluateTree — TimeScale', () => {
  it('multiplies the time scale of its input', () => {
    const node: AnimNode = { kind: 'timescale', name: 'scale', input: leaf('run') };
    expect(evaluateTree(node, { 'scale/scale': '1.5' })).toEqual([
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
    expect(evaluateTree(sm, {})).toEqual([{ clip: 'idle', weight: 1, timeScale: 1 }]);
  });

  it('honors an authored current_state parameter (top-level, bare key)', () => {
    expect(evaluateTree(sm, { current_state: '&"walk"' })).toEqual([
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
    // Godot writes `parameters/sm/current_state`; the bare key must not match.
    expect(evaluateTree(nested, { 'sm/current_state': '&"walk"' })).toEqual([
      { clip: 'walk', weight: 1, timeScale: 1 },
    ]);
    expect(evaluateTree(nested, { current_state: '&"walk"' })).toEqual([
      { clip: 'idle', weight: 1, timeScale: 1 }, // falls back to startState
    ]);
  });
});

describe('reachedClips', () => {
  const blend2: AnimNode = {
    kind: 'blend2',
    name: 'mix',
    filtered: true,
    in0: leaf('left'),
    in1: leaf('right'),
  };

  // animation_tree.cpp:189: `blend_input` processes its node whatever the weight or the filter.
  it.each(['0', '0.25', '1'])('holds both inputs of a Blend2 at blend_amount %s', (blendAmount) => {
    expect(reachedClips(blend2, { 'mix/blend_amount': blendAmount })).toEqual(['left', 'right']);
  });

  it('holds the added input of an Add2 at add_amount 0', () => {
    const add2: AnimNode = { kind: 'add2', name: 'lean', base: leaf('left'), add: leaf('right') };
    expect(reachedClips(add2, {})).toEqual(['left', 'right']);
  });

  it('holds the subtracted input of a Sub2, which the program does not play', () => {
    const sub2: AnimNode = { kind: 'sub2', name: 'less', base: leaf('left'), subtracted: leaf('right') };
    expect(reachedClips(sub2, {})).toEqual(['left', 'right']);
    expect(evaluateTree(sub2, {})).toEqual([{ clip: 'left', weight: 1, timeScale: 1 }]);
  });

  it.each(['add3', 'blend3'] as const)('holds all three inputs of an %s at an amount of 0', (kind) => {
    const threeWay: AnimNode = {
      kind,
      name: 'turn',
      minus: leaf('left'),
      base: leaf('idle'),
      plus: leaf('right'),
    };
    expect(reachedClips(threeWay, {})).toEqual(['left', 'idle', 'right']);
  });

  it('holds only the current input of a Transition', () => {
    expect(reachedClips(transition(false), { 'state/current_index': '1' })).toEqual(['right']);
  });

  // animation_blend_tree.cpp:1377-1384
  it('holds every input of a Transition with `sync` on, and plays only the current one', () => {
    const parameters = { 'state/current_index': '1' };
    expect(reachedClips(transition(true), parameters)).toEqual(['left', 'right']);
    expect(evaluateTree(transition(true), parameters)).toEqual([{ clip: 'right', weight: 1, timeScale: 1 }]);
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
    expect(reachedClips(machine, {})).toEqual(['left']);
  });

  it('holds each clip once', () => {
    expect(reachedClips({ ...blend2, in1: leaf('left') }, {})).toEqual(['left']);
  });

  function transition(isSynced: boolean): AnimNode {
    return {
      kind: 'transition',
      name: 'state',
      isSynced,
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
    in1: { kind: 'invalid' },
  };

  // animation_tree.cpp:180 clears the state of the whole tree, and :685 then skips the blend.
  it('plays nothing where the tree reaches one, even at no weight', () => {
    expect(evaluateTree(invalidAtZero, {})).toEqual([]);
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
    expect(evaluateTree(machine, {})).toEqual([{ clip: 'left', weight: 1, timeScale: 1 }]);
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
    expect(evaluateTree(node, { 'mix/blend_amount': '0.5' })).toEqual([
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
    expect(evaluateTree(root, authoredParams)).toEqual([{ clip: 'idle', weight: 1, timeScale: 1.5 }]);
  });

  it('switches to the run clip when the run/speed branch is driven up (runtime parity)', () => {
    const root = resolveTreeRoot('SubResource("23")', resources);
    const program = evaluateTree(root, {
      ...authoredParams,
      'run/blend_amount': '1.0',
      'speed/blend_amount': '1.0',
    });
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

    expect(evaluateTree(tree, { 'mix/blend_amount': '0.5abc' })).toEqual([
      { clip: 'idle', weight: 1, timeScale: 1 },
    ]);
  });
});
