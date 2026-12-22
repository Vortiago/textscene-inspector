import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import '../nodes/index';
import { useNoComponentReport } from './useNoComponentReport';
import { ViewStatusProvider } from './ViewStatusContext';
import { createViewStatusStore, type ViewStatusStore } from './viewStatus';

function Reporter({ path, type }: { path: string; type: string }) {
  useNoComponentReport(path, type);
  return null;
}

const hasNoComponentAt = (store: ViewStatusStore, path: string) =>
  store.status().undrawn.find((node) => node.path === `/root/${path}`)?.hasNoComponent ?? false;

describe('useNoComponentReport', () => {
  it.each([
    ['no registered', 'TotallyUnknownType'],
    ['a pending', 'LightmapProbe'],
  ])('reports a node of %s type', (_, type) => {
    const store = createViewStatusStore();
    render(
      <ViewStatusProvider store={store}>
        <Reporter path="Main/Mystery" type={type} />
      </ViewStatusProvider>
    );
    expect(hasNoComponentAt(store, 'Main/Mystery')).toBe(true);
  });

  it.each([
    ['a drawn', 'MeshInstance3D'],
    ['a transform-only', 'Timer'],
  ])('reports nothing for a node of %s type', (_, type) => {
    const store = createViewStatusStore();
    render(
      <ViewStatusProvider store={store}>
        <Reporter path="Main/Box" type={type} />
      </ViewStatusProvider>
    );
    expect(store.status().undrawn).toEqual([]);
  });

  it('ends the report once the node leaves the view', () => {
    const store = createViewStatusStore();
    const view = (isHeld: boolean) => (
      <ViewStatusProvider store={store}>
        {isHeld && <Reporter path="Main/Mystery" type="TotallyUnknownType" />}
      </ViewStatusProvider>
    );
    const { rerender } = render(view(true));
    rerender(view(false));
    expect(store.status().undrawn).toEqual([]);
  });
});
