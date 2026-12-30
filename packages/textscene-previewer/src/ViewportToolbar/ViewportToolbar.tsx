import { useState } from 'react';
import {
  useViewportMode,
  FRAME_ON_OPEN_STORAGE_KEY,
  SHOW_STORAGE_KEYS,
  isPersistedShowKey,
  VIEWPORT_MODE_STORAGE_KEY,
} from '../ViewportMode/ViewportModeContext.js';
import { RUNNING_GAME_SHOW } from '@textscene/utils/viewShow';
import type { CanvasView, Scene, ViewShow, ViewportMode } from '@textscene/renderer';
import { writePersisted } from '@textscene/utils/usePersistedState';
import { NOTHING_YIELDED, previewYieldOf, type ScenePreviewYield } from '@textscene/core/godot';
import { useSceneRead } from '@textscene/utils/sceneRead';
import { QualityMenu } from './QualityMenu.js';
import { QUALITY_STORAGE_KEY, viewQuality, type QualityPreference } from '../ViewportMode/quality.js';
import { DisplayMenu, type DisplayToggle } from './DisplayMenu.js';
import { warnOfCameraFailure } from '@textscene/utils/logger';
import { useHeardFreelook } from '../TscnPreviewShell/previewViewStatus.js';
import { captureWhenSettled } from '../TscnPreviewShell/viewSettle.js';
import { usePreviewCamera } from '../TscnPreviewShell/previewCamera.js';
import * as logger from '@textscene/utils/logger';
import styles from './ViewportToolbar.module.css';

const MODES: ViewportMode[] = ['3D', '2D', 'in-game'];

const MODE_LABELS: Record<ViewportMode, string> = { '3D': '3D', '2D': '2D', 'in-game': 'In-game' };

const FREELOOK_TITLE =
  'Fly through the scene: the mouse looks around and W A S D move (Shift+F). Escape leaves.';
/** Godot ignores navigation while it previews a camera, and the button says so, as its preview buttons do. */
const FREELOOK_PREVIEW_TITLE = 'Freelook is off during a camera preview';
const FREELOOK_ORTHOGRAPHIC_TITLE = 'Freelook needs the perspective view (Numpad 5)';

function freelookTitle(isPreviewing: boolean, isAvailable: boolean): string {
  if (isPreviewing) return FREELOOK_PREVIEW_TITLE;
  return isAvailable ? FREELOOK_TITLE : FREELOOK_ORTHOGRAPHIC_TITLE;
}

/** Everything `buildDisplayToggles` needs. */
interface DisplayToggleState {
  mode: ViewportMode;
  show: ViewShow;
  setShowKey: (key: keyof ViewShow, on: boolean) => void;
  frameOnOpen: boolean;
  setFrameOnOpen: (frame: boolean) => void;
  /** Null while the scene read is pending. */
  previewYield: ScenePreviewYield | null;
}

const NO_EFFECT_IN_GAME_TITLE = 'No effect in the In-game view, which draws as the game does';

/** The overlays the Display menu offers, and their state, in the menu's order. */
function buildDisplayToggles(state: DisplayToggleState): readonly DisplayToggle[] {
  const { show } = state;
  // A toggle the running game overrides is disabled In-game. It keeps the user's value.
  const editorOnly = (toggle: DisplayToggle): DisplayToggle =>
    state.mode === 'in-game' ? { ...toggle, title: NO_EFFECT_IN_GAME_TITLE, disabled: true } : toggle;
  const ofShow = (key: keyof ViewShow, label: string, title: string): DisplayToggle => {
    const toggle = {
      label,
      title,
      checked: show[key],
      onChange: (on: boolean) => state.setShowKey(key, on),
    };
    return key !== 'fog' && Object.hasOwn(RUNNING_GAME_SHOW, key) ? editorOnly(toggle) : toggle;
  };
  // Disabled and unchecked once the scene supplies its own (ADR-0025), and disabled while that is unknown.
  const ofPreview = (
    key: 'previewSun' | 'previewEnvironment',
    label: string,
    isYielded: boolean | null,
    titles: { yielded: string; shown: string; pending: string }
  ): DisplayToggle => {
    if (isYielded === null) return { ...ofShow(key, label, titles.pending), disabled: true };
    const toggle = ofShow(key, label, isYielded ? titles.yielded : titles.shown);
    return isYielded ? { ...toggle, checked: false, disabled: true } : toggle;
  };
  const { previewYield } = state;
  return [
    ofShow(
      'gizmos',
      'Gizmos',
      "Show the editor gizmos, faint on a node that is not selected, as Godot's View Gizmos does"
    ),
    ofShow('collisions', 'Collisions', 'Show collision shapes, 2D casts and 2D joints'),
    ofShow('labels', 'Labels', 'Show Label3D text in the viewport'),
    ofShow('navigation', 'Navigation', 'Show NavigationRegion overlays'),
    ofShow('performance', 'Performance', 'Show the frame rate and the time each render step takes'),
    ofShow('playShaders', 'Play shaders', 'Move shader TIME, so shaders that read it animate'),
    // The grid, the framing, the fog and the preview lighting mean nothing over the 2D Control overlay.
    ...(state.mode === '2D'
      ? []
      : [
          editorOnly({
            label: 'Frame on open',
            title:
              'Frame the whole scene when it loads. Off matches Godot, which opens at a fixed orbit — press F to frame.',
            checked: state.frameOnOpen,
            onChange: state.setFrameOnOpen,
          }),
          ofShow('grid', 'Grid', 'Show a ground-plane reference grid'),
          ofShow('fog', 'Fog', "Draw the Environment's depth and volumetric fog. Off skips the fog passes."),
          ofPreview('previewSun', 'Preview Sun', previewYield?.sceneHasSun ?? null, {
            yielded: 'Scene contains DirectionalLight3D. Preview disabled.',
            shown: "Godot's editor preview sun, for a scene with no light of its own",
            pending: 'Checking the scene for a DirectionalLight3D',
          }),
          ofPreview('previewEnvironment', 'Preview Sky', previewYield?.sceneHasEnvironment ?? null, {
            yielded: 'Scene contains WorldEnvironment. Preview disabled.',
            shown: "Godot's editor preview sky, for a scene with no environment of its own",
            pending: 'Checking the scene for a WorldEnvironment',
          }),
        ]),
  ];
}

/** A handler that sets a viewport preference and persists it under `key`. */
function persisting<T>(set: (value: T) => void, key: string): (value: T) => void {
  return (value) => {
    set(value);
    writePersisted(key, value);
  };
}

// As FileSaver.js: a browser may read the URL after `click` returns, and a revoke cuts the download.
const REVOKE_AFTER_MS = 40_000;

/** Downloads a file through a throwaway anchor element. */
function download(file: Blob, filename: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}

export interface ViewportToolbarProps {
  /** Null while no view is mounted. The camera buttons move its editor camera. */
  view: Pick<CanvasView, 'captureImage' | 'settled' | 'editorCamera'> | null;
  /** The preview toggles read its nodes. */
  scene: Scene;
  /** Whether the scene's text parses, so Reset Camera and Screenshot have a scene to act on. */
  hasScene: boolean;
}

export function ViewportToolbar({ view, scene, hasScene }: ViewportToolbarProps) {
  const { mode, setMode, show, setShow, quality, setQuality, frameOnOpen, setFrameOnOpen } =
    useViewportMode();
  // Both: the view's camera follows a mode switch one render after the toolbar does.
  const camera = mode === '3D' && view?.editorCamera?.type === 'Camera3D' ? view.editorCamera : null;
  const freelook = useHeardFreelook();
  const preview = usePreviewCamera();
  const isPreviewing = (preview?.camera ?? null) !== null;

  // Godot disables a preview button, with the reason in its label, once the
  // scene supplies its own, so no preview doubles the scene's light (ADR-0025).
  const sceneYield = useSceneRead(scene, previewYieldOf);

  const [isCapturing, setIsCapturing] = useState(false);
  function handleScreenshot() {
    if (!view) return;
    setIsCapturing(true);
    captureWhenSettled(view)
      .then(
        (image) => download(image, `tscn-preview-${Date.now()}.png`),
        // The view left, or names no Camera3D: the top bar shows why, so the click saves nothing.
        (error: unknown) => logger.warn('[ViewportToolbar] screenshot not taken', error)
      )
      .finally(() => setIsCapturing(false));
  }

  // Only the user's click persists: a programmatic writer, such as
  // WorkspaceAutoSelect, must not overwrite the stored preference.
  const handleModeClick = persisting(setMode, VIEWPORT_MODE_STORAGE_KEY);
  const handleFrameOnOpenChange = persisting(setFrameOnOpen, FRAME_ON_OPEN_STORAGE_KEY);
  const handleQualityChange = (choice: QualityPreference) => {
    setQuality(choice);
    writePersisted(QUALITY_STORAGE_KEY, choice);
    writePersisted(SHOW_STORAGE_KEYS.fog, viewQuality(choice).fog);
  };
  const handleShowChange = (key: keyof ViewShow, on: boolean) => {
    if (key === 'fog') {
      handleQualityChange({ preset: 'Custom', custom: { ...viewQuality(quality), fog: on } });
      return;
    }
    setShow({ [key]: on });
    if (isPersistedShowKey(key)) writePersisted(SHOW_STORAGE_KEYS[key], on);
  };

  const displayToggles = buildDisplayToggles({
    mode,
    show,
    setShowKey: handleShowChange,
    frameOnOpen,
    setFrameOnOpen: handleFrameOnOpenChange,
    previewYield: hasScene ? sceneYield : NOTHING_YIELDED,
  });

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="Viewport controls">
      {/* Reset Camera orbits in 3D, so it hides in 2D. */}
      {camera && (
        <button
          type="button"
          className={styles.resetButton}
          onClick={() => {
            preview?.endPreview();
            camera.call('reset').catch(warnOfCameraFailure);
          }}
          disabled={!hasScene}
          data-testid="reset-camera-button"
          title="End any camera preview and return the editor camera to the default view"
        >
          Reset Camera
        </button>
      )}
      {/* Present once the view reports a 3D canvas's freelook, so it hides in 2D too. */}
      {camera && freelook && (
        <button
          type="button"
          className={freelook.isToggled ? `${styles.freelookButton} ${styles.active}` : styles.freelookButton}
          onClick={() => void camera.set('freelook', !freelook.isToggled).catch(warnOfCameraFailure)}
          disabled={isPreviewing || !freelook.isAvailable}
          aria-pressed={freelook.isToggled}
          data-testid="freelook-button"
          title={freelookTitle(isPreviewing, freelook.isAvailable)}
        >
          Freelook
        </button>
      )}
      {view && (
        <button
          type="button"
          className={styles.resetButton}
          onClick={handleScreenshot}
          disabled={!hasScene || isCapturing}
          data-testid="screenshot-button"
          title="Save the current view as a PNG"
        >
          Screenshot
        </button>
      )}
      <div className={styles.segment} role="group" aria-label="Viewport dimension">
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            className={m === mode ? `${styles.segmentButton} ${styles.active}` : styles.segmentButton}
            aria-pressed={m === mode}
            onClick={() => handleModeClick(m)}
          >
            {MODE_LABELS[m]}
          </button>
        ))}
      </div>
      <QualityMenu choice={quality} onChange={handleQualityChange} />
      <DisplayMenu toggles={displayToggles} />
    </div>
  );
}
