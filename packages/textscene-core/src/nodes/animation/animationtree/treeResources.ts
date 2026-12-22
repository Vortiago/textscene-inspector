/**
 * Render-side resolution of an AnimationTree's `tree_root` into a typed `AnimNode` graph for
 * `evaluateTree`. THREE-free and React-free: it reads only the SubResource `data` strings, the
 * `internalResources` that `resolveAnimations` also reads. A `tree_root` is a BlendTree (sub-nodes
 * wired by `node_connections`) or a StateMachine, whose leaves are `AnimationNodeAnimation` clips.
 */

import type { TscnInternalResource } from '../../../parser/types';
import { unquoteLiteral } from '../../../parser/utils';
import { findSubResource } from '../../../resources/SubResourceResolver';
import { ARRAY_LITERAL_RE, arrayLiteralBody } from '../../../godot/variant/variantParser.js';
import { boolSlotValue } from '../../../godot/variant/variantBool.js';
import { dropTrailingComma, splitTopLevel } from '../../../godot/string/string.js';
import { slotInt } from '../../../godot/variant/intSlots.js';
import { subResourceRefAnywhere } from '../../../godot/variant/resourceRef.js';

/** One node of a resolved AnimationTree. A null node is one this cannot resolve, such as one in a file. */
export type AnimNode =
  | InvalidNode
  | AnimationLeaf
  | Blend2Node
  | Add2Node
  | Sub2Node
  | ThreeWayNode
  | TransitionNode
  | TimeScaleNode
  | StateMachineNode
  | BlendTreeNode
  | PassthroughNode;

export interface NamedNode {
  /** Its name in the BlendTree that holds it. Empty for the root and for the node of a state. */
  name: string;
}

/** Stops the whole tree where it is reached: an unconnected input, or an animation node with no clip. */
export interface InvalidNode {
  kind: 'invalid';
  /** What the tree does that stops it, as a verb phrase without its subject. */
  reason: string;
}

// animation_tree.cpp:180
function unconnected(input: string): InvalidNode {
  return { kind: 'invalid', reason: `reaches ${input}, which nothing is connected to` };
}

// animation_blend_tree.cpp:125
const UNNAMED_CLIP: InvalidNode = Object.freeze({
  kind: 'invalid',
  reason: 'reaches an animation node that names no clip',
});

/** Plays a single named clip from the resolved AnimationPlayer. */
interface AnimationLeaf {
  kind: 'animation';
  /** Clip name (the `&"name"` StringName of `AnimationNodeAnimation.animation`). */
  clip: string;
}

/** Linear blend: `out = in0·(1−amount) + in1·amount` (Godot `AnimationNodeBlend2`). */
interface Blend2Node extends NamedNode {
  kind: 'blend2';
  in0: AnimNode | null;
  in1: AnimNode | null;
  /** `filter_enabled`: recorded, but the clip-weight approximation does not model it per bone. */
  filtered: boolean;
}

/** Additive blend: `out = base + add·amount` (Godot `AnimationNodeAdd2`). */
interface Add2Node extends NamedNode {
  kind: 'add2';
  base: AnimNode | null;
  add: AnimNode | null;
}

/** Takes `subtracted` away from `base` (`AnimationNodeSub2`). */
interface Sub2Node extends NamedNode {
  kind: 'sub2';
  base: AnimNode | null;
  subtracted: AnimNode | null;
}

/** The sign of the amount picks which input joins `base` (`AnimationNodeAdd3`, `AnimationNodeBlend3`). */
interface ThreeWayNode extends NamedNode {
  kind: 'add3' | 'blend3';
  minus: AnimNode | null;
  base: AnimNode | null;
  plus: AnimNode | null;
}

/** Plays one of its inputs (`AnimationNodeTransition`). */
export interface TransitionNode extends NamedNode {
  kind: 'transition';
  /** Whether it also processes the inputs it does not play (`sync`). */
  isSynced: boolean;
  /** In port order. */
  inputs: TransitionInput[];
}

export interface TransitionInput {
  name: string;
  node: AnimNode | null;
}

/** Scales the playback rate of its input (Godot `AnimationNodeTimeScale`). */
interface TimeScaleNode extends NamedNode {
  kind: 'timescale';
  input: AnimNode | null;
}

/** A state machine: the active state's node plays at full weight. */
interface StateMachineNode extends NamedNode {
  kind: 'statemachine';
  /** State name → resolved node, in authored order. */
  states: Array<{ name: string; node: AnimNode | null }>;
  /** State to enter when no `current_state` parameter is set (start node). */
  startState: string | null;
}

/** Plays the node on its output (`AnimationNodeBlendTree`). */
interface BlendTreeNode extends NamedNode {
  kind: 'blendtree';
  output: AnimNode;
}

/** A node this does not model, such as a OneShot, which plays its first input until it fires. */
interface PassthroughNode extends NamedNode {
  kind: 'passthrough';
  /** Original Godot type, for debugging / linting. */
  type: string;
  input: AnimNode | null;
}

export function resolveTreeRoot(
  treeRootRef: string | undefined,
  resources: readonly TscnInternalResource[]
): AnimNode | null {
  if (!treeRootRef) return null;
  const id = extractSubResourceId(treeRootRef);
  if (id === null) return null;
  return resolveNodeById(id, resources, new Set());
}

/** The node connected to an input port, `invalid` where nothing is. */
type InputPorts = (port: number) => AnimNode | null;

/** The ports of a node outside a BlendTree, which holds the connections. */
const NO_PORTS: InputPorts = () => null;

/** Extract the id from a `SubResource("id")` reference. */
function extractSubResourceId(ref: string): string | null {
  return subResourceRefAnywhere(ref);
}

/**
 * The one door from a sub-resource id to a node, so the cycle guard covers every recursion path.
 * Godot allows a cycle (animation_blend_tree.cpp:1489-1493 and :1615-1619 refuse neither), and a
 * re-entry in this render-phase `useMemo` would blank the preview. `visiting` is the per-branch
 * path, not a visited set, so one sub-resource wired into two ports resolves on both.
 */
function resolveNodeById(
  id: string,
  resources: readonly TscnInternalResource[],
  visiting: Set<string>,
  name = '',
  inputs: InputPorts = NO_PORTS
): AnimNode | null {
  if (visiting.has(id)) return null;
  const resource = findSubResource(resources, id);
  if (!resource) return null;
  return resolveInnerNode(resource, name, resources, new Set(visiting).add(id), inputs);
}

/**
 * Resolve a non-BlendTree AnimationNode whose inputs (if any) come from a
 * surrounding BlendTree's connections. `name` is the node's BlendTree-local
 * name (empty when the node is the `tree_root` itself, with no inputs). The
 * `inputs` map yields an input port's resolved node.
 */
function resolveInnerNode(
  resource: TscnInternalResource,
  name: string,
  resources: readonly TscnInternalResource[],
  visiting: Set<string>,
  inputs: InputPorts
): AnimNode | null {
  switch (resource.type) {
    case 'AnimationNodeAnimation': {
      const clip = unquoteLiteral((resource.data['animation'] ?? '').trim());
      return clip.length > 0 ? { kind: 'animation', clip } : UNNAMED_CLIP;
    }
    case 'AnimationNodeBlend2':
      return {
        kind: 'blend2',
        name,
        filtered: boolSlotValue(resource.data['filter_enabled']) === true,
        in0: inputs(0),
        in1: inputs(1),
      };
    case 'AnimationNodeAdd2':
      return { kind: 'add2', name, base: inputs(0), add: inputs(1) };
    case 'AnimationNodeSub2':
      return { kind: 'sub2', name, base: inputs(0), subtracted: inputs(1) };
    case 'AnimationNodeAdd3':
      return { kind: 'add3', name, minus: inputs(0), base: inputs(1), plus: inputs(2) };
    case 'AnimationNodeBlend3':
      return { kind: 'blend3', name, minus: inputs(0), base: inputs(1), plus: inputs(2) };
    case 'AnimationNodeTransition':
      return {
        kind: 'transition',
        name,
        isSynced: boolSlotValue(resource.data['sync']) === true,
        inputs: transitionInputs(resource.data, inputs),
      };
    case 'AnimationNodeTimeScale':
      return { kind: 'timescale', name, input: inputs(0) };
    case 'AnimationNodeBlendTree':
      return resolveBlendTree(resource, name, resources, visiting);
    case 'AnimationNodeStateMachine':
      return resolveStateMachine(resource, name, resources, visiting);
    case 'AnimationNodeOneShot':
    case 'AnimationNodeTimeSeek':
      return { kind: 'passthrough', type: resource.type, name, input: inputs(0) };
    default: {
      const input = inputs(0);
      // A blend space or a scripted node may have no ports, so an empty one stops nothing.
      return {
        kind: 'passthrough',
        type: resource.type,
        name,
        input: input?.kind === 'invalid' ? null : input,
      };
    }
  }
}

function transitionInputs(data: Readonly<Record<string, string>>, inputs: InputPorts): TransitionInput[] {
  const named: TransitionInput[] = [];
  // animation_blend_tree.cpp:1104: only the next free port takes a name.
  for (let port = 0; ; port++) {
    const name = data[`input_${port}/name`];
    if (name === undefined) return named;
    named.push({ name: unquoteLiteral(name.trim()), node: inputs(port) });
  }
}

/** Null where the node on the output is one this cannot resolve. */
function resolveBlendTree(
  blendTree: TscnInternalResource,
  name: string,
  resources: readonly TscnInternalResource[],
  visiting: Set<string>
): AnimNode | null {
  const nodeIds = parseBlendTreeNodes(blendTree.data);
  const connections = parseConnections(blendTree.data['node_connections'] ?? '');

  const resolveLocal = (localName: string, seen: Set<string>): AnimNode | null => {
    if (seen.has(localName)) return null; // cyclic connection guard
    const subId = nodeIds.get(localName) ?? null;
    if (subId === null) return null;
    const nextSeen = new Set(seen).add(localName);
    return resolveNodeById(subId, resources, visiting, localName, (port) =>
      resolvePort(`${localName}:${port}`, nextSeen, `input ${port} of "${localName}"`)
    );
  };

  const resolvePort = (port: string, seen: Set<string>, label: string): AnimNode | null => {
    const from = connections.get(port);
    // animation_blend_tree.cpp:1616 refuses a connection from a node the tree does not hold.
    return from === undefined || !nodeIds.has(from) ? unconnected(label) : resolveLocal(from, seen);
  };

  const output = resolvePort('output:0', new Set(), 'the output of a BlendTree');
  return output && { kind: 'blendtree', name, output };
}

/** Each node's sub-resource id by its name, or null for a node in a file. */
function parseBlendTreeNodes(data: Readonly<Record<string, string>>): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const [rawKey, rawValue] of Object.entries(data)) {
    // A key that holds `"` is quoted and escaped, as is the token that wires it.
    const key = unquoteLiteral(rawKey);
    const match = /^nodes\/(.+)\/node$/.exec(key);
    if (!match || match[1] === undefined) continue;
    out.set(match[1], extractSubResourceId(rawValue));
  }
  return out;
}

/**
 * Parse a BlendTree's `node_connections` flat array of
 * `[&"toNode", port, &"fromNode", …]` triples into a
 * `"toNode:port" → fromNode` map.
 */
function parseConnections(raw: string): Map<string, string> {
  // Split the array rather than scanning tokens: a `&"…"|-?\d+` scan reads the port `1e1` as two
  // tokens, shifting every later triple, and skips a plain `"Blend"`, which
  // `Variant::operator StringName()` converts and Godot therefore wires.
  const body = ARRAY_LITERAL_RE.exec(raw.trim());
  if (!body) return new Map();
  const tokens = dropTrailingComma(splitTopLevel(body[1]!));
  const out = new Map<string, string>();
  for (let i = 0; i + 2 < tokens.length; i += 3) {
    const to = unquoteLiteral(tokens[i]!);
    // `connect_node`'s port is an int slot (animation_blend_tree.cpp:1766), read like every int
    // slot, including a string, which `Variant::_to_int` routes through `String::to_int()`
    // (variant.h:372). An unreadable `"0"` would drop the triple and leave the tree with no root.
    const port = slotInt(unquoteLiteral(tokens[i + 1]!));
    const from = unquoteLiteral(tokens[i + 2]!);
    if (port === null) continue;
    out.set(`${to}:${port}`, from);
  }
  return out;
}

/**
 * Resolve an `AnimationNodeStateMachine`: read its `states/<name>/node`
 * sub-resources and pick a start state. With no runtime `travel`, the start
 * state is the target of a transition from the implicit `Start` node, falling
 * back to the first authored state.
 */
function resolveStateMachine(
  resource: TscnInternalResource,
  name: string,
  resources: readonly TscnInternalResource[],
  visiting: Set<string>
): AnimNode | null {
  const states: StateMachineNode['states'] = [];
  for (const [rawKey, rawValue] of Object.entries(resource.data)) {
    const match = /^states\/(.+)\/node$/.exec(unquoteLiteral(rawKey));
    if (!match || match[1] === undefined) continue;
    const subId = extractSubResourceId(rawValue);
    const node = subId === null ? null : resolveNodeById(subId, resources, visiting);
    states.push({ name: match[1], node });
  }

  return {
    kind: 'statemachine',
    name,
    states,
    startState: pickStartState(resource.data['transitions'] ?? '', states),
  };
}

/**
 * Target of a `Start →` transition, else the first authored state.
 *
 * `transitions = [&"Start", &"Idle", SubResource("…"), …]` is split as the
 * array it is, the way `parseConnections` reads its triples.
 */
function pickStartState(transitions: string, states: StateMachineNode['states']): string | null {
  const body = arrayLiteralBody(transitions);
  const tokens = body === null ? [] : dropTrailingComma(splitTopLevel(body));
  for (let i = 0; i + 2 < tokens.length; i += 3) {
    const from = unquoteLiteral(tokens[i]!);
    if (from === 'Start') return unquoteLiteral(tokens[i + 1]!);
  }
  return states[0]?.name ?? null;
}
