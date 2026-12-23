import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer, { act } from '@react-three/test-renderer';
import { TscnSceneContents } from './SceneContents';
import { TscnSceneProvider } from './TscnSceneProvider';
import { ActiveCameraSwitcher } from './editorView/ActiveCameraSwitcher';
import { SceneCamerasProvider } from './sceneCameras';
import { ViewportActionsProvider } from './contexts/ViewportActionsContext';
import { GodotEditorControls } from './editorView/GodotEditorControls';
import { EditorControlsBridge } from './editorView/EditorControlsBridge';
import { ViewCamera, assertLoadedCamera } from './viewCamera';
import { r3fStateProbe } from './testing/R3FStateProbe';
import { EYE_FILE } from './testing/eyeModel';
import { settleLoads } from './testing/settleLoads';
import { openScene } from '../scene/openScene';
import type { ResourceProvider } from '../resources/ResourceProvider';
import './nodes';

const SCENE = `[gd_scene format=3]

[node name="Main" type="Node3D"]

[node name="Rig" type="Node3D" parent="."]

[node name="Top" type="Camera3D" parent="Rig"]

[node name="Side" type="Camera3D" parent="."]
`;

const RIG_SCENE = `[gd_scene format=3]

[node name="Rig" type="Node3D"]

[node name="Lens" type="Camera3D" parent="."]
`;

const INSTANCING_SCENE = `[gd_scene load_steps=2 format=3]

[ext_resource type="PackedScene" path="res://rig.tscn" id="1"]

[node name="Main" type="Node3D"]

[node name="Crane" parent="." instance=ExtResource("1")]
`;

const RIG_FILE: ResourceProvider = {
  loadResource: async (path) => (path === 'res://rig.tscn' ? RIG_SCENE : null),
};

const MODEL_SCENE = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://eye.glb" id="1"]

[node name="Main" type="Node3D"]

[node name="Model" parent="." instance=ExtResource("1")]
`;

/** The editor's 3D canvas as `<TscnCanvas>` fills it, with the `camera` option set to `camera`. */
async function mountedWith(camera: string | null, source = SCENE) {
  let scene = openScene({ source, provider: RIG_FILE });
  const { Probe, state } = r3fStateProbe();
  const tree = (option: string | null) => (
    <TscnSceneProvider scene={scene}>
      <ViewportActionsProvider>
        <SceneCamerasProvider>
          <TscnSceneContents />
          <ActiveCameraSwitcher />
          <ViewCamera camera={option} />
        </SceneCamerasProvider>
        <GodotEditorControls />
        <EditorControlsBridge />
        <Probe />
      </ViewportActionsProvider>
    </TscnSceneProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(tree(camera));
  await settleLoads();
  const update = async (option: string | null) => {
    await renderer.update(tree(option));
    await act(async () => renderer.advanceFrames(1, 16));
  };
  const setSource = async (source: string) => {
    await act(async () => scene.setSource(source));
    await settleLoads();
    await act(async () => renderer.advanceFrames(1, 16));
  };
  const openAnother = async (option: string | null) => {
    scene = openScene({ source: null, provider: RIG_FILE });
    await update(option);
    await setSource(source);
  };
  return { state, update, setSource, openAnother };
}

const SCENE_WITHOUT_SIDE = SCENE.replace('[node name="Side" type="Camera3D" parent="."]\n', '');

describe('the camera option of the 3D view', () => {
  it('draws through the Camera3D its path names', async () => {
    const { state } = await mountedWith('Rig/Top');

    expect(state().camera.userData).toMatchObject({ tscnPath: 'Main/Rig/Top' });
  });

  it('moves to the Camera3D a new path names', async () => {
    const { state, update } = await mountedWith('Rig/Top');

    await update('Side');

    expect(state().camera.userData).toMatchObject({ tscnPath: 'Main/Side' });
  });

  it('ends the preview for a new path that names no node yet', async () => {
    const { state, update } = await mountedWith(null);
    const editor = state().camera;
    await update('Side');

    await update('Crane/Lens');

    expect(state().camera).toBe(editor);
  });

  it('draws through a Camera3D once the load of its sub-scene brings it in', async () => {
    const { state } = await mountedWith('Crane/Lens', INSTANCING_SCENE);

    expect(state().camera.userData).toMatchObject({ tscnPath: 'Main/Crane/Lens' });
  });

  it('ends the preview when its camera leaves the scene', async () => {
    const { state, setSource } = await mountedWith('Side');

    await setSource(SCENE_WITHOUT_SIDE);

    expect(state().camera.userData).not.toHaveProperty('tscnPath');
  });

  it('keeps the preview off when a node comes back at the path of a camera that left', async () => {
    const { state, setSource } = await mountedWith('Side');
    await setSource(SCENE_WITHOUT_SIDE);

    await setSource(SCENE);

    expect(state().camera.userData).not.toHaveProperty('tscnPath');
  });

  it('keeps the preview through a camera at the same path once the view opens another scene', async () => {
    const { state, openAnother } = await mountedWith('Side');

    await openAnother('Side');

    expect(state().camera.userData).toMatchObject({ tscnPath: 'Main/Side' });
  });

  it('draws through the editor camera at the pose it had before the preview, for null', async () => {
    const { state, update } = await mountedWith(null);
    const editor = state().camera;
    editor.position.set(9, 9, 9);
    await update('Side');

    await update(null);

    expect(state().camera).toBe(editor);
    expect(editor.position.toArray()).toEqual([9, 9, 9]);
  });
});

describe('the camera of a loaded scene', () => {
  const scene = () => openScene({ source: SCENE, provider: RIG_FILE });

  it('passes a path to a Camera3D', () => {
    expect(() => assertLoadedCamera(scene(), 'Rig/Top')).not.toThrow();
  });

  it('refuses a path that names no node once the scene has loaded', () => {
    expect(() => assertLoadedCamera(scene(), 'Rig/Gone')).toThrow(
      'expected a Camera3D at "Rig/Gone", got no node once the scene loaded'
    );
  });

  it('refuses a camera inside a glTF model, which no view can draw through', async () => {
    const withModel = openScene({ source: MODEL_SCENE, provider: EYE_FILE });
    await vi.waitFor(() => expect(withModel.getNodeOrNull('Model/Eye')).not.toBeNull());
    expect(() => assertLoadedCamera(withModel, 'Model/Eye')).toThrow(
      'expected a Camera3D that a view can draw through at "Model/Eye", got a camera of a glTF model'
    );
  });

  it('refuses a path to a node that is not a Camera3D', () => {
    expect(() => assertLoadedCamera(scene(), 'Rig')).toThrow('expected a Camera3D at "Rig", got a Node3D');
  });
});
