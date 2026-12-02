import { useEffect, useRef, type RefObject } from 'react';
import { variant, type CanvasView, type NodeHandle } from '@textscene/renderer';
import { warnOfCameraFailure } from '@textscene/utils/logger';
import { readEditorPoses, writeEditorPose, type EditorCameraType, type EditorPose } from './editorPoses.js';

/**
 * Each camera's pose members in write order. A projection switches the camera a transform then
 * moves, a transform keeps the orbit distance, and a zoom keeps the centre a position then moves.
 */
const POSE_MEMBERS: Record<EditorCameraType, readonly string[]> = {
  Camera3D: ['projection', 'distance', 'transform'],
  Camera2D: ['zoom', 'position'],
};

/** The quiet after the last input that stores the pose: a wheel or a flight sends a stream. */
export const STORE_DELAY_MS = 300;

/** Every input that can end a camera move: a drag, a key, a wheel notch or a button. */
const MOVE_INPUTS = ['pointerup', 'keyup', 'wheel', 'click'] as const;

interface PoseOnOpenProps {
  rootScenePath: string;
  hasScene: boolean;
  view: Pick<CanvasView, 'editorCamera'> | null;
  /** The element the view fills, which a 2D stage fills too. */
  viewArea: RefObject<HTMLElement | null>;
  /** Off pins the 2D mode's opening to the frame's origin at zoom 1, for a parity capture. */
  fitOnOpen2D: boolean;
}

/** Each camera's opening for one scene: under way, or landed so the pose a camera shows is the scene's. */
interface Openings {
  scene: string;
  cameras: Map<string, 'opening' | 'landed'>;
}

/** Each scene opens at the pose its editor camera was left at, as Godot's editor state does. */
export function PoseOnOpen(props: PoseOnOpenProps) {
  // Written only by useOpeningPose, and cleared by a new scene. By camera, as a new mode's view comes late.
  const openings = useRef<Openings>({ scene: props.rootScenePath, cameras: new Map() });
  useOpeningPose(props, openings);
  useStoredPose(props.rootScenePath, props.view, openings);
  return null;
}

/** Writes each camera's opening pose once per scene. A return to a mode keeps the pose the view kept. */
function useOpeningPose(
  { rootScenePath, hasScene, view, viewArea, fitOnOpen2D }: PoseOnOpenProps,
  openings: RefObject<Openings>
) {
  useEffect(() => {
    const camera = view?.editorCamera;
    if (!hasScene || !camera) return undefined;
    if (openings.current.scene !== rootScenePath)
      openings.current = { scene: rootScenePath, cameras: new Map() };
    const { cameras } = openings.current;
    if (cameras.has(camera.type)) return undefined;
    cameras.set(camera.type, 'opening');
    let isCancelled = false;
    const open = async () => {
      if (isCancelled) return;
      const stored = readEditorPoses(rootScenePath)[camera.type as EditorCameraType];
      if (stored) await writePose(camera, stored);
      // An empty editor state clears each editor to its fixed opening (editor_data.cpp:332-335).
      else if (camera.type === 'Camera3D') await camera.call('reset');
      else if (!fitOnOpen2D) await writePose(camera, fixedPose2D(viewArea.current));
    };
    // A read waits for the mode's stage to bind, so the opening lands after the stage's own.
    camera
      .get('position')
      .then(open)
      .catch(warnOfCameraFailure)
      // A failed opening still lands, so the user's next move of the camera is stored.
      .finally(() => {
        if (!isCancelled) cameras.set(camera.type, 'landed');
      });
    return () => {
      isCancelled = true;
      // Cleared now, not when the read settles, so the next run of this effect opens the camera itself.
      if (cameras.get(camera.type) === 'opening') cameras.delete(camera.type);
    };
  }, [rootScenePath, hasScene, view, viewArea, fitOnOpen2D, openings]);
}

/**
 * Stores the current mode's pose for the open scene after each input that may have moved it. A
 * camera whose opening has not landed shows no pose of this scene, so it stores nothing.
 */
function useStoredPose(
  rootScenePath: string,
  view: Pick<CanvasView, 'editorCamera'> | null,
  openings: RefObject<Openings>
) {
  useEffect(() => {
    if (!view) return undefined;
    let isCancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hasLanded = (type: string) =>
      openings.current.scene === rootScenePath && openings.current.cameras.get(type) === 'landed';
    const store = () => {
      const camera = view.editorCamera;
      if (!camera?.isInsideTree() || !hasLanded(camera.type)) return;
      readPose(camera)
        .then((pose) => {
          if (!isCancelled) writeEditorPose(rootScenePath, camera.type as EditorCameraType, pose);
        })
        .catch(warnOfCameraFailure);
    };
    const storeAfterQuiet = () => {
      clearTimeout(timer);
      timer = setTimeout(store, STORE_DELAY_MS);
    };
    // Capture, so a handler that stops the event still leaves it to this. Passive, so a wheel never waits on it.
    const listening = { capture: true, passive: true };
    MOVE_INPUTS.forEach((input) => window.addEventListener(input, storeAfterQuiet, listening));
    // A press and a page hide store at once: each can leave the scene within the quiet of the last move.
    window.addEventListener('pointerdown', store, listening);
    window.addEventListener('pagehide', store);
    return () => {
      isCancelled = true;
      clearTimeout(timer);
      MOVE_INPUTS.forEach((input) => window.removeEventListener(input, storeAfterQuiet, listening));
      window.removeEventListener('pointerdown', store, listening);
      window.removeEventListener('pagehide', store);
    };
  }, [rootScenePath, view, openings]);
}

async function readPose(camera: NodeHandle): Promise<EditorPose> {
  const pose: EditorPose = {};
  for (const member of POSE_MEMBERS[camera.type as EditorCameraType]) {
    const value = await camera.get(member);
    if (typeof value === 'number') pose[member] = value;
    else if (value !== null && typeof value === 'object') pose[member] = value.text;
  }
  return pose;
}

async function writePose(camera: NodeHandle, pose: EditorPose): Promise<void> {
  for (const member of POSE_MEMBERS[camera.type as EditorCameraType]) {
    const value = pose[member];
    if (value !== undefined) await camera.set(member, typeof value === 'string' ? variant(value) : value);
  }
}

/** The stage fills the view area, so its centre at zoom 1 puts the frame's origin at its top-left. */
function fixedPose2D(viewArea: HTMLElement | null): EditorPose {
  if (!viewArea) throw new Error('expected the view area to pin the 2D opening, got none');
  const { width, height } = viewArea.getBoundingClientRect();
  return { zoom: 'Vector2(1, 1)', position: `Vector2(${width / 2}, ${height / 2})` };
}
