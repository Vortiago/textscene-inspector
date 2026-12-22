import type { AnimNode, TransitionInput, TransitionNode } from './treeResources';
import { unquoteLiteral } from '../../../parser/utils';
import { clamp } from '../../../godot/math/math.js';
import { slotInt } from '../../../godot/variant/intSlots.js';
import { scalarSlotValue } from '../../../godot/variant/variantBool.js';

interface ClipWeight {
  clip: string;
  weight: number;
  timeScale: number;
}

type BlendProgram = ClipWeight[];

const WEIGHT_EPSILON = 1e-4;

/** One clip a path of the tree reaches, at any weight. Its name is null at an `invalid` node. */
type ReachedClip = { clip: string | null } & Omit<ClipWeight, 'clip'>;

/** The clips the tree plays at the saved `parameters/*`, weighed per clip where Godot weighs per bone. */
export function evaluateTree(root: AnimNode | null, parameters: Record<string, string>): BlendProgram {
  const reached = reach(root, parameters, 1, 1);
  return reached.every(isNamed) ? mergeByClip(reached) : [];
}

/** The name of each clip the tree reaches, once. Godot plays nothing where its player lacks one. */
export function reachedClips(root: AnimNode | null, parameters: Record<string, string>): string[] {
  return [
    ...new Set(
      reach(root, parameters, 1, 1)
        .filter(isNamed)
        .map(({ clip }) => clip)
    ),
  ];
}

function isNamed(reached: ReachedClip): reached is ClipWeight {
  return reached.clip !== null;
}

/** Reads a parameter by the node's local name, where Godot keys a nested BlendTree's by its whole path. */
function reach(
  node: AnimNode | null,
  params: Record<string, string>,
  weight: number,
  timeScale: number
): ReachedClip[] {
  if (!node) return [];

  switch (node.kind) {
    case 'invalid':
      return [{ clip: null, weight, timeScale }];

    case 'animation':
      return [{ clip: node.clip, weight, timeScale }];

    case 'blend2': {
      const amount = clamp(numberParam(params, `${node.name}/blend_amount`, 0), 0, 1);
      return [
        ...reach(node.in0, params, weight * (1 - amount), timeScale),
        ...reach(node.in1, params, weight * amount, timeScale),
      ];
    }

    case 'add2': {
      // Additive blend: Godot's add_amount is not a [0,1] lerp, so it is not capped
      // at 1. It floors at 0, since a negative additive weight means nothing here.
      const amount = Math.max(0, numberParam(params, `${node.name}/add_amount`, 0));
      return [
        ...reach(node.base, params, weight, timeScale),
        ...reach(node.add, params, weight * amount, timeScale),
      ];
    }

    case 'sub2':
      return [
        ...reach(node.base, params, weight, timeScale),
        // THREE mixes no negative weight, so the subtraction is reached and not drawn.
        ...reach(node.subtracted, params, 0, timeScale),
      ];

    case 'add3': {
      const amount = numberParam(params, `${node.name}/add_amount`, 0);
      return [
        ...reach(node.minus, params, weight * Math.max(0, -amount), timeScale),
        ...reach(node.base, params, weight, timeScale),
        ...reach(node.plus, params, weight * Math.max(0, amount), timeScale),
      ];
    }

    case 'blend3': {
      const amount = clamp(numberParam(params, `${node.name}/blend_amount`, 0), -1, 1);
      return [
        ...reach(node.minus, params, weight * Math.max(0, -amount), timeScale),
        ...reach(node.base, params, weight * (1 - Math.abs(amount)), timeScale),
        ...reach(node.plus, params, weight * Math.max(0, amount), timeScale),
      ];
    }

    case 'transition': {
      const current = currentInput(node, params);
      const reachedInputs = node.isSynced ? node.inputs : node.inputs.filter((input) => input === current);
      return reachedInputs.flatMap((input) =>
        reach(input.node, params, input === current ? weight : 0, timeScale)
      );
    }

    case 'timescale': {
      const scale = numberParam(params, `${node.name}/scale`, 1);
      return reach(node.input, params, weight, timeScale * scale);
    }

    case 'statemachine': {
      // Godot scopes the saved state under the node name (`<name>/current_state`);
      // a top-level tree_root state machine has no name (bare `current_state`).
      const key = node.name ? `${node.name}/current_state` : 'current_state';
      const current = stringParam(params, key) ?? node.startState;
      const state = node.states.find((s) => s.name === current) ?? node.states[0];
      return state ? reach(state.node, params, weight, timeScale) : [];
    }

    case 'passthrough':
      return reach(node.input, params, weight, timeScale);
  }
}

/** animation_blend_tree.cpp:1304-1350 */
function currentInput(
  { name, inputs }: TransitionNode,
  params: Record<string, string>
): TransitionInput | undefined {
  const request = stringParam(params, `${name}/transition_request`);
  const requested = request ? inputs.find((input) => input.name === request) : undefined;
  return requested ?? inputs[slotInt(params[`${name}/current_index`]) ?? 0] ?? inputs[0];
}

/** Sums the weights of each clip that has any. The timeScale of its heaviest path wins. */
function mergeByClip(reached: readonly ClipWeight[]): BlendProgram {
  const byClip = new Map<string, ClipWeight>();
  for (const c of reached) {
    if (c.weight <= WEIGHT_EPSILON) continue;
    const existing = byClip.get(c.clip);
    if (!existing) {
      byClip.set(c.clip, { ...c });
    } else {
      if (c.weight > existing.weight) existing.timeScale = c.timeScale;
      existing.weight += c.weight;
    }
  }
  return [...byClip.values()];
}

function numberParam(params: Record<string, string>, key: string, fallback: number): number {
  const raw = params[key];
  if (raw === undefined) return fallback;
  // Non-finite as well as unreadable: `inf`/`nan` are legal float spellings, and
  // a NaN blend weight fails every `> EPSILON` test downstream, so the tree
  // renders nothing where the default would have rendered the base clip.
  const parsed = scalarSlotValue(raw);
  return parsed === null || !Number.isFinite(parsed) ? fallback : parsed;
}

function stringParam(params: Record<string, string>, key: string): string | null {
  const raw = params[key];
  return raw === undefined ? null : unquoteLiteral(raw.trim());
}
