import type { Texture } from 'three';
import type { GlobalBufferSettings } from '../../godot/rendering/globalShaderBuffer.js';
import type { GlobalOverrides, ShaderGlobalsSource } from './projectGlobals.js';

const NO_OVERRIDES: GlobalOverrides = new Map();

/** The project's globals as the tree sets them, kept apart from the buffer so first paint loads none. */
export class ShaderGlobalsState implements ShaderGlobalsSource {
  /** Written by `setTextures`. */
  textures: ReadonlyMap<string, Texture | null> = new Map();
  /** Written by `setOverrides`. */
  overrides: GlobalOverrides = NO_OVERRIDES;
  private readonly listeners = new Set<() => void>();

  constructor(readonly buffer: GlobalBufferSettings) {}

  setTextures(textures: ReadonlyMap<string, Texture | null>): void {
    this.textures = textures;
    this.changed();
  }

  /** The active node's values, or none when no override node is in the tree. */
  setOverrides(overrides: GlobalOverrides | undefined): void {
    this.overrides = overrides ?? NO_OVERRIDES;
    this.changed();
  }

  subscribe(changed: () => void): () => void {
    this.listeners.add(changed);
    return () => this.listeners.delete(changed);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
