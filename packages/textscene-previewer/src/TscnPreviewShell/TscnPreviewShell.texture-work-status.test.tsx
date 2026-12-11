/**
 * The texture work status sits in the shell's top bar, beside the scene stats,
 * never over the viewport a capture screenshots.
 */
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
import { TEXTURE_WORK_STATUS_TESTID } from './statusTestIds';

function statusBuilding(textures: number): ViewStatus {
  return {
    settled: null,
    pending: { resources: 0, textures, fonts: 0, modules: 0 },
    frame: null,
    loadMs: null,
    loading: null,
    undrawn: [],
    isSoftwareRendering: false,
    freelook: null,
  };
}

const SCENE = `[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n`;

describe('<TextShell> texture work status', () => {
  it('shows the status in the top bar while the view builds a texture', () => {
    render(<TextShell panelId="texture-work" content={SCENE} />);
    act(() => reportStatus!(statusBuilding(1)));

    const status = screen.getByTestId(TEXTURE_WORK_STATUS_TESTID);
    expect(status.closest('header')).not.toBeNull();
    expect(status.closest('main')).toBeNull();

    act(() => reportStatus!(statusBuilding(0)));
    expect(screen.queryByTestId(TEXTURE_WORK_STATUS_TESTID)).toBeNull();
  });
});
