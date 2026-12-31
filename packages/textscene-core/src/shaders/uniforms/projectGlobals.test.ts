import { describe, expect, it } from 'vitest';
import { Texture } from 'three';
import { NIL, variant } from '../../godot/variant/value/variant.js';
import type { GlobalParameterValue } from './globalParameters.js';
import { globalShaderUniformsOf } from './globalShaderUniforms.js';
import { globalParametersOf } from './projectGlobals.js';
import { ShaderGlobalsState } from './shaderGlobalsState.js';

const firstFloat = (context: WebGL2RenderingContext) =>
  new Float32Array(globalShaderUniformsOf(context).words.buffer, 0, 1)[0];

const BUFFER = {
  bufferSize: 4096,
  linearisesInstanceColours: true,
  globals: [
    { name: 'amount', type: 'float' as const, value: variant('FLOAT', 0.25) },
    { name: 'noise', type: 'sampler2D' as const, value: variant('STRING', '') },
  ],
};

/** The parameters drawn on a new context, under a state with `overrides`. */
function overridden(overrides: ReadonlyMap<string, GlobalParameterValue>) {
  const context = {} as WebGL2RenderingContext;
  const state = new ShaderGlobalsState(BUFFER);
  state.setOverrides(overrides);
  return { context, state, parameters: globalParametersOf(context, state) };
}

describe('the active override', () => {
  it('overrides each global the node sets, until the node leaves', () => {
    const { context, state } = overridden(new Map([['amount', variant('FLOAT', 0.75)]]));
    expect(firstFloat(context)).toBe(0.75);
    state.setOverrides(undefined);
    expect(firstFloat(context)).toBe(0.25);
  });

  it('leaves a global the node sets to null as it is (shader_globals_override.cpp:73)', () => {
    const { context } = overridden(new Map([['amount', NIL]]));
    expect(firstFloat(context)).toBe(0.25);
  });

  it('overrides a texture global with the texture the node names', () => {
    const own = new Texture();
    expect(overridden(new Map([['noise', own]])).parameters.textureOf('noise')).toBe(own);
  });
});

describe('globalParametersOf', () => {
  const buffer = {
    bufferSize: 4096,
    linearisesInstanceColours: true,
    globals: [
      { name: 'amount', type: 'float' as const, value: variant('FLOAT', 0.25) },
      { name: 'noise', type: 'sampler2D' as const, value: variant('STRING', 'res://noise.png') },
    ],
  };
  const context = () => ({}) as WebGL2RenderingContext;

  it("sets the source's textures and overrides, and follows each later change", () => {
    const state = new ShaderGlobalsState(buffer);
    const noise = new Texture();
    state.setTextures(new Map([['noise', noise]]));
    const parameters = globalParametersOf(context(), state);
    expect(parameters.textureOf('noise')).toBe(noise);

    const own = new Texture();
    state.setOverrides(new Map([['noise', own]]));
    expect(parameters.textureOf('noise')).toBe(own);
    state.setOverrides(undefined);
    expect(parameters.textureOf('noise')).toBe(noise);
  });

  it('binds no texture for a texture global whose path the project empties', () => {
    const drawn = context();
    const loaded = new ShaderGlobalsState(buffer);
    loaded.setTextures(new Map([['noise', new Texture()]]));
    globalParametersOf(drawn, loaded);

    const emptied = {
      ...buffer,
      globals: [buffer.globals[0]!, { ...buffer.globals[1]!, value: variant('STRING', '') }],
    };
    const parameters = globalParametersOf(drawn, new ShaderGlobalsState(emptied));
    expect(parameters.textureOf('noise')).toBeNull();
  });

  it('gives one context the same parameters for the same buffer', () => {
    const state = new ShaderGlobalsState(buffer);
    const drawn = context();
    expect(globalParametersOf(drawn, state)).toBe(globalParametersOf(drawn, state));
  });

  it("stops following a source a new one replaces, and clears that source's overrides", () => {
    const drawn = context();
    const first = new ShaderGlobalsState(buffer);
    first.setOverrides(new Map([['noise', new Texture()]]));
    globalParametersOf(drawn, first);

    const parameters = globalParametersOf(drawn, new ShaderGlobalsState(buffer));
    first.setOverrides(new Map([['noise', new Texture()]]));
    expect(parameters.textureOf('noise')).toBeNull();
  });
});
