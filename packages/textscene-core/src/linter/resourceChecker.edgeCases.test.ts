/**
 * `resolveResourceSlot` and `checkResourceExists` on input that is not a clean
 * hit: text that is no reference, and an id in one table but not the other.
 * The happy paths are in `resourceChecker.test.ts`.
 */

import { describe, it, expect } from 'vitest';
import { checkResourceExists, resolveResourceSlot } from './resourceChecker.js';
import type { RawScene, TscnExternalResource } from '../parser/types.js';
import { INSTANTIABLE_SCENE } from '../parser/sceneDefaults.testkit';

/** An empty scene: every reference against it dangles or is no reference at all. */
const emptyScene: RawScene = {
  ...INSTANTIABLE_SCENE,
  nodes: [],
  externalResources: [],
  internalResources: [],
};

describe('resolveResourceSlot', () => {
  it('reads every spelling of nothing as one empty slot', () => {
    for (const spelling of [undefined, '', '   ', 'null', 'nil']) {
      expect(resolveResourceSlot(emptyScene, spelling)).toEqual({ kind: 'empty' });
    }
  });

  it('separates a value that is no reference from one that names nothing', () => {
    // `variant_parser.cpp:1089` takes only the `Resource` / `SubResource` /
    // `ExtResource` identifiers into the resource arm, so none of these asks
    // for a resource. In the dangling arm they report a missing resource that
    // nobody named.
    for (const value of ['mesh_1', 'SubResource(mesh_1)', 'InvalidResource("mesh_1")']) {
      expect(resolveResourceSlot(emptyScene, value)).toEqual({ kind: 'not-a-reference' });
    }
    // Well-formed, and the id is declared nowhere: `resource_format_text.cpp:113`
    // fails the load on the sub-resource half, `:138` on the ext-resource one.
    expect(resolveResourceSlot(emptyScene, 'SubResource("mesh_1")')).toEqual({ kind: 'dangling' });
    expect(resolveResourceSlot(emptyScene, 'ExtResource("mesh_1")')).toEqual({ kind: 'dangling' });
    // An empty id is an id: Godot 4.6.3 resolves `id=""` and stops at an empty one declared nowhere.
    expect(resolveResourceSlot(emptyScene, 'SubResource("")')).toEqual({ kind: 'dangling' });
  });

  it('carries the declared type of a reference that resolves', () => {
    const scene: RawScene = {
      ...INSTANTIABLE_SCENE,
      nodes: [],
      externalResources: [
        { id: 'tex_1', type: 'Texture2D', path: 'res://texture.png' },
      ] as TscnExternalResource[],
      internalResources: [{ id: 'shape_1', type: 'ConcavePolygonShape3D', data: {} }],
    };

    expect(resolveResourceSlot(scene, 'SubResource("shape_1")')).toEqual({
      kind: 'resolved',
      type: 'ConcavePolygonShape3D',
    });
    expect(resolveResourceSlot(scene, 'ExtResource("tex_1")')).toEqual({
      kind: 'resolved',
      type: 'Texture2D',
    });
  });

  it('is the one scan `checkResourceExists` answers from', () => {
    // The boolean is derived, so the two cannot disagree about which state
    // owes a "resource not found".
    for (const value of ['', 'null', 'mesh_1', 'SubResource(mesh_1)', 'SubResource("mesh_1")']) {
      const dangling = resolveResourceSlot(emptyScene, value).kind === 'dangling';
      expect(checkResourceExists(emptyScene, value)).toBe(!dangling);
    }
  });
});

describe('checkResourceExists', () => {
  // A value that is not a reference at all is true: only a well-formed
  // reference can dangle, and its format is the strict parser's diagnostic.
  // False puts a second, wrong "resource not found" beside it.
  describe('values that are not references at all', () => {
    it('is not dangling when the id is unquoted', () => {
      const scene: RawScene = {
        ...INSTANTIABLE_SCENE,
        nodes: [],
        externalResources: [],
        internalResources: [],
      };

      expect(checkResourceExists(scene, 'SubResource(mesh_1)')).toBe(true);
    });

    it('is not dangling when the parentheses are missing', () => {
      const scene: RawScene = {
        ...INSTANTIABLE_SCENE,
        nodes: [],
        externalResources: [],
        internalResources: [],
      };

      expect(checkResourceExists(scene, 'SubResource"mesh_1"')).toBe(true);
    });

    it('is not dangling when the constructor name is not a reference kind', () => {
      const scene: RawScene = {
        ...INSTANTIABLE_SCENE,
        nodes: [],
        externalResources: [],
        internalResources: [],
      };

      expect(checkResourceExists(scene, 'InvalidResource("mesh_1")')).toBe(true);
    });

    it('is not dangling for a plain string', () => {
      const scene: RawScene = {
        ...INSTANTIABLE_SCENE,
        nodes: [],
        externalResources: [],
        internalResources: [],
      };

      expect(checkResourceExists(scene, 'mesh_1')).toBe(true);
    });

    it('is not dangling for an empty string', () => {
      const scene: RawScene = {
        ...INSTANTIABLE_SCENE,
        nodes: [],
        externalResources: [],
        internalResources: [],
      };

      expect(checkResourceExists(scene, '')).toBe(true);
    });

    it('should return true for a cleared slot, which names nothing on purpose', () => {
      // `variant_parser.cpp:699` reads a bare `null` as `Variant()` and every
      // `Ref<T>` setter takes it, so nothing is missing. Shared by every rule
      // that asks this question, so the arm is pinned here once.
      const scene: RawScene = {
        ...INSTANTIABLE_SCENE,
        nodes: [],
        externalResources: [],
        internalResources: [],
      };

      expect(checkResourceExists(scene, 'null')).toBe(true);
    });

    it('is not dangling for a malformed reference', () => {
      const scene: RawScene = {
        ...INSTANTIABLE_SCENE,
        nodes: [],
        externalResources: [],
        internalResources: [],
      };

      expect(checkResourceExists(scene, 'SubResource(')).toBe(true);
      expect(checkResourceExists(scene, 'SubResource()')).toBe(true);
      // An empty id names a resource, so one declared nowhere is dangling, as Godot 4.6.3 stops there.
      expect(checkResourceExists(scene, 'SubResource("")')).toBe(false);
    });
  });

  describe('mixed SubResource and ExtResource', () => {
    it('should differentiate between SubResource and ExtResource with same ID', () => {
      const scene: RawScene = {
        ...INSTANTIABLE_SCENE,
        nodes: [],
        externalResources: [
          {
            id: 'resource_1',
            type: 'Texture2D',
            path: 'res://texture.png',
          },
        ] as TscnExternalResource[],
        internalResources: [
          {
            id: 'resource_1',
            type: 'ArrayMesh',
            data: {},
          },
        ],
      };

      expect(checkResourceExists(scene, 'SubResource("resource_1")')).toBe(true);
      expect(checkResourceExists(scene, 'ExtResource("resource_1")')).toBe(true);
    });

    it('should not find SubResource when only ExtResource exists', () => {
      const scene: RawScene = {
        ...INSTANTIABLE_SCENE,
        nodes: [],
        externalResources: [
          {
            id: 'resource_1',
            type: 'Texture2D',
            path: 'res://texture.png',
          },
        ] as TscnExternalResource[],
        internalResources: [],
      };

      expect(checkResourceExists(scene, 'SubResource("resource_1")')).toBe(false);
      expect(checkResourceExists(scene, 'ExtResource("resource_1")')).toBe(true);
    });

    it('should not find ExtResource when only SubResource exists', () => {
      const scene: RawScene = {
        ...INSTANTIABLE_SCENE,
        nodes: [],
        externalResources: [],
        internalResources: [
          {
            id: 'resource_1',
            type: 'ArrayMesh',
            data: {},
          },
        ],
      };

      expect(checkResourceExists(scene, 'ExtResource("resource_1")')).toBe(false);
      expect(checkResourceExists(scene, 'SubResource("resource_1")')).toBe(true);
    });
  });
});
