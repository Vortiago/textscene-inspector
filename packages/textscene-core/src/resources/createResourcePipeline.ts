/**
 * Wire a host `ResourceProvider` into the resource pipeline: a `FileEventBus` over the
 * provider, a `ResourceLoader` over the bus, then `loader.setProvider(provider)`. The
 * order is an invariant, owned here so every host builds the same pipeline. A host
 * that can start a job worker passes `createWorker` (ADR-0042).
 */
import { FileEventBus } from './FileEventBus';
import { ResourceLoader, type ResourceLoaderOptions } from './ResourceLoader';
import type { ResourceProvider } from './ResourceProvider';

export interface ResourcePipeline<P extends ResourceProvider = ResourceProvider> {
  /** The host provider, returned with its concrete type preserved. */
  provider: P;
  loader: ResourceLoader;
  /** The first hold watches the provider and the last gives up its worker lease. */
  hold(): () => void;
  /** Keeps the loader's files in step with the provider's, with no job worker: a render worker draws. */
  follow(): () => void;
}

export function createResourcePipeline<P extends ResourceProvider>(
  provider: P,
  options: ResourceLoaderOptions = {}
): ResourcePipeline<P> {
  const bus = new FileEventBus(provider);
  const loader = new ResourceLoader(bus, options);
  loader.setProvider(provider);
  loader.jobRunner.release();
  let followers = 0;
  let unwatch: (() => void) | undefined;
  let holders = 0;
  const follow = () => {
    if (followers++ === 0) unwatch = provider.watch?.((path) => loader.provideFile(path));
    return once(() => {
      if (--followers === 0) unwatch?.();
    });
  };
  return {
    provider,
    loader,
    follow,
    hold() {
      const stopFollowing = follow();
      if (holders++ === 0) loader.jobRunner.retain();
      return once(() => {
        stopFollowing();
        if (--holders === 0) loader.jobRunner.release();
      });
    },
  };
}

/** A release that runs at most once, as a StrictMode cleanup can run twice. */
function once(release: () => void): () => void {
  let isHeld = true;
  return () => {
    if (!isHeld) return;
    isHeld = false;
    release();
  };
}
