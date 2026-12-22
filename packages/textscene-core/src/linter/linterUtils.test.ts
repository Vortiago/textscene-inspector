/** Tests for the shared scene-index helpers used by the semantic linters.
 * NodePath resolution is tested in `nodePathResolve.test.ts`. */

import { describe, it, expect } from 'vitest';
import type { RawNode } from '../parser/types.js';
import { firstNodeOfType, loadedNodes, nodesDescendingFrom, type SceneWithReplaced } from './linterUtils.js';

function node(
  name: string,
  type: string,
  children: RawNode[] = [],
  rawProperties: Record<string, string> = {}
): RawNode {
  return { rawProperties, name, type, children };
}

describe('firstNodeOfType', () => {
  // `Node::Comparator` sorts a group in tree order (node.h:132-134), which is
  // depth-first pre-order, not the order the headings appear in the file.
  it('takes the first in DEPTH-FIRST order, not in file order', () => {
    const deep = node('Deep', 'WorldEnvironment');
    const shallow = node('Shallow', 'WorldEnvironment');
    const root = node('Root', 'Node3D', [node('Branch', 'Node3D', [deep]), shallow]);

    expect(firstNodeOfType([root], 'WorldEnvironment')).toBe(deep);
  });

  it('is null when the scene has no node of that type', () => {
    expect(firstNodeOfType([node('Root', 'Node3D')], 'WorldEnvironment')).toBeNull();
  });

  // Exact-name, matching `countNodesOfType`: Godot's groups are keyed by the
  // concrete class, never by a subclass closure.
  it('does not match a subclass', () => {
    expect(firstNodeOfType([node('Cam', 'Camera2D')], 'Node2D')).toBeNull();
  });

  it('skips a node that does not join the group when `joins` is given', () => {
    const bare = node('Bare', 'WorldEnvironment');
    const withEnv = node('WithEnv', 'WorldEnvironment', [], {
      environment: 'SubResource("env_1")',
    });
    const root = node('Root', 'Node3D', [bare, withEnv]);

    expect(firstNodeOfType([root], 'WorldEnvironment', (n) => Boolean(n.rawProperties.environment))).toBe(
      withEnv
    );
  });

  it('is null when nothing of that type joins the group', () => {
    const root = node('Root', 'Node3D', [node('Bare', 'WorldEnvironment')]);
    expect(firstNodeOfType([root], 'WorldEnvironment', () => false)).toBeNull();
  });
});

describe('nodesDescendingFrom', () => {
  it('lists every heir of the base class in depth-first order, the base itself included', () => {
    const tree = node('Tree', 'AnimationTree');
    const nested = node('Nested', 'AnimationPlayer');
    const mixer = node('Mixer', 'AnimationMixer');
    const root = node('Root', 'Node', [node('Branch', 'Node3D', [tree, nested]), mixer]);

    expect(nodesDescendingFrom([root], 'AnimationMixer')).toEqual([tree, nested, mixer]);
  });

  it('is empty when nothing inherits the base class (error path)', () => {
    const roots = [node('Root', 'Node3D', [node('Cam', 'Camera3D')])];
    expect(nodesDescendingFrom(roots, 'AnimationMixer')).toEqual([]);
  });

  it('leaves out a class the catalog does not know, which inherits nothing (edge case)', () => {
    const root = node('Root', 'Node', [node('Custom', 'MyGDExtensionPlayer')]);
    expect(nodesDescendingFrom([root], 'Node')).toEqual([root]);
  });

  it('hands back a frozen list, as nodesOfType does', () => {
    const roots = [node('Root', 'Node', [node('Player', 'AnimationPlayer')])];
    expect(Object.isFrozen(nodesDescendingFrom(roots, 'AnimationMixer'))).toBe(true);
  });
});

describe('loadedNodes', () => {
  const scene = (nodes: RawNode[], displacedNodes?: ReadonlySet<RawNode>): SceneWithReplaced => ({
    nodes,
    externalResources: [],
    internalResources: [],
    refusesToInstantiate: false,
    ...(displacedNodes ? { displacedNodes } : {}),
  });

  it('lists the tree depth-first, then each replaced sibling with the nodes below it', () => {
    const tree = node('Root', 'Node', [node('A', 'Node', [node('B', 'Node')])]);
    const replaced = node('A', 'Node', [node('C', 'Node')]);
    const names = loadedNodes(scene([tree], new Set([replaced]))).map(({ name }) => name);
    expect(names).toEqual(['Root', 'A', 'B', 'A', 'C']);
  });

  it('lists only the tree where no sibling was replaced', () => {
    expect(loadedNodes(scene([node('Root', 'Node')])).map(({ name }) => name)).toEqual(['Root']);
  });

  it('lists nothing for a scene with no nodes', () => {
    expect(loadedNodes(scene([]))).toEqual([]);
  });

  it('lists a replaced sibling that has no node in the tree beside it, with its descendants depth-first', () => {
    const replaced = node('A', 'Node', [node('B', 'Node', [node('C', 'Node')]), node('D', 'Node')]);
    const names = loadedNodes(scene([], new Set([replaced]))).map(({ name }) => name);
    expect(names).toEqual(['A', 'B', 'C', 'D']);
  });
});
