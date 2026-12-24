import { dominantClip } from './dominantClip';
import type { AnimNode, InvalidNode, NamedNode, TransitionInput, TransitionNode } from './treeResources';
import { unquoteLiteral } from '../../../parser/utils';
import { slotInt } from '../../../godot/variant/intSlots.js';
import { scalarSlotValue } from '../../../godot/variant/variantBool.js';

interface ClipWeight {
  clip: string;
  weight: number;
  timeScale: number;
}

type BlendProgram = ClipWeight[];

interface TreeEvaluation {
  /** The clips the tree plays, weighed per clip where Godot weighs per bone. Empty where Godot refuses it. */
  program: BlendProgram;
  /** Each clip the tree reaches at any weight, once. Godot plays nothing where its player lacks one. */
  reached: string[];
  /** What keeps the tree from a clip, whatever its driver holds. Null where no node of it does. */
  stopReason: string | null;
}

const WEIGHT_EPSILON = 1e-4;

/** A Transition that stands on no input. The rest of the tree plays on. */
interface IdleTransition {
  kind: 'idle';
  /** As the `reason` of an {@link InvalidNode}. */
  reason: string;
  weight: number;
}

/** A node that the previewer cannot read, such as a blend space. */
interface UnreadNode {
  kind: 'unread';
  weight: number;
}

/** What a path of the tree ends in: a clip at any weight, or a node that stops the tree or is not read. */
type ReachedEnd = ClipWeight | InvalidNode | IdleTransition | UnreadNode;

/** Where the walk stands. `treePath` leads to what holds the node: empty at the root, else it ends in `/`. */
interface Place extends Omit<ClipWeight, 'clip'> {
  treePath: string;
}

const AT_ROOT: Place = Object.freeze({ treePath: '', weight: 1, timeScale: 1 });

/** What the tree does at the saved `parameters/*`. */
export function evaluateTree(root: AnimNode | null, parameters: Record<string, string>): TreeEvaluation {
  const ends = reach(root, parameters, AT_ROOT);
  const clips = ends.filter(isClip);
  const invalid = ends.find(isInvalid);
  const program = invalid ? [] : mergeByClip(clips);
  return {
    program,
    reached: [...new Set(clips.map(({ clip }) => clip))],
    stopReason: invalid?.reason ?? (program.length > 0 ? null : unplayedReason(ends)),
  };
}

function isClip(end: ReachedEnd): end is ClipWeight {
  return 'clip' in end;
}

function isInvalid(end: ReachedEnd): end is InvalidNode {
  return !isClip(end) && end.kind === 'invalid';
}

function isPlayedIdle(end: ReachedEnd): end is IdleTransition {
  return !isClip(end) && end.kind === 'idle' && end.weight > WEIGHT_EPSILON;
}

function isPlayedUnread(end: ReachedEnd): boolean {
  return !isClip(end) && end.kind === 'unread' && end.weight > WEIGHT_EPSILON;
}

function unplayedReason(ends: readonly ReachedEnd[]): string | null {
  if (ends.some(isPlayedUnread)) return 'has its weight on a node that the previewer cannot read';
  const idle = ends.find(isPlayedIdle);
  if (idle) return idle.reason;
  return ends.some(isClip) ? 'gives no clip a weight above 0' : null;
}

function reach(node: AnimNode | null, params: Record<string, string>, place: Place): ReachedEnd[] {
  if (!node) return [{ kind: 'unread', weight: place.weight }];

  switch (node.kind) {
    case 'invalid':
      return [node];

    case 'animation':
      return [{ clip: node.clip, weight: place.weight, timeScale: place.timeScale }];

    case 'blend2': {
      const amount = numberParam(params, `${pathOf(node, place)}blend_amount`, 0);
      return [
        ...reach(node.in0, params, weighed(place, 1 - amount)),
        ...reach(node.in1, params, weighed(place, amount)),
      ];
    }

    case 'add2': {
      const amount = numberParam(params, `${pathOf(node, place)}add_amount`, 0);
      return [...reach(node.base, params, place), ...reach(node.add, params, weighed(place, amount))];
    }

    case 'sub2': {
      const amount = numberParam(params, `${pathOf(node, place)}sub_amount`, 0);
      return [...reach(node.base, params, place), ...reach(node.subtracted, params, weighed(place, -amount))];
    }

    case 'add3': {
      const amount = numberParam(params, `${pathOf(node, place)}add_amount`, 0);
      return [
        ...reach(node.minus, params, weighed(place, Math.max(0, -amount))),
        ...reach(node.base, params, place),
        ...reach(node.plus, params, weighed(place, Math.max(0, amount))),
      ];
    }

    case 'blend3': {
      const amount = numberParam(params, `${pathOf(node, place)}blend_amount`, 0);
      return [
        ...reach(node.minus, params, weighed(place, Math.max(0, -amount))),
        ...reach(node.base, params, weighed(place, 1 - Math.abs(amount))),
        ...reach(node.plus, params, weighed(place, Math.max(0, amount))),
      ];
    }

    case 'transition': {
      const current = currentInput(node, params, pathOf(node, place));
      // animation_blend_tree.cpp:1373
      if (!current) {
        const reason = `leaves the Transition "${node.name}" on no input`;
        return [{ kind: 'idle', reason, weight: place.weight }];
      }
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

/** The sign stays, since Godot adds an input that two nodes subtract. */
function weighed(place: Place, factor: number): Place {
  return { ...place, weight: place.weight * factor };
}

// animation_tree.cpp:302-309
/** The prefix of each parameter of `node`. */
function pathOf({ name }: NamedNode, { treePath }: Place): string {
  return name === '' ? treePath : `${treePath}${name}/`;
}

// animation_blend_tree.cpp:1304-1350
function currentInput(
  { inputs, repairsIndex }: TransitionNode,
  params: Record<string, string>,
  path: string
): TransitionInput | undefined {
  const request = stringParam(params, `${path}transition_request`);
  const requested = request ? inputs.find((input) => input.name === request) : undefined;
  // animation_blend_tree.cpp:1181
  const saved = inputs[slotInt(params[`${path}current_index`]) ?? -1];
  return requested ?? saved ?? (repairsIndex ? inputs[0] : undefined);
}

/** The mixer plays a clip once, so the timeScale of its heaviest share stands for all of them. */
function mergeByClip(reached: readonly ClipWeight[]): BlendProgram {
  const sharesByClip = new Map<string, ClipWeight[]>();
  for (const share of playedShares(reached)) {
    const shares = sharesByClip.get(share.clip) ?? [];
    sharesByClip.set(share.clip, [...shares, share]);
  }
  return [...sharesByClip].map(([clip, shares]) => ({
    clip,
    weight: shares.reduce((sum, { weight }) => sum + weight, 0),
    timeScale: dominantClip(shares)!.timeScale,
  }));
}

/** The weight of each clip at each timeScale. THREE mixes no weight below 0, so such a share is left out. */
function playedShares(reached: readonly ClipWeight[]): ClipWeight[] {
  const shares = new Map<string, ClipWeight>();
  for (const path of reached) {
    // The order of the factors moves the last digits of a product of scales.
    const place = `${path.timeScale.toPrecision(12)} ${path.clip}`;
    const weight = (shares.get(place)?.weight ?? 0) + path.weight;
    shares.set(place, { ...path, weight });
  }
  return [...shares.values()].filter(({ weight }) => weight > WEIGHT_EPSILON);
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
