import type { Texture } from 'three';
import { perObject } from '@textscene/utils/perObject';
import {
  isTextureParameterType,
  type GlobalBufferSettings,
} from '../../godot/rendering/globalShaderBuffer.js';
import { NIL } from '../../godot/variant/value/variant.js';
import { isNil, type GlobalParameterValue, type GlobalParameters } from './globalParameters.js';
import { globalShaderUniformsFor } from './globalShaderUniforms.js';

/** A ShaderGlobalsOverride's values by global name. */
export type GlobalOverrides = ReadonlyMap<string, GlobalParameterValue>;

/** What the tree sets of the project's globals, which the buffer takes once the shader module loads. */
export interface ShaderGlobalsSource {
  readonly buffer: GlobalBufferSettings;
  /** The loaded file of each texture global, null while it loads or names none. */
  readonly textures: ReadonlyMap<string, Texture | null>;
  /** The active override node's values, none without one. */
  readonly overrides: GlobalOverrides;
  /** Calls `changed` after each change of `textures` or `overrides`, until the remover runs. */
  subscribe(changed: () => void): () => void;
}

/** `_activate` (`shader_globals_override.cpp:226-246`), until the remover clears them as `:255-262` does. */
export function applyGlobalOverrides(parameters: GlobalParameters, overrides: GlobalOverrides): () => void {
  const inUse = [...overrides].filter(([, value]) => !isNil(value));
  for (const [name, value] of inUse) parameters.setOverride(name, value);
  return () => {
    for (const [name] of inUse) parameters.setOverride(name, NIL);
  };
}

/** Written by `globalParametersOf`: the source each buffer's parameters follow, and how to stop. */
const followedBy = perObject((_parameters: GlobalParameters) => ({
  source: null as ShaderGlobalsSource | null,
  stop: () => {},
}));

/** The parameters a material drawn on `context` reads, following `source`'s textures and overrides. */
export function globalParametersOf(
  context: WebGL2RenderingContext,
  source: ShaderGlobalsSource
): GlobalParameters {
  const { parameters } = globalShaderUniformsFor(context, source.buffer);
  const followed = followedBy(parameters);
  if (followed.source !== source) {
    followed.stop();
    followed.source = source;
    followed.stop = follow(parameters, source);
  }
  return parameters;
}

/** Each texture global's loaded file, or none: a path the project empties loads nothing in its place. */
function setTextures(parameters: GlobalParameters, { buffer, textures }: ShaderGlobalsSource): void {
  for (const { name, type } of buffer.globals)
    if (isTextureParameterType(type)) parameters.set(name, textures.get(name) ?? null);
}

/** Applies `source` until the returned stop runs, which clears its overrides. */
function follow(parameters: GlobalParameters, source: ShaderGlobalsSource): () => void {
  let clearOverrides = () => {};
  let overrides: GlobalOverrides | null = null;
  const update = () => {
    setTextures(parameters, source);
    if (source.overrides === overrides) return;
    clearOverrides();
    overrides = source.overrides;
    clearOverrides = applyGlobalOverrides(parameters, overrides);
  };
  update();
  const unsubscribe = source.subscribe(update);
  return () => {
    unsubscribe();
    clearOverrides();
  };
}
