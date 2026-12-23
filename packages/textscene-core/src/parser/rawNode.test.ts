import { describe, expect, it } from 'vitest';
import { createRawNode } from './rawNode.js';

const nodeOf = (attributes: Record<string, string>) => createRawNode({ type: 'node', attributes }, {});

describe('createRawNode', () => {
  it('takes the name, type and parent the heading states', () => {
    expect(nodeOf({ name: 'Box', type: 'Node3D', parent: '.' })).toMatchObject({
      name: 'Box',
      type: 'Node3D',
      parent: '.',
    });
  });

  it('types a placeholder heading as an InstancePlaceholder', () => {
    expect(nodeOf({ name: 'Door', instance_placeholder: 'res://door.tscn' }).type).toBe(
      'InstancePlaceholder'
    );
  });

  it('marks a heading with no type, instance or placeholder as an override', () => {
    expect(nodeOf({ name: 'Inner', parent: 'Door' }).overridesExistingNode).toBe(true);
  });

  it('takes the sibling index the heading states', () => {
    expect(nodeOf({ name: 'Box', type: 'Node3D', parent: 'Body', index: '2' }).index).toBe(2);
  });

  it('leaves the index unset for a heading with none', () => {
    expect(nodeOf({ name: 'Box', type: 'Node3D', parent: 'Body' }).index).toBeUndefined();
  });

  it('leaves the parent unset for an empty parent=', () => {
    expect(nodeOf({ name: 'Box', type: 'Node3D', parent: '' }).parent).toBeUndefined();
  });

  it('takes the names its node_paths list holds, escapes decoded', () => {
    expect(
      nodeOf({ name: 'Box', type: 'Node3D', node_paths: 'PackedStringArray("a", "\\u0062")' }).nodePaths
    ).toEqual(['a', 'b']);
  });

  it('takes the names of a bare array, which Godot converts', () => {
    expect(nodeOf({ name: 'Box', type: 'Node3D', node_paths: '["a"]' }).nodePaths).toEqual(['a']);
  });

  it('has an empty list for a heading with none', () => {
    const { nodePaths, hasUnreadableNodePaths } = nodeOf({ name: 'Box', type: 'Node3D' });
    expect(nodePaths).toEqual([]);
    expect(hasUnreadableNodePaths).toBeUndefined();
  });

  it.each(['5', '"a"', 'PackedStringArray(a)', '[&"a"]'])(
    'has an empty list marked unreadable for node_paths=%s',
    (node_paths) => {
      expect(nodeOf({ name: 'Box', type: 'Node3D', node_paths })).toMatchObject({
        nodePaths: [],
        hasUnreadableNodePaths: true,
      });
    }
  );
});
