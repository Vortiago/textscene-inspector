import { readPersisted, writePersisted } from '@textscene/utils/usePersistedState';

/** A camera's pose members by name: a Variant as `var_to_str` writes it, a number as itself. */
export type EditorPose = Record<string, string | number>;

export type EditorCameraType = 'Camera3D' | 'Camera2D';

/** The pose each editor camera was left at in one scene. */
export type EditorPoses = Partial<Record<EditorCameraType, EditorPose>>;

/** One key per scene, as Godot keeps one `-editstate-` file per scene (editor_node.cpp:4816). */
export function editorPoseStorageKey(rootScenePath: string): string {
  return `tsi.editorPose:${rootScenePath}`;
}

export function readEditorPoses(rootScenePath: string): EditorPoses {
  return readPersisted(editorPoseStorageKey(rootScenePath), {}, isEditorPoses);
}

export function hasEditorPose(rootScenePath: string, type: EditorCameraType): boolean {
  return readEditorPoses(rootScenePath)[type] !== undefined;
}

export function writeEditorPose(rootScenePath: string, type: EditorCameraType, pose: EditorPose): void {
  writePersisted(editorPoseStorageKey(rootScenePath), { ...readEditorPoses(rootScenePath), [type]: pose });
}

function isEditorPoses(value: unknown): value is EditorPoses {
  return isRecord(value) && Object.values(value).every(isEditorPose);
}

function isEditorPose(value: unknown): value is EditorPose {
  return (
    isRecord(value) &&
    Object.values(value).every((member) => typeof member === 'string' || typeof member === 'number')
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
