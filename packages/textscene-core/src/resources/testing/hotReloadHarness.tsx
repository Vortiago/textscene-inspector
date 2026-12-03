/**
 * A real `ResourceLoader` over files a test edits, and a probe that shows what a
 * mounted `useResource` consumer holds, for the **Dependency hot-reload** tests.
 * Test-only, like the rest of `testing/`.
 */
import type { ReactNode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { FileEventBus } from '../FileEventBus';
import { ResourceLoader } from '../ResourceLoader';
import { ResourceLoaderProvider } from '../ResourceLoaderContext';
import type { ResourceType } from '../ResourceEventBus';
import { useResource } from '../useResource';
import { EditableProvider } from '@textscene/dev-kit';

export function createHotReloadHarness() {
  const provider = new EditableProvider();
  const fileEventBus = new FileEventBus(provider);
  const loader = new ResourceLoader(fileEventBus);
  loader.setProvider(provider);
  return { provider, fileEventBus, loader };
}

interface ProbeProps<T> {
  path: string;
  type: ResourceType;
  /** What the test compares: a short text drawn from the loaded value. */
  read: (value: T) => string;
}

function Probe<T>({ path, type, read }: ProbeProps<T>) {
  const result = useResource<T>(path, type);
  return (
    <div data-testid="probe">{result.status === 'loaded' ? read(result.value as T) : result.status}</div>
  );
}

/** Mounts one consumer of `path` with `beside` in its view, and returns a reader of what it shows. */
export function mountProbe<T>(
  loader: ResourceLoader,
  props: ProbeProps<T>,
  beside?: ReactNode
): () => string {
  render(
    <ResourceLoaderProvider loader={loader}>
      <Probe {...props} />
      {beside}
    </ResourceLoaderProvider>
  );
  return () => screen.getByTestId('probe').textContent ?? '';
}

export async function expectShown(shown: () => string, expected: string): Promise<void> {
  await waitFor(() => {
    if (shown() !== expected)
      throw new Error(`expected the consumer to show "${expected}", got "${shown()}"`);
  });
}

export function provide(loader: ResourceLoader, path: string): void {
  act(() => loader.provideFile(path));
}
