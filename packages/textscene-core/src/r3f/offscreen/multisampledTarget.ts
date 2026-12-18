import { useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { msaaSampleCount, supportedSampleCount } from '../../godot/rendering/msaa';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import { perObject } from '@textscene/utils/perObject';

import { colourStorage, depthStorage } from './targetStorage';

/**
 * The target `create` builds, multisampled at the count the device draws for `mode` on that target's
 * storage. `create` is stable while the target stays valid. The hook owns the target and disposes it.
 */
export function useMultisampledTarget<Target extends THREE.WebGLRenderTarget>(
  mode: number,
  create: () => Target
): Target {
  const gl = useThree((state) => state.gl);
  const target = useMemo(() => {
    const built = create();
    const colour = colourStorage(
      built.texture,
      built.texture.normalized && gl.extensions.has('EXT_texture_norm16')
    );
    if (!colour) throw new Error(`unknown target format ${built.texture.format}, type ${built.texture.type}`);
    built.samples = deviceSampleCount(gl, mode, colour, depthStorage(built));
    return built;
  }, [gl, mode, create]);
  useDisposeOnRelease(target);
  return target;
}

/** Written only by `sharedSampleCounts`, per storage pair. A context's counts hold for its life. */
const sharedCountsOf = perObject<WebGL2RenderingContext, Map<string, readonly number[]>>(() => new Map());

/** 0, one sample per pixel, where the context lists no counts: WebGL 1 has no multisampled target. */
function deviceSampleCount(
  gl: THREE.WebGLRenderer,
  mode: number,
  colour: string,
  depth: THREE.PixelFormatGPU
): number {
  const requested = msaaSampleCount(mode);
  const context = gl.getContext();
  if (requested === 0 || !('getInternalformatParameter' in context)) return 0;
  return supportedSampleCount(requested, sharedSampleCounts(context, colour, depth));
}

/** The counts colour and depth both support, as Godot keeps (`rendering_device_driver_vulkan.cpp:1999`). */
function sharedSampleCounts(
  context: WebGL2RenderingContext,
  colour: string,
  depth: THREE.PixelFormatGPU
): readonly number[] {
  const perStorage = sharedCountsOf(context);
  const key = `${colour} ${depth}`;
  const cached = perStorage.get(key);
  if (cached) return cached;
  const formatOf = (storage: string) => (context as unknown as Record<string, GLenum>)[storage]!;
  const depthCounts = new Set(renderbufferSampleCounts(context, formatOf(depth)));
  const shared = renderbufferSampleCounts(context, formatOf(colour)).filter((count) =>
    depthCounts.has(count)
  );
  // A lost context lists no counts, and would keep MSAA off after the browser restores it.
  if (!context.isContextLost()) perStorage.set(key, shared);
  return shared;
}

function renderbufferSampleCounts(context: WebGL2RenderingContext, format: GLenum): number[] {
  const counts = context.getInternalformatParameter(
    context.RENDERBUFFER,
    format,
    context.SAMPLES
  ) as Int32Array | null;
  return Array.from(counts ?? []);
}
