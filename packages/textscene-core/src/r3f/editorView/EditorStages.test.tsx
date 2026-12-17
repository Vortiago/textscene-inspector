import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { EditorCanvasContents, editorCanvasCamera } from './EditorStages';
import { FreelookProvider } from './FreelookContext';
import { editorCameraPosition, editorCameraProjection } from './godotEditorCamera';
import { ViewScope } from '../ViewScope';
import { TscnSceneProvider } from '../TscnSceneProvider';
import { openScene } from '../../scene/openScene';
import { settleLoads } from '../testing/settleLoads';
import '../nodes';

/** Enough frames for work that a frame advances, such as a texture upload, to finish. */
const FRAMES_TO_SETTLE = 10;

const CAMERA_ONLY = `[gd_scene format=3]

[node name="Main" type="Node3D"]

[node name="Camera3D" type="Camera3D" parent="."]
current = true
`;

const CAMERA_AND_BOX = `${CAMERA_ONLY}
[node name="Box" type="CSGBox3D" parent="."]
`;

async function drawnMeshCount(source: string): Promise<number> {
  const scene = openScene({ source, provider: { loadResource: async () => null } });
  const renderer = await ReactThreeTestRenderer.create(
    <TscnSceneProvider scene={scene}>
      <ViewScope mode="3D">
        <FreelookProvider>
          <EditorCanvasContents />
        </FreelookProvider>
      </ViewScope>
    </TscnSceneProvider>
  );
  await settleLoads();
  await renderer.advanceFrames(FRAMES_TO_SETTLE, 1 / 60);
  const count = renderer.scene.findAllByType('Mesh').length;
  await renderer.unmount();
  return count;
}

describe('editorCanvasCamera', () => {
  it("opens on Godot's editor camera position, FOV and clip planes", () => {
    expect(editorCanvasCamera()).toEqual({ position: editorCameraPosition(), ...editorCameraProjection() });
  });

  it('gives a new position each call, so no canvas shares and moves another’s', () => {
    expect(editorCanvasCamera().position).not.toBe(editorCanvasCamera().position);
  });
});

describe('EditorCanvasContents', () => {
  it('draws the meshes of the scene of its provider', async () => {
    expect(await drawnMeshCount(CAMERA_AND_BOX)).toBeGreaterThan(await drawnMeshCount(CAMERA_ONLY));
  });
});
