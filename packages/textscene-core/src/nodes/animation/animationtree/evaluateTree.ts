import type { AnimNode, InvalidNode, NamedNode, TransitionInput, TransitionNode } from './treeResources';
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

/** A Transition that stands on no input. The rest of the tree plays on. */
interface IdleTransition {
  kind: 'idle';
  /** As the `reason` of an {@link InvalidNode}. */
  reason: string;
}

/** What a path of the tree ends in: a clip at any weight, a node that stops the tree, or no node. */
type ReachedEnd = ClipWeight | InvalidNode | IdleTransition;

/** Where the walk stands. `treePath` leads to what holds the node: empty at the root, else it ends in `/`. */
interface Place extends Omit<ClipWeight, 'clip'> {
  treePath: string;
}

const AT_ROOT: Place = Object.freeze({ treePath: '', weight: 1, timeScale: 1 });

/** The clips the tree plays at the saved `parameters/*`, weighed per clip where Godot weighs per bone. */
export function evaluateTree(root: AnimNode | null, parameters: Record<string, string>): BlendProgram {
  const reached = reach(root, parameters, AT_ROOT);
  return reached.some(isInvalid) ? [] : mergeByClip(reached.filter(isClip));
}

/** The name of each clip the tree reaches, once. Godot plays nothing where its player lacks one. */
export function reachedClips(root: AnimNode | null, parameters: Record<string, string>): string[] {
  return [
    ...new Set(
      reach(root, parameters, AT_ROOT)
        .filter(isClip)
        .map(({ clip }) => clip)
    ),
  ];
}

/** What keeps the tree from a clip, whatever its driver holds. Null where no node of it does. */
export function treeStopReason(root: AnimNode | null, parameters: Record<string, string>): string | null {
  const stops = reach(root, parameters, AT_ROOT).filter(
    (end): end is Exclude<ReachedEnd, ClipWeight> => !isClip(end)
  );
  const stop = stops.find(isInvalid) ?? stops[0];
  return stop ? stop.reason : null;
}

function isClip(end: ReachedEnd): end is ClipWeight {
  return 'clip' in end;
}

function isInvalid(end: ReachedEnd): end is InvalidNode {
  return !isClip(end) && end.kind === 'invalid';
}

function reach(node: AnimNode | null, params: Record<string, string>, place: Place): ReachedEnd[] {
  if (!node) return [];

  switch (node.kind) {
    case 'invalid':
      return [node];

    case 'animation':
      return [{ clip: node.clip, weight: place.weight, timeScale: place.timeScale }];

    case 'blend2': {
      const amount = clamp(numberParam(params, `${pathOf(node, place)}blend_amount`, 0), 0, 1);
      return [
        ...reach(node.in0, params, weighed(place, 1 - amount)),
        ...reach(node.in1, params, weighed(place, amount)),
      ];
    }

    case 'add2': {
      // Additive blend: Godot's add_amount is not a [0,1] lerp, so it is not capped
      // at 1. It floors at 0, since a negative additive weight means nothing here.
      const amount = Math.max(0, numberParam(params, `${pathOf(node, place)}add_amount`, 0));
      return [...reach(node.base, params, place), ...reach(node.add, params, weighed(place, amount))];
    }

    case 'sub2':
      return [
        ...reach(node.base, params, place),
        // THREE mixes no negative weight, so the subtraction is reached and not drawn.
        ...reach(node.subtracted, params, weighed(place, 0)),
      ];

    case 'add3': {
      const amount = numberParam(params, `${pathOf(node, place)}add_amount`, 0);
      return [
        ...reach(node.minus, params, weighed(place, Math.max(0, -amount))),
        ...reach(node.base, params, place),
        ...reach(node.plus, params, weighed(place, Math.max(0, amount))),
      ];
    }

    case 'blend3': {
      const amount = clamp(numberParam(params, `${pathOf(node, place)}blend_amount`, 0), -1, 1);
      return [
        ...reach(node.minus, params, weighed(place, Math.max(0, -amount))),
        ...reach(node.base, params, weighed(place, 1 - Math.abs(amount))),
        ...reach(node.plus, params, weighed(place, Math.max(0, amount))),
      ];
    }

    case 'transition': {
      const current = currentInput(node, params, pathOf(node, place));
      // animation_blend_tree.cpp:1373 returns before `sync` processes the other inputs.
      if (!current) return [{ kind: 'idle', reason: `leaves the Transition "${node.name}" on no input` }];
      const reachedInputs = node.isSynced ? node.inputs : node.inputs.filter((input) => input === current);
      return reachedInputs.flatMap((input) =>
        reach(input.node, params, input === current ? place : weighed(place, 0))
      );
    }

    case 'timescale': {
      const scale = numberParam(params, `${pathOf(node, place)}scale`, 1);
      return reach(node.input, params, { ...place, timeScale: place.timeScale * scale });
    }

    case 'statemachine': {
      // Godot saves no `current_state` of a machine. Its key here has the local name, not the whole path.
      const key = node.name ? `${node.name}/current_state` : 'current_state';
      const current = stringParam(params, key) ?? node.startState;
      const state = node.states.find((s) => s.name === current) ?? node.states[0];
      if (!state) return [];
      return reach(state.node, params, { ...place, treePath: `${pathOf(node, place)}${state.name}/` });
    }

    case 'blendtree':
      return reach(node.output, params, { ...place, treePath: pathOf(node, place) });

    case 'passthrough':
      return reach(node.input, params, place);
  }
}

function weighed(place: Place, factor: number): Place {
  return { ...place, weight: place.weight * factor };
}

/** What Godot puts before the name of each parameter of `node` (animation_tree.cpp:302-309). */
function pathOf({ name }: NamedNode, { treePath }: Place): string {
  return name === '' ? treePath : `${treePath}${name}/`;
}

/** The input a request names, else the saved index (animation_blend_tree.cpp:1304-1350), or undefined. */
function currentInput(
  { inputs, repairsIndex }: TransitionNode,
  params: Record<string, string>,
  path: string
): TransitionInput | undefined {
  const request = stringParam(params, `${path}transition_request`);
  const requested = request ? inputs.find((input) => input.name === request) : undefined;
  // animation_blend_tree.cpp:1181: a Transition stands on -1 until something moves it.
  const saved = inputs[slotInt(params[`${path}current_index`]) ?? -1];
  return requested ?? saved ?? (repairsIndex ? inputs[0] : undefined);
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
