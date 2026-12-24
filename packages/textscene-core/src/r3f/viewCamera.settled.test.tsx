import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { act } from 'react';
import type { RootState } from '@react-three/fiber';
import { TscnSceneContents } from './SceneContents';
import { TscnSceneProvider } from './TscnSceneProvider';
import { ActiveCameraSwitcher } from './editorView/ActiveCameraSwitcher';
import { SceneCamerasProvider } from './sceneCameras';
import { ViewportActionsProvider } from './contexts/ViewportActionsContext';
import { GodotEditorControls } from './editorView/GodotEditorControls';
import { EditorControlsBridge } from './editorView/EditorControlsBridge';
import { LookThroughProvider, ViewCamera } from './viewCamera';
import { CanvasViewReport } from './viewStatus/CanvasViewReport';
import { ViewStatusProvider } from './viewStatus/ViewStatusContext';
import { createViewStatusStore } from './viewStatus/viewStatus';
import { r3fStateProbe } from './testing/R3FStateProbe';
import { settlePendingLoads } from './testing/settleLoads';
import { createPendingProbe } from '../resources/testing/pendingProbe';
import { EYE_FILE } from './testing/eyeModel';
import { openScene } from '../scene/openScene';
import * as logger from '@textscene/utils/logger';
import './nodes';

const SCENE = `[gd_scene format=3]

[node name="Main" type="Node3D"]

[node name="Rig" type="Node3D" parent="."]

[node name="Top" type="Camera3D" parent="Rig"]
`;

const MODEL_SCENE = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://eye.glb" id="1"]

[node name="Main" type="Node3D"]

[node name="Model" parent="." instance=ExtResource("1")]
`;

/** Enough frames for the preview to reach the camera, as `CanvasViewReport.test` counts them. */
const FRAMES_TO_SETTLE = 10;

/** The editor's 3D canvas through `camera`, with or without the switcher that moves the view onto it. */
async function mountedThrough(camera: string | null, { isSwitching = true, source = SCENE } = {}) {
  const status = createViewStatusStore();
  const scene = openScene({ source, provider: EYE_FILE });
  const { Probe, state } = r3fStateProbe();
  const loads = createPendingProbe();
  await ReactThreeTestRenderer.create(
    <TscnSceneProvider scene={scene}>
      <ViewStatusProvider store={status}>
        <ViewportActionsProvider>
          <LookThroughProvider>
            <SceneCamerasProvider>
              <TscnSceneContents />
              {isSwitching && <ActiveCameraSwitcher />}
              <ViewCamera camera={camera} />
            </SceneCamerasProvider>
            <GodotEditorControls />
            <EditorControlsBridge />
            <CanvasViewReport />
            <Probe />
            <loads.Probe />
          </LookThroughProvider>
        </ViewportActionsProvider>
      </ViewStatusProvider>
    </TscnSceneProvider>
  );
  await settlePendingLoads(loads);
  await drawFrames(state, FRAMES_TO_SETTLE);
  return { status, state };
}

async function drawFrames(state: () => RootState, count: number) {
  for (let i = 0; i < count; i++) await act(async () => state().advance(state().clock.elapsedTime + 1 / 60));
}

describe('the settled signal of a view through a Camera3D', () => {
  it('stays pending while the frames draw through the editor camera, naming the camera', async () => {
    const { status } = await mountedThrough('Rig/Top', { isSwitching: false });
    expect(status.settled()).toBeNull();
    await expect(status.captureImage()).rejects.toThrow('the view does not draw through "Rig/Top" yet');
  });

  it('settles once a frame draws through the camera', async () => {
    const { status, state } = await mountedThrough('Rig/Top');
    expect(status.settled()).not.toBeNull();
    expect(state().camera.name).toBe('Top');
  });

  it('settles through the editor camera for a camera inside a glTF model, and logs why', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const { status, state } = await mountedThrough('Model/Eye', { source: MODEL_SCENE });
    expect(status.settled()).not.toBeNull();
    expect(state().camera.name).not.toBe('Eye');
    expect(error).toHaveBeenCalledExactlyOnceWith(
      'expected a Camera3D that a view can draw through at "Model/Eye", got a camera of a glTF model'
    );
    error.mockRestore();
  });

  it('settles through the editor camera for null', async () => {
    const { status } = await mountedThrough(null);
    expect(status.settled()).not.toBeNull();
  });
});
