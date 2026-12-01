import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { openScene, type Scene } from '../../../scene/openScene';
import type { ResourceProvider } from '../../../resources/ResourceProvider';
import '../../sceneLiveTree.js';
import { PreviewCameraProvider, usePreviewCamera, useViewCamera } from './previewCamera';

const NO_FILES: ResourceProvider = { loadResource: async () => null };

const WITH_CAMERA = `[gd_scene format=3]

[node name="Main" type="Node3D"]

[node name="Eye" type="Camera3D" parent="."]
`;

const WITHOUT_CAMERA = `[gd_scene format=3]

[node name="Main" type="Node3D"]
`;

function previewWrapper(scene: Scene, initialCamera?: string) {
  return ({ children }: { children: ReactNode }) => (
    <PreviewCameraProvider scene={scene} initialCamera={initialCamera}>
      {children}
    </PreviewCameraProvider>
  );
}

function renderPreview(scene: Scene, initialCamera?: string) {
  return renderHook(() => usePreviewCamera(), { wrapper: previewWrapper(scene, initialCamera) }).result;
}

function renderViewCamera(scene: Scene, initialCamera?: string) {
  return renderHook(() => useViewCamera(scene), { wrapper: previewWrapper(scene, initialCamera) }).result;
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

describe('the camera the shell hands its view', () => {
  it('is the editor camera until a panel previews one', () => {
    const preview = renderPreview(openScene({ source: WITH_CAMERA, provider: NO_FILES }));
    expect(preview.current?.camera).toBeNull();

    act(() => preview.current?.previewCamera('Main/Eye'));

    expect(preview.current?.camera).toBe('Main/Eye');
  });

  it('names the camera to the view by the path get_path gives it', () => {
    const scene = openScene({ source: WITH_CAMERA, provider: NO_FILES });
    expect(renderViewCamera(scene, 'Main/Eye').current).toBe('/root/Main/Eye');
  });

  it('names no camera to the view for the editor camera', () => {
    const scene = openScene({ source: WITH_CAMERA, provider: NO_FILES });
    expect(renderViewCamera(scene).current).toBeNull();
  });

  it('names a deep-linked camera to the view once it enters the tree', async () => {
    const scene = openScene({ source: WITHOUT_CAMERA, provider: NO_FILES });
    const viewCamera = renderViewCamera(scene, 'Main/Eye');
    expect(viewCamera.current).toBeNull();

    await act(async () => scene.setSource(WITH_CAMERA));
    await act(nextFrame);

    expect(viewCamera.current).toBe('/root/Main/Eye');
  });

  it('ends the preview when its camera leaves the tree', async () => {
    const scene = openScene({ source: WITH_CAMERA, provider: NO_FILES });
    scene.getNode('/root/Main/Eye');
    const preview = renderPreview(scene, 'Main/Eye');

    await act(async () => scene.setSource(WITHOUT_CAMERA));
    await act(async () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));

    expect(preview.current?.camera).toBeNull();
  });

  it('keeps a deep-linked camera that has not entered the tree yet', async () => {
    const scene = openScene({ source: WITHOUT_CAMERA, provider: NO_FILES });
    const preview = renderPreview(scene, 'Main/Later');

    await act(async () => scene.setSource(WITH_CAMERA));
    await act(async () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));

    expect(preview.current?.camera).toBe('Main/Later');
  });
});
