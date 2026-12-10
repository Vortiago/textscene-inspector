/**
 * The 2D light accumulator is a 32-bit float where the renderer can blend into one, and a half float
 * where it cannot: WebGL2 blends into a float attachment only with `EXT_float_blend` and filters
 * a float texture only with `OES_texture_float_linear`.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { accumulatorType, AccumulationTargets } from './lightAccumulationTargets.js';

const rendererWith = (extensions: readonly string[]) =>
  ({ extensions: { has: (name: string) => extensions.includes(name) } }) as unknown as THREE.WebGLRenderer;

const plain = (attachments: number) => ({ attachments, layers: null });

describe('accumulatorType', () => {
  it('accumulates in a 32-bit float where the renderer blends into one and filters it', () => {
    expect(accumulatorType(rendererWith(['EXT_float_blend', 'OES_texture_float_linear']))).toBe(
      THREE.FloatType
    );
  });

  it('accumulates in a half float where the renderer cannot filter a float texture', () => {
    expect(accumulatorType(rendererWith(['EXT_float_blend']))).toBe(THREE.HalfFloatType);
  });

  it('accumulates in a half float where the renderer cannot blend into a float', () => {
    expect(accumulatorType(rendererWith([]))).toBe(THREE.HalfFloatType);
  });
});

describe('the attachments of a target', () => {
  it('holds one texture per attachment, each of the accumulator type, raw and clamped', () => {
    const targets = new AccumulationTargets(THREE.FloatType).update(new Map([['list', plain(3)]]));
    const { textures } = targets.get('list')!;
    expect(textures).toHaveLength(3);
    for (const texture of textures) {
      expect(texture.type).toBe(THREE.FloatType);
      expect(texture.colorSpace).toBe(THREE.NoColorSpace);
      expect(texture.minFilter).toBe(THREE.LinearFilter);
      expect(texture.wrapS).toBe(THREE.ClampToEdgeWrapping);
    }
  });

  it('gives a layered target the layers and the attachments asked for', () => {
    const targets = new AccumulationTargets(THREE.FloatType).update(
      new Map([['list', { layers: 4, attachments: 2 }]])
    );
    const target = targets.get('list') as THREE.WebGLArrayRenderTarget;
    expect([target.depth, target.textures.length]).toEqual([4, 2]);
    expect(target.textures[1]!.type).toBe(THREE.FloatType);
  });
});

describe('AccumulationTargets', () => {
  it('keeps the target of a list a new plan holds in the same shape', () => {
    const targets = new AccumulationTargets(THREE.FloatType);
    const first = targets.update(new Map([['list', plain(1)]])).get('list');
    const second = targets
      .update(
        new Map([
          ['list', plain(1)],
          ['other', plain(1)],
        ])
      )
      .get('list');
    expect(second).toBe(first);
  });

  it('builds a new target for a list whose shape changes', () => {
    const targets = new AccumulationTargets(THREE.FloatType);
    const first = targets.update(new Map([['list', plain(1)]])).get('list');
    expect(targets.update(new Map([['list', plain(2)]])).get('list')).not.toBe(first);
  });

  it('disposes a dropped target at the plan after the one that drops it', () => {
    const targets = new AccumulationTargets(THREE.FloatType);
    const dropped = targets.update(new Map([['list', plain(1)]])).get('list')!;
    let disposals = 0;
    dropped.addEventListener('dispose', () => (disposals += 1));
    targets.update(new Map());
    expect(disposals).toBe(0);
    targets.update(new Map());
    expect(disposals).toBe(1);
  });
});
