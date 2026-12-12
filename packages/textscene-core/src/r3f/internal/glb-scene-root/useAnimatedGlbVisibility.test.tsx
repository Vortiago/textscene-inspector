import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import * as THREE from 'three';
import type { ReactNode } from 'react';
import {
  AnimatedValueProvider,
  animatedValueKey,
  useAnimatedValueRegistry,
} from '../../contexts/AnimatedValueContext';
import { useAnimatedGlbVisibility } from './useAnimatedGlbVisibility';
import type { GlbObjectEntry } from './glbHierarchy';

/** One GLB node object at the Godot path `Door`, tagged as the importer tags it. */
function doorEntries(): GlbObjectEntry[] {
  const object = new THREE.Object3D();
  object.userData.textsceneGodot = { name: 'Door', paths: ['Door'] };
  return [{ root: new THREE.Group().add(object), relPath: 'Door', object, index: 0 }];
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <AnimatedValueProvider>{children}</AnimatedValueProvider>
);

describe('useAnimatedGlbVisibility', () => {
  it('holds a pushed visible on the new objects of a GLB that reloads at the same paths', () => {
    const first = doorEntries();
    const { result, rerender } = renderHook(
      ({ entries }) => ({
        visible: useAnimatedGlbVisibility(entries, 'Rig'),
        store: useAnimatedValueRegistry(),
      }),
      { wrapper, initialProps: { entries: first } }
    );
    act(() => result.current.store.set(animatedValueKey('Rig/Door', 'visible'), [0]));
    const reloaded = doorEntries();
    rerender({ entries: reloaded });
    expect(result.current.visible.get(reloaded[0]!.object)).toBe(false);
  });
});
