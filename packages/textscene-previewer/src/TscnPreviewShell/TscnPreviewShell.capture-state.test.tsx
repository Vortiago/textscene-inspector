import { useEffect, useImperativeHandle, useMemo, type Ref } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CanvasView, Scene, ViewStatus } from '@textscene/renderer';
import { CONTROLS_HELP } from '../ViewportControlsHelp/controlsHelp.testkit';
import { EMPTY_VIEW_STATUS } from '../testing/viewStatus.testkit';
import type { PreviewCaptureState } from './previewCaptureState';
import { SCENE_LOAD_STATUS_TESTID, TEXTURE_WORK_STATUS_TESTID } from './statusTestIds';

type PendingWork = ViewStatus['pending'];

const SETTLED: NonNullable<ViewStatus['settled']> = { scriptedNodeCount: 0, hasCurrentCamera: false };
const NO_WORK: PendingWork = { resources: 0, textures: 0, fonts: 0, modules: 0 };

/** One mounted view, as a test drives it: it settles only when the test says so. */
interface StubView {
  readonly mode: string;
  readonly image: Blob;
  /** Reports the status of a frame that waits on `work`, and settles where `work` is none. */
  draw(work: Partial<PendingWork>): void;
  settle(): void;
  fail(error: Error): void;
}

/** Written by each stub view as it mounts, and cleared by `arrangeViews`. */
const views: StubView[] = [];
/** The error the next stub view throws as it renders, as a canvas with no WebGL context does. */
let renderError: Error | null = null;

function arrangeViews(error: Error | null = null): void {
  views.length = 0;
  renderError = error;
}

function latestView(): StubView {
  const view = views[views.length - 1];
  if (!view) throw new Error('expected a mounted view, got none');
  return view;
}

/** Draws one frame of the latest view, which waits on `work`, as a canvas reports a file it still loads. */
function drawFrame(work: Partial<PendingWork>): void {
  latestView().draw(work);
}

// happy-dom has no WebGL, so the view is a stub that reports status and answers as the test drives it.
vi.mock('@textscene/renderer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@textscene/renderer')>()),
  TscnCanvas: (props: StubProps) => <StubCanvas {...props} />,
}));

interface StubProps {
  scene: Scene;
  mode?: string;
  show?: unknown;
  quality?: unknown;
  onStatusChange?: (status: ViewStatus) => void;
  ref?: Ref<CanvasView>;
}

function StubCanvas({ scene, mode = '3D', show, quality, onStatusChange, ref }: StubProps) {
  const stub = useMemo(() => createStubView(mode), [mode]);
  stub.onStatusChange = onStatusChange;
  // A scene or setting change leaves the view unsettled until its next frame, as the real view reports.
  useEffect(() => scene.subscribe(stub.leaveSettled), [scene, stub]);
  useEffect(() => stub.leaveSettled(), [show, quality, stub]);
  useImperativeHandle(ref, () => stub.answers, [stub]);
  if (renderError) throw renderError;
  return <div data-testid="canvas-stub" />;
}

/** A read of `settled` answers once a frame settles, as a real view's does, or rejects once failed. */
function createStubView(mode: string) {
  const waits: { resolve: (settled: typeof SETTLED) => void; reject: (error: Error) => void }[] = [];
  let status: ViewStatus = EMPTY_VIEW_STATUS;
  let failure: Error | null = null;
  const report = (next: ViewStatus) => {
    status = next;
    stub.onStatusChange?.(status);
  };
  const stub = {
    onStatusChange: undefined as ((status: ViewStatus) => void) | undefined,
    leaveSettled() {
      if (status.settled) report({ ...status, settled: null });
    },
    answers: {
      get settled() {
        if (failure) return Promise.reject(failure);
        if (status.settled) return Promise.resolve(status.settled);
        return new Promise<typeof SETTLED>((resolve, reject) => waits.push({ resolve, reject }));
      },
      captureImage: () => Promise.resolve(view.image),
      status: () => status,
      editorCamera: null,
      controlsHelp: CONTROLS_HELP,
    } as CanvasView,
  };
  const view: StubView = {
    mode,
    image: new Blob([mode]),
    draw(work) {
      const pending = { ...NO_WORK, ...work };
      const hasWork = Object.values(pending).some((count) => count > 0);
      report({ ...EMPTY_VIEW_STATUS, pending, settled: hasWork ? null : SETTLED });
    },
    settle() {
      view.draw(NO_WORK);
      waits.splice(0).forEach((wait) => wait.resolve(SETTLED));
    },
    fail(error) {
      failure = error;
      view.draw(NO_WORK);
      waits.splice(0).forEach((wait) => wait.reject(error));
    },
  };
  views.push(view);
  return stub;
}

import { TextShell } from './TscnPreviewShell.testkit';

const SCENE_3D = `[gd_scene format=3]

[node name="Root" type="Node3D"]
`;

const OTHER_SCENE_3D = `[gd_scene format=3]

[node name="Other" type="Node3D"]
`;

interface RenderedShell {
  readonly states: PreviewCaptureState[];
  readonly showScene: (content: string) => void;
  readonly unmount: () => void;
}

function renderShell(content = SCENE_3D): RenderedShell {
  const states: PreviewCaptureState[] = [];
  const shellWith = (content: string) => (
    <TextShell
      panelId="capture"
      content={content}
      initialViewportMode="3D"
      onCaptureStateChange={(state) => states.push(state)}
    />
  );
  const { rerender, unmount } = render(shellWith(content));
  return { states, showScene: (content) => rerender(shellWith(content)), unmount };
}

function latest(states: PreviewCaptureState[]): PreviewCaptureState | undefined {
  return states[states.length - 1];
}

/** A capture waits for the view to settle again, as a host's request may follow a change. */
async function expectCapture(state: PreviewCaptureState | undefined, view: StubView): Promise<void> {
  if (state?.status !== 'ready') throw new Error(`expected a ready state, got ${state?.status}`);
  const image = state.capture();
  view.settle();
  await expect(image).resolves.toBe(view.image);
}

/** After the scene's own tree work, which a handle read starts and which moves its revision. */
async function settleLatestView(): Promise<void> {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  await act(async () => latestView().settle());
}

describe('<TextShell> capture state', () => {
  it('reports pending until the view settles', () => {
    arrangeViews();

    const { states } = renderShell();

    expect(latest(states)).toEqual({ status: 'pending' });
  });

  it('reports ready once the view settles, and its capture gives the view image', async () => {
    arrangeViews();
    const { states } = renderShell();

    await settleLatestView();
    const state = latest(states);

    expect(state?.status).toBe('ready');
    await expectCapture(state, latestView());
  });

  it('reports the renderer error when the canvas cannot create a WebGL context', () => {
    arrangeViews(new Error('THREE.WebGLRenderer: Error creating WebGL context.'));
    // The boundary logs the caught error, which is the case under test.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { states } = renderShell();
    consoleError.mockRestore();

    expect(latest(states)).toEqual({
      status: 'unavailable',
      reason: 'The viewport crashed: THREE.WebGLRenderer: Error creating WebGL context.',
    });
  });

  it('reports why the view will never settle', async () => {
    arrangeViews();
    const { states } = renderShell();

    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    await act(async () => latestView().fail(new Error('Node not found: "Rig/Gone"')));

    expect(latest(states)).toEqual({ status: 'unavailable', reason: 'Node not found: "Rig/Gone"' });
  });

  it('captures the 2D view once the 2D view settles', async () => {
    arrangeViews();
    const { states } = renderShell();
    await settleLatestView();

    await userEvent.click(screen.getByRole('button', { name: '2D' }));
    expect(latest(states)).toEqual({ status: 'pending' });
    expect(screen.queryByText('Updating preview…')).toBeNull();
    await settleLatestView();
    const state = latest(states);

    expect(latestView().mode).toBe('2D');
    await expectCapture(state, latestView());
  });

  it.each([
    ['a resource', 'resources'],
    ['a texture', 'textures'],
    ['a font', 'fonts'],
  ] as const)('reports pending while the settled view loads %s, and ready once it lands', async (_, kind) => {
    arrangeViews();
    const { states } = renderShell();
    await settleLatestView();

    act(() => drawFrame({ [kind]: 1 }));
    expect(latest(states)).toEqual({ status: 'pending' });
    act(() => drawFrame(NO_WORK));
    await settleLatestView();

    await expectCapture(latest(states), latestView());
  });

  it('reports pending again for a load that starts and ends before the shell renders', async () => {
    arrangeViews();
    const { states } = renderShell();
    act(() => drawFrame(NO_WORK));
    await settleLatestView();
    const readyCount = states.length;

    act(() => {
      drawFrame({ resources: 1 });
      drawFrame(NO_WORK);
    });

    expect(states.slice(readyCount)).toEqual([{ status: 'pending' }]);
    await settleLatestView();
    await expectCapture(latest(states), latestView());
  });

  it('reports pending as the shell unmounts', async () => {
    arrangeViews();
    const { states, unmount } = renderShell();
    await settleLatestView();

    await act(async () => unmount());

    expect(latest(states)).toEqual({ status: 'pending' });
  });

  it('reports pending after a scene change until the view settles on it', async () => {
    arrangeViews();
    const { states, showScene } = renderShell();
    await settleLatestView();
    expect(latest(states)?.status).toBe('ready');

    await act(async () => showScene(OTHER_SCENE_3D));

    expect(latest(states)).toEqual({ status: 'pending' });
  });

  it('reports pending before the host has sent a scene, so a capture never shows an empty view', async () => {
    arrangeViews();
    const { states } = renderShell('');

    await settleLatestView();

    expect(latest(states)).toEqual({ status: 'pending' });
  });
});

describe('<TextShell> scene load status', () => {
  const sceneLoadStatus = () => screen.queryByTestId(SCENE_LOAD_STATUS_TESTID);
  const updateBadge = () => screen.queryByText('Updating preview…');

  it('shows "Loading scene…" in the top bar until the view settles', async () => {
    arrangeViews();
    renderShell();
    const status = sceneLoadStatus();
    expect(status?.textContent).toBe('Loading scene…');
    expect(status?.closest('header')).not.toBeNull();
    expect(updateBadge()).toBeNull();

    await settleLatestView();

    expect(sceneLoadStatus()).toBeNull();
  });

  it('keeps one corner indicator across edits until the latest text settles', async () => {
    arrangeViews();
    const { showScene } = renderShell();
    await settleLatestView();
    const canvas = screen.getByTestId('canvas-stub');

    await act(async () => showScene(OTHER_SCENE_3D));

    expect(sceneLoadStatus()).not.toBeNull();
    const badge = screen.getByText('Updating preview…');
    expect(badge.closest('main')).not.toBeNull();
    expect(screen.queryByTestId('loading-screen')).toBeNull();
    act(() => drawFrame({ textures: 1 }));
    await act(async () => showScene(SCENE_3D));
    expect(updateBadge()).toBe(badge);
    expect(screen.getByTestId('canvas-stub')).toBe(canvas);

    await settleLatestView();
    expect(updateBadge()).toBeNull();
  });

  it('shows the corner indicator until a Display change draws', async () => {
    arrangeViews();
    renderShell();
    await settleLatestView();

    await userEvent.click(screen.getByTestId('display-menu-button'));
    await userEvent.click(screen.getByTestId('display-toggle-Collisions'));

    expect(updateBadge()).not.toBeNull();
    await settleLatestView();
    expect(updateBadge()).toBeNull();
  });

  it('shows no corner indicator while the view settles with the Display settings it last drew', async () => {
    arrangeViews();
    renderShell();
    await settleLatestView();

    act(() => drawFrame({ textures: 1 }));

    expect(updateBadge()).toBeNull();
  });

  it('clears the corner indicator when an edit fails', async () => {
    arrangeViews();
    const { showScene } = renderShell();
    await settleLatestView();
    await act(async () => showScene(OTHER_SCENE_3D));
    expect(updateBadge()).not.toBeNull();

    await act(async () => latestView().fail(new Error('Missing node')));

    expect(updateBadge()).toBeNull();
  });

  it('leaves a parse error visible without a pending update', async () => {
    arrangeViews();
    const { showScene } = renderShell();
    await settleLatestView();
    await act(async () => showScene(OTHER_SCENE_3D));
    expect(updateBadge()).not.toBeNull();

    await act(async () => showScene('[invalid scene'));

    expect(screen.getByRole('alert').textContent).toContain('Parse error');
    expect(updateBadge()).toBeNull();
  });

  it('shows "Loading scene…" again while the settled view loads a font, and leaves once it lands', async () => {
    arrangeViews();
    renderShell();
    await settleLatestView();

    act(() => drawFrame({ fonts: 1 }));
    expect(sceneLoadStatus()?.textContent).toBe('Loading scene…');
    expect(updateBadge()).toBeNull();
    act(() => drawFrame(NO_WORK));
    await settleLatestView();

    expect(sceneLoadStatus()).toBeNull();
  });

  it('gives way to the texture work status, so one status shows at a time (edge case)', async () => {
    arrangeViews();
    renderShell();
    act(() => drawFrame({ textures: 1 }));
    expect(sceneLoadStatus()).toBeNull();
    expect(screen.queryByTestId(TEXTURE_WORK_STATUS_TESTID)).not.toBeNull();
  });

  it('is absent when the viewport crashed, which loads nothing (error case)', () => {
    arrangeViews(new Error('no WebGL'));
    // The boundary logs the caught error, which is the case under test.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderShell();
    consoleError.mockRestore();

    expect(sceneLoadStatus()).toBeNull();
  });

  it('is absent before the host has sent a scene (edge case)', () => {
    arrangeViews();
    renderShell('');

    expect(sceneLoadStatus()).toBeNull();
  });
});
