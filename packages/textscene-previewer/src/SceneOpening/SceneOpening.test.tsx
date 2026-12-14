import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { variant, type SceneValue, type ViewportMode } from '@textscene/renderer';
import { ViewportModeProvider, useViewportMode } from '../ViewportMode/ViewportModeContext';
import { fakeEditorCameras, type CameraBacking } from '../testing/editorCameras.testkit';
import { useHeardStatus } from '../TscnPreviewShell/previewViewStatus';
import { readEditorPoses, writeEditorPose, type EditorCameraType, type EditorPose } from './editorPoses';
import { SceneOpening } from './SceneOpening';
import { STORE_DELAY_MS } from './useStoredPose';

const LEVEL = 'res://level.tscn';
const MENU = 'res://menu.tscn';
const PROJECT = 'game';
const STORED_LEVEL = { project: PROJECT, rootScenePath: LEVEL };
const LEFT_3D = { projection: 1, distance: 12, transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 2, 9)' };
const LEFT_2D = { zoom: 'Vector2(2, 2)', position: 'Vector2(40, 30)' };
const VIEW_AREA = { width: 800, height: 600 };
/** Longer than the last frame-on-open timer (1100 ms). */
const PAST_LAST_FIT_MS = 2000;

/** A camera that keeps what it is told, and lists each write and call in order. */
function recordingBacking(initial: Record<string, SceneValue>) {
  const values = new Map(Object.entries(initial));
  const writes: string[] = [];
  const backing: CameraBacking = {
    get: (property) => values.get(property) ?? null,
    set(property, value) {
      values.set(property, value);
      writes.push(`${property}=${typeof value === 'object' ? value.text : value}`);
      return true;
    },
    call(method) {
      writes.push(`${method}()`);
      return null;
    },
  };
  return { backing, writes, values };
}

async function mount({
  mode = '3D' as ViewportMode,
  fitOnOpen2D = true,
  is2DBound = true,
  frameOnOpen = false,
  project = PROJECT as string | null,
} = {}) {
  const cameras = fakeEditorCameras();
  const heard = renderHook(useHeardStatus).result.current;
  const camera3D = recordingBacking({
    projection: 0,
    distance: 4,
    transform: variant('Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 4)'),
  });
  const camera2D = recordingBacking({ zoom: variant('Vector2(1, 1)'), position: variant('Vector2(0, 0)') });
  const cameraOf = { Camera3D: camera3D, Camera2D: camera2D };
  cameras.bind('Camera3D', camera3D.backing);
  const bind2D = () => cameras.bind('Camera2D', camera2D.backing);
  if (is2DBound) bind2D();
  let setMode: (mode: ViewportMode) => void = () => {};
  function ModeProbe() {
    setMode = useViewportMode().setMode;
    return null;
  }
  const viewArea = { current: { getBoundingClientRect: () => VIEW_AREA } as HTMLElement };
  // A view answers the camera of the mode it draws, and a new mode gives a new view.
  const viewOf = (drawn: ViewportMode) => ({ editorCamera: cameras.of(drawn) });
  let view = viewOf(mode);
  let openScene = LEVEL;
  const shell = () => (
    <ViewportModeProvider initialMode={mode} initialFrameOnOpen={frameOnOpen}>
      <ModeProbe />
      <SceneOpening
        rootScenePath={openScene}
        project={project}
        hasScene
        view={view}
        viewArea={viewArea}
        fitOnOpen2D={fitOnOpen2D}
        heard={heard}
      />
    </ViewportModeProvider>
  );
  let rerender: (ui: ReturnType<typeof shell>) => void = () => {};
  await act(async () => {
    rerender = render(shell()).rerender;
  });
  return {
    camera3D,
    camera2D,
    bind2D: () => act(async () => void bind2D()),
    open: (rootScenePath: string) =>
      act(async () => {
        openScene = rootScenePath;
        rerender(shell());
      }),
    /** The mode changes first, and the view of the new mode comes a render later, as the real one does. */
    switchTo: async (next: ViewportMode) => {
      await act(async () => setMode(next));
      await act(async () => {
        view = viewOf(next);
        rerender(shell());
      });
    },
    /** A new view of the mode drawn, as a remount of the view gives. */
    replaceView: () =>
      act(async () => {
        view = viewOf(mode);
        rerender(shell());
      }),
    /** A move the user makes through the stage, which tells the camera's observers. */
    move: (type: EditorCameraType, pose: EditorPose) =>
      act(async () => {
        Object.entries(pose).forEach(([member, value]) =>
          cameraOf[type].values.set(member, typeof value === 'string' ? variant(value) : value)
        );
        cameras.moved(type);
      }),
    wait: (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms))),
  };
}

beforeEach(() => {
  // Cleanup of the previous view can flush a pending pose after its last assertion.
  window.localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

describe('SceneOpening', () => {
  // editor_node.cpp:4816. A reset first puts back the clip planes a framing of the last scene narrowed.
  it('opens a scene at the 3D pose it was left at', async () => {
    writeEditorPose(STORED_LEVEL, 'Camera3D', LEFT_3D);

    const { camera3D } = await mount();

    expect(camera3D.writes).toEqual([
      'reset()',
      `projection=1`,
      `distance=12`,
      `transform=${LEFT_3D.transform}`,
    ]);
  });

  // editor_data.cpp:332-335
  it('opens a scene never left at the fixed orbit', async () => {
    const { camera3D } = await mount();

    expect(camera3D.writes).toEqual(['reset()']);
  });

  it('stores the 3D pose once the camera rests after a move', async () => {
    const { move, wait } = await mount();
    await move('Camera3D', LEFT_3D);

    await wait(STORE_DELAY_MS);

    expect(readEditorPoses(STORED_LEVEL)).toEqual({ Camera3D: LEFT_3D });
  });

  it('stores nothing while the camera still moves', async () => {
    const { move, wait } = await mount();
    await move('Camera3D', LEFT_3D);

    await wait(STORE_DELAY_MS - 1);

    expect(readEditorPoses(STORED_LEVEL)).toEqual({});
  });

  it('formats only the last transform of a drag even if the scene changes before storage', async () => {
    const { camera3D, move, open } = await mount();
    const earlier = vi.fn(() => 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 8, 9)');
    camera3D.values.set('transform', {
      type: 'Transform3D',
      get text() {
        return earlier();
      },
    });
    await move('Camera3D', { projection: 0, distance: 6 });
    const formatted = vi.fn(() => LEFT_3D.transform);
    camera3D.values.set('transform', {
      type: 'Transform3D',
      get text() {
        return formatted();
      },
    });
    await move('Camera3D', { distance: 7 });
    expect(formatted).not.toHaveBeenCalled();
    await open(MENU);
    expect(earlier).not.toHaveBeenCalled();
    expect(formatted).toHaveBeenCalledOnce();
    expect(readEditorPoses(STORED_LEVEL).Camera3D).toEqual({ ...LEFT_3D, projection: 0, distance: 7 });
  });

  it('stores the pose of a move the user leaves the scene within the quiet of', async () => {
    const { move, open } = await mount();
    await move('Camera3D', LEFT_3D);

    await open(MENU);

    expect(readEditorPoses(STORED_LEVEL)).toEqual({ Camera3D: LEFT_3D });
  });

  it('stores the pose of a move the page is hidden within the quiet of', async () => {
    const { move } = await mount();
    await move('Camera3D', LEFT_3D);

    fireEvent(window, new Event('pagehide'));

    expect(readEditorPoses(STORED_LEVEL)).toEqual({ Camera3D: LEFT_3D });
  });

  it('stores no pose of the opening’s own writes', async () => {
    const { wait } = await mount({ mode: '2D', fitOnOpen2D: false });

    await wait(STORE_DELAY_MS);

    expect(readEditorPoses(STORED_LEVEL)).toEqual({});
  });

  it('opens a scene again at the pose it was left at', async () => {
    const { camera3D, move, wait, open } = await mount();
    await move('Camera3D', LEFT_3D);
    await wait(STORE_DELAY_MS);
    await open(MENU);
    camera3D.writes.length = 0;

    await open(LEVEL);

    expect(camera3D.writes).toEqual([
      'reset()',
      `projection=1`,
      `distance=12`,
      `transform=${LEFT_3D.transform}`,
    ]);
  });

  it('writes nothing on a return to a mode of the open scene, as the view keeps its pose', async () => {
    const { camera3D, switchTo } = await mount();
    camera3D.writes.length = 0;

    await switchTo('2D');
    await switchTo('3D');

    expect(camera3D.writes).toEqual([]);
  });

  it('opens a scene at the 2D pose it was left at', async () => {
    writeEditorPose(STORED_LEVEL, 'Camera2D', LEFT_2D);

    const { camera2D } = await mount({ mode: '2D' });

    expect(camera2D.writes).toEqual([`zoom=${LEFT_2D.zoom}`, `position=${LEFT_2D.position}`]);
  });

  it('opens the 2D pose on a switch to 2D, whose view comes a render after the mode', async () => {
    writeEditorPose(STORED_LEVEL, 'Camera2D', LEFT_2D);
    const { camera2D, switchTo } = await mount();

    await switchTo('2D');

    expect(camera2D.writes).toEqual([`zoom=${LEFT_2D.zoom}`, `position=${LEFT_2D.position}`]);
  });

  it('writes the 2D pose once the 2D stage mounts, as it loads on demand', async () => {
    writeEditorPose(STORED_LEVEL, 'Camera2D', LEFT_2D);
    const { camera2D, bind2D } = await mount({ mode: '2D', is2DBound: false });

    await bind2D();

    expect(camera2D.writes).toEqual([`zoom=${LEFT_2D.zoom}`, `position=${LEFT_2D.position}`]);
  });

  it('writes the 2D pose once the stage mounts, after the view is replaced while it waits', async () => {
    writeEditorPose(STORED_LEVEL, 'Camera2D', LEFT_2D);
    const { camera2D, bind2D, replaceView } = await mount({ mode: '2D', is2DBound: false });
    await replaceView();

    await bind2D();

    expect(camera2D.writes).toEqual([`zoom=${LEFT_2D.zoom}`, `position=${LEFT_2D.position}`]);
  });

  it('writes no pose of a scene left before its 2D stage mounts', async () => {
    writeEditorPose(STORED_LEVEL, 'Camera2D', LEFT_2D);
    const { camera2D, bind2D, open } = await mount({ mode: '2D', is2DBound: false });
    await open(MENU);

    await bind2D();

    expect(camera2D.writes).toEqual([]);
  });

  it('leaves the 2D camera at the stage’s own fit when fit on open is on', async () => {
    const { camera2D } = await mount({ mode: '2D' });

    expect(camera2D.writes).toEqual([]);
  });

  it('opens the 2D mode at zoom 1 on the frame’s origin when fit on open is off', async () => {
    const { camera2D } = await mount({ mode: '2D', fitOnOpen2D: false });

    expect(camera2D.writes).toEqual(['zoom=Vector2(1, 1)', 'position=Vector2(400, 300)']);
  });

  it('opens a scene at its stored 2D pose over the fixed one', async () => {
    writeEditorPose(STORED_LEVEL, 'Camera2D', LEFT_2D);

    const { camera2D } = await mount({ mode: '2D', fitOnOpen2D: false });

    expect(camera2D.writes).toEqual([`zoom=${LEFT_2D.zoom}`, `position=${LEFT_2D.position}`]);
  });

  it('stores the 2D pose under the 2D camera, beside the 3D one', async () => {
    writeEditorPose(STORED_LEVEL, 'Camera3D', LEFT_3D);
    const { move, wait } = await mount({ mode: '2D' });
    await move('Camera2D', LEFT_2D);

    await wait(STORE_DELAY_MS);

    expect(readEditorPoses(STORED_LEVEL)).toEqual({ Camera3D: LEFT_3D, Camera2D: LEFT_2D });
  });

  it('frames a scene first seen when the user asks for it', async () => {
    const { camera3D, wait } = await mount({ frameOnOpen: true });

    await wait(PAST_LAST_FIT_MS);

    expect(camera3D.writes).toContain('focus()');
  });

  it('frames no scene that opens at the pose it was left at', async () => {
    writeEditorPose(STORED_LEVEL, 'Camera3D', LEFT_3D);
    const { camera3D, wait } = await mount({ frameOnOpen: true });

    await wait(PAST_LAST_FIT_MS);

    expect(camera3D.writes).not.toContain('focus()');
  });

  it('opens a scene at no pose another project stored under its path', async () => {
    writeEditorPose({ project: 'other game', rootScenePath: LEVEL }, 'Camera3D', LEFT_3D);

    const { camera3D } = await mount();

    expect(camera3D.writes).toEqual(['reset()']);
  });

  it('stores no pose of a scene with no project, as an upload has', async () => {
    const { move, wait } = await mount({ project: null });
    await move('Camera3D', LEFT_3D);

    await wait(STORE_DELAY_MS);

    expect(window.localStorage.length).toBe(0);
  });
});
