import type * as THREE from 'three';
import { createExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import { AtlasHolders } from '../../../r3f/textureAtlas/atlasHolders.js';
import type { AnimatedTextureSource } from '../texture2d/types.js';
import type { TextureDrawOptions } from '../textureView.js';
import type { FrameUploads } from './proxy.js';
import { AnimatedTexturePlayer } from './player.js';

/** Delays above the signed 32-bit timer limit fire immediately. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

export class AnimatedTexturePlayers {
  readonly mounted = createExternalStore<readonly AnimatedTexturePlayer[]>([]);
  private readonly atlasMembers = new AtlasHolders();
  private rebuildAtlas = false;
  private wakeup?: ReturnType<typeof setTimeout>;
  private readonly held = new Map<AnimatedTexturePlayer, number>();
  private readonly scopes = perObject((_identity: object) =>
    perObject((_inside: object) =>
      perObject((_outside: object) => new Map<string | undefined, AnimatedTexturePlayer>())
    )
  );

  private instances(source: AnimatedTextureSource) {
    const { resources } = source.references[0]!;
    return this.scopes(source.identity)(resources.internalResources)(resources.externalResources);
  }

  player(source: AnimatedTextureSource, scenePath?: string): AnimatedTexturePlayer {
    const instances = this.instances(source);
    let player = instances.get(scenePath);
    if (!player) {
      player = new AnimatedTexturePlayer(source, scenePath);
      instances.set(scenePath, player);
    }
    return player;
  }

  retain(player: AnimatedTexturePlayer, options?: TextureDrawOptions): () => void {
    const releaseBase = (options?.drawBase ?? true) ? player.proxy.hold() : undefined;
    const count = this.held.get(player) ?? 0;
    this.held.set(player, count + 1);
    if (!count && !this.mounted.get().includes(player)) {
      this.instances(player.source).set(player.scenePath, player);
      this.mounted.set([...this.mounted.get(), player]);
    }
    return () => {
      releaseBase?.();
      const remaining = this.held.get(player)! - 1;
      if (remaining) this.held.set(player, remaining);
      else {
        this.held.delete(player);
        // A base reader and its replacement can hold the same frame sources in one React commit.
        queueMicrotask(() => {
          const instances = this.instances(player.source);
          if (this.held.has(player) || instances.get(player.scenePath) !== player) return;
          if (!this.held.size) this.cancelWakeup();
          instances.delete(player.scenePath);
          player.release();
          this.mounted.set(this.mounted.get().filter((mounted) => mounted !== player));
        });
      }
    };
  }

  resetRenderer = (): void => {
    for (const player of this.held.keys()) player.resetRenderer();
  };

  holdAtlas(texture: THREE.Texture): () => void {
    if (this.atlasMembers.hold(texture)) this.rebuildAtlas = true;
    return () => {
      this.atlasMembers.release(texture);
    };
  }

  cancelWakeup = (): void => {
    if (this.wakeup !== undefined) clearTimeout(this.wakeup);
    this.wakeup = undefined;
  };

  draw(
    renderer: THREE.WebGLRenderer,
    delta: number,
    loaded: boolean,
    invalidate?: () => void,
    uploads?: FrameUploads
  ): void {
    let next = Infinity;
    for (const player of this.held.keys()) {
      next = Math.min(
        next,
        player.draw(
          renderer,
          delta,
          loaded,
          this.rebuildAtlas && this.atlasMembers.has(player.proxy),
          uploads
        )
      );
    }
    this.rebuildAtlas = false;
    this.cancelWakeup();
    if (invalidate && Number.isFinite(next)) {
      // animated_texture.cpp:58-61 uses a strict comparison.
      this.wakeup = setTimeout(invalidate, Math.min(MAX_TIMEOUT_MS, Math.floor(next * 1000) + 1));
    }
  }
}
