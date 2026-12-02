import { variant, type NodeHandle } from '@textscene/renderer';
import type { EditorCameraType, EditorPose } from './editorPoses.js';

/** Write order: a transform moves the camera a projection picks at its distance, a position keeps a zoom. */
const POSE_MEMBERS: Record<EditorCameraType, readonly string[]> = {
  // The clip planes too: a framing narrows them, and the reset before a stored pose restores Godot's.
  Camera3D: ['projection', 'distance', 'near', 'far', 'transform'],
  Camera2D: ['zoom', 'position'],
};

/** Reads every member at once, so a write that follows the read finds none of them read yet. */
export async function readPose(camera: NodeHandle): Promise<EditorPose> {
  const members = POSE_MEMBERS[camera.type as EditorCameraType];
  const values = await Promise.all(members.map((member) => camera.get(member)));
  const pose: EditorPose = {};
  members.forEach((member, index) => {
    const value = values[index];
    if (typeof value === 'number') pose[member] = value;
    else if (value !== null && typeof value === 'object') pose[member] = value.text;
  });
  return pose;
}

export async function writePose(camera: NodeHandle, pose: EditorPose): Promise<void> {
  for (const member of POSE_MEMBERS[camera.type as EditorCameraType]) {
    const value = pose[member];
    if (value !== undefined) await camera.set(member, typeof value === 'string' ? variant(value) : value);
  }
}

/** The stage fills the view area, so its centre at zoom 1 puts the frame's origin at its top-left. */
export function fixedPose2D(viewArea: HTMLElement | null): EditorPose {
  if (!viewArea) throw new Error('expected the view area to pin the 2D opening, got none');
  const { width, height } = viewArea.getBoundingClientRect();
  return { zoom: 'Vector2(1, 1)', position: `Vector2(${width / 2}, ${height / 2})` };
}
