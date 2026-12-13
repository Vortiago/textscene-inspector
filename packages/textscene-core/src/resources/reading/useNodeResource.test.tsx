/**
 * The hook host passes the host conformance suite: a component that reads its node's property
 * through `useNodeResource`, under a real loader over a map of files.
 */

import { describe, expect, it } from 'vitest';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { SceneResourcesProvider, type SceneResources } from '../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../ResourceLoaderContext';
import { createPendingProbe } from '../testing/pendingProbe';
import { ResourceLoader } from '../ResourceLoader';
import type { Read, ResourceKind, ResourceSnapshot } from './read';
import { namedKind, resourceFile, type Named } from './reading.testkit';
import { projectFileReference } from './scopedReference';
import { busServing } from '../testing/servingFileBus';
import { describeSnapshotHost, type SnapshotHostHarness } from './snapshotHost.testkit';
import { useNodeResource, useSnapshotHost } from './useNodeResource';

interface ReaderProps {
  readonly reference: string;
  readonly kind: ResourceKind<Named>;
  readonly onRender: (read: Read<Named>) => void;
}

function Reader({ reference, kind, onRender }: ReaderProps) {
  onRender(useNodeResource(reference, kind));
  return null;
}

/** Enough timer ticks for a file read through the bus, and the render it starts, to finish. */
const SETTLE_TICKS = 5;

function hookHost(loader: ResourceLoader): SnapshotHostHarness {
  const runs: Read<Named>[] = [];
  const { Probe, pending } = createPendingProbe();
  const onRender = (read: Read<Named>) => runs.push(read);
  const tree = (reference: string, scene: SceneResources, kind: ResourceKind<Named>) => (
    <ResourceLoaderProvider loader={loader}>
      <Probe />
      <SceneResourcesProvider {...scene}>
        <Reader reference={reference} kind={kind} onRender={onRender} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  let rendered: ReturnType<typeof render> | null = null;
  return {
    run(reference, scene, kind) {
      act(() => {
        if (rendered) rendered.rerender(tree(reference, scene, kind));
        else rendered = render(tree(reference, scene, kind));
      });
    },
    runs: () => runs,
    pending,
    async settle() {
      for (let tick = 0; tick < SETTLE_TICKS; tick++) {
        await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
      }
    },
  };
}

describeSnapshotHost('the hook host', hookHost);

describe('useSnapshotHost', () => {
  const path = 'res://style.tres';
  function host(files: Record<string, string>) {
    const { bus, provider, loads } = busServing(files);
    const loader = new ResourceLoader(bus);
    loader.setProvider(provider);
    const { kind } = namedKind();
    const read = (snapshot: ResourceSnapshot) => snapshot.read(projectFileReference(path), kind);
    const hook = renderHook((isEnabled) => useSnapshotHost(read, isEnabled), {
      initialProps: false,
      wrapper: ({ children }) => <ResourceLoaderProvider loader={loader}>{children}</ResourceLoaderProvider>,
    });
    return { ...hook, loads, loader };
  }

  it('waits for enablement before asking the loader for a file', async () => {
    const { result, rerender, loads } = host({ [path]: resourceFile('resource_name = "blue"') });
    expect(loads).toEqual([]);
    expect(result.current.status).toBe('unavailable');
    rerender(true);
    await waitFor(() => expect(result.current.value?.name).toBe('blue'));
    expect(loads).toEqual([path]);
  });

  it('reports a missing file when enabled', async () => {
    const { result, rerender, loads } = host({});
    rerender(true);
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    expect(loads).toEqual([path]);
  });

  it('drops its loaded value when disabled and ignores an edit', async () => {
    const { result, rerender, loader, loads } = host({ [path]: resourceFile('resource_name = "blue"') });
    rerender(true);
    await waitFor(() => expect(result.current.value?.name).toBe('blue'));
    rerender(false);
    const current = result.current;
    expect(current.status).toBe('unavailable');
    act(() => loader.provideFile(path));
    expect(result.current).toBe(current);
    expect(loads).toEqual([path]);
  });
});
