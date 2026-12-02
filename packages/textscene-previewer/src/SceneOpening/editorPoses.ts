import { readPersisted, writePersisted } from '@textscene/utils/usePersistedState';

/** A camera's pose members by name: a Variant as `var_to_str` writes it, a number as itself. */
export type EditorPose = Record<string, string | number>;

export type EditorCameraType = 'Camera3D' | 'Camera2D';

/** The pose each editor camera was left at in one scene. */
export type EditorPoses = Partial<Record<EditorCameraType, EditorPose>>;

/** A scene in its project: two projects may name one `res://` path. */
export interface ProjectScene {
  project: string;
  rootScenePath: string;
}

/** One key per scene of a project, as Godot keeps one `-editstate-` file per scene (editor_node.cpp:4816). */
export function editorPoseStorageKey({ project, rootScenePath }: ProjectScene): string {
  return `tsi.editorPose:${project}:${rootScenePath}`;
}

export function readEditorPoses(scene: ProjectScene): EditorPoses {
  return readPersisted(editorPoseStorageKey(scene), {}, isEditorPoses);
}

export function hasEditorPose(scene: ProjectScene, type: EditorCameraType): boolean {
  return readEditorPoses(scene)[type] !== undefined;
}

export function writeEditorPose(scene: ProjectScene, type: EditorCameraType, pose: EditorPose): void {
  writePersisted(editorPoseStorageKey(scene), { ...readEditorPoses(scene), [type]: pose });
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
