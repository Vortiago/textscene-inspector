import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { copyTexels } from './copyTexels.js';

/** A renderer whose context records each call by name, with its arguments. */
function recordingRenderer() {
  const calls: [string, ...unknown[]][] = [];
  const context = new Proxy(
    { TEXTURE_2D: 'TEXTURE_2D', TEXTURE_2D_ARRAY: 'TEXTURE_2D_ARRAY', READ_FRAMEBUFFER: 'READ' },
    {
      get: (constants, name: string) =>
        name in constants
          ? constants[name as keyof typeof constants]
          : (...args: unknown[]) => {
              calls.push([name, ...args]);
              return name === 'createFramebuffer' ? 'framebuffer' : undefined;
            },
    }
  );
  const renderer = {
    getContext: () => context,
    initRenderTarget: () => {},
    state: {
      bindFramebuffer: (...args: unknown[]) => calls.push(['bindFramebuffer', ...args]),
      bindTexture: (...args: unknown[]) => calls.push(['bindTexture', ...args]),
    },
    properties: { get: (texture: { name: string }) => ({ __webglTexture: texture.name }) },
  } as unknown as THREE.WebGLRenderer;
  return { renderer, calls };
}

const source = { name: 'source', image: { width: 4, height: 2 } } as unknown as THREE.Texture;
const target = { texture: { name: 'target' } } as unknown as THREE.WebGLRenderTarget;

describe('copyTexels', () => {
  it('copies the whole source into a layer and level of an array target', () => {
    const { renderer, calls } = recordingRenderer();
    copyTexels(renderer, source, target, { level: 1, layer: 3 });

    expect(calls).toContainEqual(['copyTexSubImage3D', 'TEXTURE_2D_ARRAY', 1, 0, 0, 3, 0, 0, 4, 2]);
  });

  it('copies into a 2D target at an offset', () => {
    const { renderer, calls } = recordingRenderer();
    copyTexels(renderer, source, target, { y: 6 });

    expect(calls).toContainEqual(['copyTexSubImage2D', 'TEXTURE_2D', 0, 0, 6, 0, 0, 4, 2]);
  });

  it('reads no GL state back, as each read waits for every queued command', () => {
    const { renderer, calls } = recordingRenderer();
    copyTexels(renderer, source, target, { layer: 0 });

    expect(calls.map(([name]) => name).filter((name) => name.startsWith('get'))).toEqual([]);
  });

  it('leaves no read framebuffer bound, as three tracks the binding', () => {
    const { renderer, calls } = recordingRenderer();
    copyTexels(renderer, source, target);

    expect(calls.at(-1)).toEqual(['bindFramebuffer', 'READ', null]);
  });
});
