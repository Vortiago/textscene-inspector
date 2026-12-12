import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { useCanvasTransform, useEmissionTransform } from './emissionTransform';
import { TRANSFORM2D_IDENTITY } from '../../../godot/math/transform2d.js';
import { CanvasFrameContext } from '../../../r3f/canvasFrame';
import type { TscnNode } from '../../../parser/types';

function emitterAt(place: (object: THREE.Object3D) => void): THREE.Object3D {
  const emitter = new THREE.Object3D();
  place(emitter);
  return emitter;
}

/** A new parse of the emitter's node, as each live edit makes. */
const parsed = (): TscnNode => ({
  name: 'Emitter',
  type: 'GPUParticles2D',
  properties: {},
  rawProperties: {},
  children: [],
});
const PARSED = parsed();

function renderEmission(container: THREE.Object3D | null, localCoords: boolean) {
  return renderHook(({ target, parsed }) => useEmissionTransform(target, localCoords, parsed), {
    initialProps: { target: container, parsed: PARSED },
  });
}

describe('useEmissionTransform', () => {
  it('reads a global-coords emitter’s canvas transform in Godot pixel space (happy path)', () => {
    const { result } = renderEmission(
      emitterAt((o) => o.position.set(30, 40, 0)),
      false
    );
    // The 2D subtree renders with Y flipped, so Three's +Y is Godot's -Y.
    expect(result.current).toEqual({ ...TRANSFORM2D_IDENTITY, tx: 30, ty: -40 });
  });

  it('reads the transform in its canvas frame, without the frame’s own placement', () => {
    const frame = new THREE.Object3D();
    frame.position.set(100, 200, 0);
    frame.scale.set(2, 2, 1);
    const emitter = emitterAt((o) => o.position.set(30, 40, 0));
    frame.add(emitter);
    const { result } = renderHook(() => useEmissionTransform(emitter, false, PARSED), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <CanvasFrameContext.Provider value={frame}>{children}</CanvasFrameContext.Provider>
      ),
    });
    expect(result.current).toEqual({ ...TRANSFORM2D_IDENTITY, tx: 30, ty: -40 });
  });

  it('stays the identity for a local-coords emitter', () => {
    const { result } = renderEmission(
      emitterAt((o) => o.position.set(30, 40, 0)),
      true
    );
    expect(result.current).toEqual(TRANSFORM2D_IDENTITY);
  });

  it('stays the identity while the emitter is not in the tree (edge case)', () => {
    const { result } = renderEmission(null, false);
    expect(result.current).toEqual(TRANSFORM2D_IDENTITY);
  });

  it('keeps the published transform when a new container places the emitter identically', () => {
    const { result, rerender } = renderEmission(
      emitterAt((o) => o.position.set(30, 40, 0)),
      false
    );
    const first = result.current;
    rerender({ target: emitterAt((o) => o.position.set(30, 40, 0)), parsed: PARSED });
    expect(result.current).toBe(first);
  });

  it.each<[string, (object: THREE.Object3D) => void]>([
    ['x position', (o) => o.position.set(31, 40, 0)],
    ['y position', (o) => o.position.set(30, 41, 0)],
    ['x scale', (o) => (o.position.set(30, 40, 0), o.scale.set(2, 1, 1))],
    ['y scale', (o) => (o.position.set(30, 40, 0), o.scale.set(1, 2, 1))],
    ['rotation', (o) => (o.position.set(30, 40, 0), o.rotation.set(0, 0, 0.5))],
  ])('publishes a new transform when only the %s differs', (_label, place) => {
    const { result, rerender } = renderEmission(
      emitterAt((o) => o.position.set(30, 40, 0)),
      false
    );
    const first = result.current;
    rerender({ target: emitterAt(place), parsed: PARSED });
    expect(result.current).not.toEqual(first);
  });

  it('samples again when a live edit moves the emitter it already holds', () => {
    const emitter = emitterAt((o) => o.position.set(30, 40, 0));
    const { result, rerender } = renderEmission(emitter, false);
    emitter.position.set(50, 40, 0);
    rerender({ target: emitter, parsed: parsed() });
    expect(result.current).toEqual({ ...TRANSFORM2D_IDENTITY, tx: 50, ty: -40 });
  });
});

describe('useCanvasTransform', () => {
  it('is null while the item is not in the tree, so a settle waits for the first sample', () => {
    const { result } = renderHook(() => useCanvasTransform(null, PARSED));
    expect(result.current).toBeNull();
  });

  it("reads the item's canvas transform once it is in the tree", () => {
    const { result } = renderHook(() =>
      useCanvasTransform(
        emitterAt((o) => o.position.set(30, 40, 0)),
        PARSED
      )
    );
    expect(result.current).toEqual({ ...TRANSFORM2D_IDENTITY, tx: 30, ty: -40 });
  });
});
