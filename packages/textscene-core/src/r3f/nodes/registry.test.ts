/** Each node type's index.ts self-registers in nodeComponentRegistry through a side-effect import. */

import { describe, expect, it } from 'vitest';
import { Node2D } from '../../nodes/base/node2d/Component';
import { nodeComponentRegistry } from '../NodeComponentRegistry';
import './index';

describe('R3F NodeComponentRegistry self-registration', () => {
  const mvsTypes = [
    'Node',
    'Node3D',
    'MeshInstance3D',
    'Camera3D',
    'DirectionalLight3D',
    'OmniLight3D',
    'SpotLight3D',
    'WorldEnvironment',
    'Label3D',
    'Sprite3D',
    'AudioStreamPlayer3D',
  ];

  it.each(mvsTypes)('registers a component for %s', (typeName) => {
    expect(nodeComponentRegistry.get(typeName)).toBeDefined();
  });

  it('exposes all MVS types via getAllTypeNames', () => {
    const all = nodeComponentRegistry.getAllTypeNames();
    for (const t of mvsTypes) {
      expect(all).toContain(t);
    }
  });

  it('returns undefined for unrecognised types so the dispatcher can fall back', () => {
    expect(nodeComponentRegistry.get('SomeRandomNodeType')).toBeUndefined();
  });

  it('silently overwrites duplicate registrations (HMR compatibility)', () => {
    const FirstFake = () => null;
    const SecondFake = () => null;
    nodeComponentRegistry.register({ typeName: '__HmrTest', Component: FirstFake });
    expect(nodeComponentRegistry.get('__HmrTest')).toBe(FirstFake);
    nodeComponentRegistry.register({ typeName: '__HmrTest', Component: SecondFake });
    expect(nodeComponentRegistry.get('__HmrTest')).toBe(SecondFake);
  });
});

describe('the edit rect a type that draws nothing registers', () => {
  it('reads VisibleOnScreenNotifier2D off its properties', () => {
    expect(nodeComponentRegistry.editRectOf('VisibleOnScreenNotifier2D')?.({})).toEqual({
      x: -10,
      y: -10,
      w: 20,
      h: 20,
    });
  });

  // Godot 4.6.3 headless: Marker2D's `_edit_use_rect()` is false.
  it('is none for a Marker2D', () => {
    expect(nodeComponentRegistry.editRectOf('Marker2D')).toBeUndefined();
  });

  it('is registered only for a type that draws through Node2D, the one component that reads it', () => {
    const registry = nodeComponentRegistry;
    const withRect = registry.getAllTypeNames().filter((type) => registry.editRectOf(type));

    expect(withRect.filter((type) => registry.get(type) !== Node2D)).toEqual([]);
  });
});
