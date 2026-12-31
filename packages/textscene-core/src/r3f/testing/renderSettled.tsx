import type { ComponentType, ReactNode } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { createPendingProbe } from '../../resources/testing/pendingProbe';
import { settlePendingLoads } from './settleLoads';

type LoaderStack = ComponentType<{ children: ReactNode }>;

const fakeLoaderStack = (): LoaderStack => {
  const { loader } = createFakeResourceLoader();
  return ({ children }) => <ResourceLoaderProvider loader={loader}>{children}</ResourceLoaderProvider>;
};

/** @canonical In tests, a mount under a loader provider, a fake one by default, whose lazy chunks have landed */
export async function renderSettled(children: ReactNode, Stack: LoaderStack = fakeLoaderStack()) {
  const probe = createPendingProbe();
  // The probe counts the loads of the nearest loader provider alone.
  const tree = (
    <Stack>
      <probe.Probe />
      {children}
    </Stack>
  );
  const renderer = await ReactThreeTestRenderer.create(tree);
  await settlePendingLoads(probe);
  // The test renderer's fiber snapshot takes the commit of a lazy chunk only on a second flush.
  await renderer.update(tree);
  return renderer;
}
