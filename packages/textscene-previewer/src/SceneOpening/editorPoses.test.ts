import { afterEach, describe, expect, it } from 'vitest';
import { editorPoseStorageKey, hasEditorPose, readEditorPoses, writeEditorPose } from './editorPoses';

const SCENE = { project: 'game', rootScenePath: 'res://level.tscn' };
const POSE_3D = { projection: 0, transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 9)' };

afterEach(() => {
  window.localStorage.clear();
});

describe('editorPoses', () => {
  it('reads no pose for a scene never left', () => {
    expect(readEditorPoses(SCENE)).toEqual({});
  });

  it('reads back the pose written for a scene', () => {
    writeEditorPose(SCENE, 'Camera3D', POSE_3D);

    expect(readEditorPoses(SCENE)).toEqual({ Camera3D: POSE_3D });
  });

  it('keeps the pose of the other camera of the scene', () => {
    const pose2D = { zoom: 'Vector2(2, 2)', position: 'Vector2(10, 20)' };
    writeEditorPose(SCENE, 'Camera2D', pose2D);

    writeEditorPose(SCENE, 'Camera3D', POSE_3D);

    expect(readEditorPoses(SCENE)).toEqual({ Camera2D: pose2D, Camera3D: POSE_3D });
  });

  it('keeps each scene apart', () => {
    writeEditorPose(SCENE, 'Camera3D', POSE_3D);

    expect(readEditorPoses({ ...SCENE, rootScenePath: 'res://other.tscn' })).toEqual({});
  });

  it('keeps each project apart, as two may name one scene path', () => {
    writeEditorPose(SCENE, 'Camera3D', POSE_3D);

    expect(readEditorPoses({ ...SCENE, project: 'other game' })).toEqual({});
  });

  it('reads a stored value of another shape as no pose', () => {
    window.localStorage.setItem(
      editorPoseStorageKey(SCENE),
      JSON.stringify({ Camera3D: { transform: [1] } })
    );

    expect(readEditorPoses(SCENE)).toEqual({});
  });

  it('has a pose only for the camera a scene was left at', () => {
    writeEditorPose(SCENE, 'Camera3D', POSE_3D);

    expect([hasEditorPose(SCENE, 'Camera3D'), hasEditorPose(SCENE, 'Camera2D')]).toEqual([true, false]);
  });
});
