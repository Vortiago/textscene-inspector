import type { ReactNode } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { createPendingProbe } from '../../resources/testing/pendingProbe';
import { settlePendingLoads } from './settleLoads';

/** @canonical In tests, a mount under a fake loader whose lazy chunks have landed */
export async function renderSettled(children: ReactNode) {
  const probe = createPendingProbe();
  const tree = (
    <ResourceLoaderProvider loader={createFakeResourceLoader().loader}>
      <probe.Probe />
      {children}
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(tree);
  await settlePendingLoads(probe);
  // The test renderer's fiber snapshot takes the commit of a lazy chunk only on a second flush.
  await renderer.update(tree);
  return renderer;
}
