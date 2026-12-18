import { describe, expect, it, vi } from 'vitest';
import { allocated } from './uniformBuffer';

function recordingContext() {
  const calls: string[] = [];
  const gl = {
    UNIFORM_BUFFER: 0x8a11,
    DYNAMIC_DRAW: 0x88e8,
    createBuffer: vi.fn(() => ({})),
    bindBuffer: (_target: number, buffer: object | null) => calls.push(buffer ? 'bind' : 'unbind'),
    bufferData: (_target: number, bytes: number) => calls.push(`store ${bytes}`),
  };
  return { gl: gl as unknown as WebGL2RenderingContext, calls };
}

describe('allocated', () => {
  it('stores the bytes asked for in a new buffer', () => {
    const { gl, calls } = recordingContext();

    allocated(gl, 1024);

    expect(calls).toEqual(['bind', 'store 1024', 'unbind']);
  });

  it('gives a new buffer each call', () => {
    const { gl } = recordingContext();

    expect(allocated(gl, 16)).not.toBe(allocated(gl, 16));
  });

  it('leaves no buffer bound, so a later bind of three sees its own state', () => {
    const { gl, calls } = recordingContext();

    allocated(gl, 0);

    expect(calls.at(-1)).toBe('unbind');
  });
});
