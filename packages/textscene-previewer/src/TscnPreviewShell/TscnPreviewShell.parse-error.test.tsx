/**
 * With a parse error in the banner, the tree pane shows a message that points
 * at the banner, not its "Loading scene…" state, which looks like a hang.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { openScene } from '@textscene/renderer';
import { TscnPreviewShell } from './TscnPreviewShell';

vi.mock('@textscene/renderer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@textscene/renderer')>()),
  TscnCanvas: () => <div data-testid="canvas-stub" />,
}));

import { TextShell } from './TscnPreviewShell.testkit';

// The lenient parser extracts no node from this body, which takes the
// "Parser could not extract any nodes from the content" error path.
const MALFORMED_TSCN = '[this is { not valid tscn at all';
const GOOD_TSCN = '[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n';

describe('<TextShell> parse-error empty state (WI-UX-4 / Gap 7)', () => {
  it('shows the parse-error banner', () => {
    render(<TextShell panelId="parse-err" content={MALFORMED_TSCN} />);
    const banner = screen.getByRole('alert');
    expect(banner.textContent).toMatch(/Parse error|Parser could not extract/i);
  });

  it('does not render the "Loading scene…" tree-pane empty state when there is a parse error', () => {
    render(<TextShell panelId="parse-err" content={MALFORMED_TSCN} />);
    expect(screen.queryByText(/Loading scene/i)).toBeNull();
  });

  it('renders the dedicated empty-state copy pointing at the banner', () => {
    render(<TextShell panelId="parse-err" content={MALFORMED_TSCN} />);
    expect(screen.getByText(/No scene loaded/i)).toBeTruthy();
    expect(screen.getByText(/fix the parse error/i)).toBeTruthy();
  });

  it('mounts no view for a first text that does not parse, since the view throws on it', () => {
    render(<TextShell panelId="parse-err" content={MALFORMED_TSCN} />);
    expect(screen.queryByTestId('canvas-stub')).toBeNull();
  });

  it('keeps the view through a text that does not parse after one that does, so the camera holds', () => {
    const scene = openScene({ source: GOOD_TSCN, provider: { loadResource: async () => null } });
    render(<TscnPreviewShell panelId="parse-err" scene={scene} />);
    const view = screen.getByTestId('canvas-stub');

    act(() => scene.setSource(MALFORMED_TSCN));
    act(() => scene.setSource(GOOD_TSCN));

    expect(screen.getByTestId('canvas-stub')).toBe(view);
  });
});
