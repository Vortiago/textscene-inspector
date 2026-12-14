import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';

import type { ViewStatus } from '@textscene/renderer';

/** The shell's `onStatusChange`, which the stub view hands the test. Written as the stub renders. */
let reportStatus: ((status: ViewStatus) => void) | undefined;

vi.mock('@textscene/renderer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@textscene/renderer')>()),
  TscnCanvas: ({ onStatusChange }: { onStatusChange?: (status: ViewStatus) => void }) => {
    reportStatus = onStatusChange;
    return <div data-testid="canvas-stub" />;
  },
}));

import { TextShell } from './TscnPreviewShell.testkit';

const SPLASH = {
  color: { r: 0, g: 0.5, b: 1, a: 1 },
  image: null,
  stretchMode: 'KEEP',
  usesFilter: true,
} as const;

function status(loadMs: number | null): ViewStatus {
  return {
    settled: null,
    pending: { resources: 0, textures: 0, fonts: 0, modules: 0 },
    frame: null,
    loadMs,
    loading: loadMs === null ? { splash: SPLASH } : null,
    undrawn: [],
    isSoftwareRendering: false,
    freelook: null,
  };
}

const SCENE = `[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n`;

describe('<TextShell> loading screen', () => {
  it('covers the viewport in the splash colour until the first whole frame', () => {
    render(<TextShell panelId="loading-screen" content={SCENE} sceneFile="res://studio/stage.tscn" />);
    act(() => reportStatus!(status(null)));

    const screenOverlay = screen.getByTestId('loading-screen');
    expect(screenOverlay.closest('main')).not.toBeNull();
    expect(screenOverlay.style.backgroundColor).toBe('rgba(0, 128, 255, 1)');
    expect(screenOverlay.textContent).toContain('stage.tscn');

    act(() => reportStatus!(status(120)));
    expect(screen.queryByTestId('loading-screen')).toBeNull();
  });
});
