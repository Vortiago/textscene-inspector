import type * as THREE from 'three';
import { ProfileHooks } from './profileHooks.js';
import { targetMemory, type TargetMemory } from './targetMemory.js';

type Target = THREE.WebGLRenderTarget;

/** A disposed target leaves immediately. The profile must also let an abandoned target be collected. */
export class ObservedTargets {
  private readonly hooks = new ProfileHooks();
  private readonly held = new Set<WeakRef<Target>>();
  private readonly byTarget = new WeakMap<Target, WeakRef<Target>>();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const { setRenderTarget, initRenderTarget } = renderer;
    this.hooks.wrap(renderer, 'setRenderTarget', (target, face, level) => {
      setRenderTarget.call(renderer, target, face, level);
      // three stores all colour attachments in textures, including on a multiple render target.
      if (target) this.observe(target as Target);
    });
    this.hooks.wrap(renderer, 'initRenderTarget', (target) => {
      initRenderTarget.call(renderer, target);
      this.observe(target);
    });
    const bound = renderer.getRenderTarget?.();
    if (bound) this.observe(bound);
  }

  private observe(target: Target): void {
    if (this.byTarget.has(target)) return;
    // Both values mark a framebuffer managed outside three (WebGLRenderer r187:2974).
    // A layered compute draw, for example, binds layers of an already initialised array.
    const flags = this.renderer.properties?.get(target) as { __useDefaultFramebuffer?: boolean } | undefined;
    if (flags?.__useDefaultFramebuffer !== undefined) return;
    const ref = new WeakRef(target);
    this.byTarget.set(target, ref);
    this.held.add(ref);
    target.addEventListener('dispose', this.forget);
  }

  private readonly forget = ({ target }: { target: Target }): void => {
    const ref = this.byTarget.get(target);
    if (ref) this.held.delete(ref);
    this.byTarget.delete(target);
    target.removeEventListener('dispose', this.forget);
  };

  snapshot(): TargetMemory {
    const live: Target[] = [];
    for (const ref of this.held) {
      const target = ref.deref();
      if (target) live.push(target);
      else this.held.delete(ref);
    }
    const { capabilities, extensions, properties } = this.renderer;
    return targetMemory(live, capabilities?.maxSamples ?? 0, {
      norm16:
        live.some((target) => target.textures.some((texture) => texture.normalized)) &&
        extensions?.has('EXT_texture_norm16'),
      rendersToTexture: (target) => {
        if (!extensions?.has('WEBGL_multisampled_render_to_texture')) return false;
        const flags = properties.get(target) as { __useRenderToTexture?: boolean };
        return flags.__useRenderToTexture !== false;
      },
    });
  }

  stop(): void {
    this.hooks.stop();
    for (const ref of this.held) ref.deref()?.removeEventListener('dispose', this.forget);
    this.held.clear();
  }
}
