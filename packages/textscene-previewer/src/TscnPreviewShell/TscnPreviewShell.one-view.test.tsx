import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { openScene } from '@textscene/renderer';

// happy-dom has no WebGL. The stub shows which view mounts, in which mode, and whether it got a scene.
vi.mock('@textscene/renderer', async (importOriginal) => {
  const original = await importOriginal<typeof import('@textscene/renderer')>();
  return {
    ...original,
    openScene: vi.fn(original.openScene),
    TscnCanvas: ({ mode, scene }: { mode?: string; scene?: unknown }) => (
      <div data-testid="view" data-mode={mode ?? '3D'} data-has-scene={String(scene !== undefined)} />
    ),
  };
});

import { TextShell } from './TscnPreviewShell.testkit';

const SCENE = `[gd_scene format=3]

[node name="Root" type="Node"]
`;

const views = () => screen.queryAllByTestId('view');

describe('<TextShell> one view for every mode', () => {
  it.each(['2D', '3D', 'in-game'] as const)('mounts one view in the %s mode', async (mode) => {
    render(<TextShell panelId={`one-${mode}`} content={SCENE} initialViewportMode={mode} />);
    await screen.findAllByText('Root');
    expect(views().map((view) => view.dataset.mode)).toEqual([mode]);
  });

  it('hands the view the shell’s scene', async () => {
    render(<TextShell panelId="one-scene" content={SCENE} initialViewportMode="2D" />);
    await screen.findAllByText('Root');
    expect(views()[0]?.dataset.hasScene).toBe('true');
  });

  it('opens no second scene in the 2D mode', async () => {
    vi.mocked(openScene).mockClear();
    render(<TextShell panelId="one-open" content={SCENE} initialViewportMode="2D" />);
    await screen.findAllByText('Root');
    expect(openScene).toHaveBeenCalledTimes(1);
  });
});
