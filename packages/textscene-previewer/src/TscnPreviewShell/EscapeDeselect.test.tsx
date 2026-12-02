/**
 * A global Escape clears the selection in 2D and 3D, except while the user
 * types in an input or the web app's Source pane (ADR-0020).
 */
import { describe, expect, it } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { openScene } from '#core/scene/openScene';
import { useSelectPath, useSelectedPath } from './previewSelection';
import { PanelProviders } from './previewPanels.testkit';
import { ViewportControlsHelp } from '../ViewportControlsHelp/ViewportControlsHelp';
import { EDITOR_CONTROLS_HELP } from '#core/r3f/editorView/controlsHelp';
import { EscapeDeselect } from './EscapeDeselect';

function Harness() {
  const selectPath = useSelectPath();
  const selectedNodePath = useSelectedPath();
  return (
    <div>
      <span data-testid="selected">{selectedNodePath ?? '(none)'}</span>
      <button type="button" onClick={() => selectPath('Root/Cube')}>
        select
      </button>
      <input data-testid="text-input" />
      <EscapeDeselect />
    </div>
  );
}

const CUBE_SCENE = `[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="Cube" type="MeshInstance3D" parent="."]
`;

function Shell({ children }: { children: ReactNode }) {
  const [scene] = useState(() =>
    openScene({ source: CUBE_SCENE, provider: { loadResource: async () => null } })
  );
  return <PanelProviders scene={scene}>{children}</PanelProviders>;
}

function renderHarness() {
  return render(
    <Shell>
      <Harness />
    </Shell>
  );
}

describe('<EscapeDeselect> (#224)', () => {
  it('clears the selection on Escape', () => {
    const { getByText, getByTestId } = renderHarness();
    act(() => fireEvent.click(getByText('select')));
    expect(getByTestId('selected').textContent).toBe('Root/Cube');

    act(() => fireEvent.keyDown(globalThis.window, { key: 'Escape' }));
    expect(getByTestId('selected').textContent).toBe('(none)');
  });

  it('does nothing when nothing is selected', () => {
    const { getByTestId } = renderHarness();
    expect(() => act(() => fireEvent.keyDown(globalThis.window, { key: 'Escape' }))).not.toThrow();
    expect(getByTestId('selected').textContent).toBe('(none)');
  });

  it('ignores other keys', () => {
    const { getByText, getByTestId } = renderHarness();
    act(() => fireEvent.click(getByText('select')));
    act(() => fireEvent.keyDown(globalThis.window, { key: 'a' }));
    expect(getByTestId('selected').textContent).toBe('Root/Cube');
  });

  it('does NOT clear selection when Escape fires while a text input has focus', () => {
    const { getByText, getByTestId } = renderHarness();
    act(() => fireEvent.click(getByText('select')));
    const input = getByTestId('text-input');
    act(() => fireEvent.keyDown(input, { key: 'Escape' }));
    expect(getByTestId('selected').textContent).toBe('Root/Cube');
  });

  it('leaves the selection alone when Escape is dismissing a floating panel', () => {
    // Both listen on window, so without arbitration one Escape closes the legend
    // and also clears the selection.
    const { getByText, getByTestId } = render(
      <Shell>
        <Harness />
        <ViewportControlsHelp mode="3D" help={EDITOR_CONTROLS_HELP['3D']} />
      </Shell>
    );
    act(() => fireEvent.click(getByText('select')));
    act(() => fireEvent.click(getByTestId('viewport-controls-hint')));
    expect(getByTestId('viewport-controls-panel')).toBeTruthy();

    act(() => fireEvent.keyDown(globalThis.window, { key: 'Escape' }));
    expect(document.querySelector('[data-testid="viewport-controls-panel"]')).toBeNull();
    expect(getByTestId('selected').textContent).toBe('Root/Cube');

    // With the panel shut, Escape goes back to clearing the selection.
    act(() => fireEvent.keyDown(globalThis.window, { key: 'Escape' }));
    expect(getByTestId('selected').textContent).toBe('(none)');
  });
});
