import { act, renderHook } from '@testing-library/react';
import { Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { ShaderGlobalsState } from '../../shaders/uniforms/shaderGlobalsState';
import { useGlobalTexturesKey } from './useGlobalTexturesKey';

const READ = ['clouds'];

const keyOf = (state: ShaderGlobalsState | null) => renderHook(() => useGlobalTexturesKey(state, READ));

describe('useGlobalTexturesKey', () => {
  it('changes when a read global loads its texture', () => {
    const state = new ShaderGlobalsState({ bufferSize: 4096, globals: [], linearisesInstanceColours: true });
    const { result } = keyOf(state);
    const before = result.current;

    act(() => state.setTextures(new Map([['clouds', new Texture()]])));
    expect(result.current).not.toBe(before);
  });

  it("changes when an override replaces a read global's texture", () => {
    const state = new ShaderGlobalsState({ bufferSize: 4096, globals: [], linearisesInstanceColours: true });
    state.setTextures(new Map([['clouds', new Texture()]]));
    const { result } = keyOf(state);
    const before = result.current;

    act(() => state.setOverrides(new Map([['clouds', new Texture()]])));
    expect(result.current).not.toBe(before);
  });

  it('keeps its value when a global the material does not read changes', () => {
    const state = new ShaderGlobalsState({ bufferSize: 4096, globals: [], linearisesInstanceColours: true });
    const { result } = keyOf(state);
    const before = result.current;

    act(() => state.setTextures(new Map([['other', new Texture()]])));
    expect(result.current).toBe(before);
  });

  it('reads nothing outside a canvas that holds globals (edge case)', () => {
    expect(keyOf(null).result.current).toBe('');
  });
});
