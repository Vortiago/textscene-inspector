import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import type { ViewportMode, ViewStatus } from '@textscene/renderer';
import { EMPTY_VIEW_STATUS } from '../testing/viewStatus.testkit';

/** Written by each test before it renders: the status the stub view reports as it mounts. */
let reported: ViewStatus = EMPTY_VIEW_STATUS;
/** Written by the stub view as it mounts: a report of a later status. */
let report: (status: ViewStatus) => void = () => {};

// happy-dom has no WebGL. The notes sit beside the view, so the view is a stub that reports a status.
vi.mock('@textscene/renderer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@textscene/renderer')>()),
  TscnCanvas: ({ onStatusChange }: { onStatusChange?: (status: ViewStatus) => void }) => {
    useEffect(() => {
      report = (status) => onStatusChange?.(status);
      report(reported);
    }, [onStatusChange]);
    return <div data-testid="view" />;
  },
}));

import { TextShell } from './TscnPreviewShell.testkit';

const NO_CAMERA_3D = `[gd_scene format=3]

[node name="Main" type="Node3D"]

[node name="Box" type="MeshInstance3D" parent="."]
`;

const CURRENT_CAMERA_3D = `[gd_scene format=3]

[node name="Main" type="Node3D"]

[node name="Camera" type="Camera3D" parent="."]
`;

const SPRITE_2D = `[gd_scene format=3]

[node name="Main" type="Node2D"]

[node name="Sprite" type="Sprite2D" parent="."]
`;

const SUBVIEWPORT_3D = `[gd_scene format=3]

[node name="Main" type="Control"]

[node name="View" type="SubViewport" parent="."]

[node name="Box" type="MeshInstance3D" parent="View"]
`;

const settledWith = (scriptedNodeCount: number): ViewStatus => ({
  ...EMPTY_VIEW_STATUS,
  settled: { scriptedNodeCount, hasCurrentCamera: false },
});

async function openIn(mode: ViewportMode, content: string, status: ViewStatus = settledWith(0)) {
  reported = status;
  render(<TextShell panelId={`notes-${mode}`} content={content} initialViewportMode={mode} />);
  await screen.findAllByText('Main');
}

const notes = () => screen.queryAllByTestId('game-start-note').map((note) => note.textContent);

/** A macrotask, after which every node read the notes start has landed. */
const settleReads = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

describe('<TextShell> In-game notes', () => {
  it('says that scripts do not run, with the count the view settled on', async () => {
    await openIn('in-game', SPRITE_2D, settledWith(2));
    expect(notes()).toEqual(['Scripts do not run: 2 nodes hold a script.']);
  });

  it('names one node in the singular', async () => {
    await openIn('in-game', SPRITE_2D, settledWith(1));
    expect(notes()).toEqual(['Scripts do not run: 1 node holds a script.']);
  });

  it('shows no scripts note for a view that settled on no script', async () => {
    await openIn('in-game', SPRITE_2D);
    expect(notes()).toEqual([]);
  });

  it('keeps the scripts note while the view settles again after an edit', async () => {
    await openIn('in-game', SPRITE_2D, settledWith(2));
    act(() => report(EMPTY_VIEW_STATUS));
    expect(notes()).toEqual(['Scripts do not run: 2 nodes hold a script.']);
  });

  it('says that no camera is current for a 3D scene with no Camera3D', async () => {
    await openIn('in-game', NO_CAMERA_3D);
    await settleReads();
    expect(notes()).toEqual(['No Camera3D is current, so the 3D world does not draw.']);
  });

  it('shows no camera note for a 3D scene whose Camera3D is current', async () => {
    await openIn('in-game', CURRENT_CAMERA_3D);
    await settleReads();
    expect(notes()).toEqual([]);
  });

  it('shows no note in the editor’s 3D view, which draws through the editor camera', async () => {
    await openIn('3D', NO_CAMERA_3D, settledWith(2));
    await settleReads();
    expect(notes()).toEqual([]);
  });

  it('needs no root camera for 3D content inside a SubViewport', async () => {
    await openIn('in-game', SUBVIEWPORT_3D);
    await settleReads();
    expect(notes()).toEqual([]);
  });
});
