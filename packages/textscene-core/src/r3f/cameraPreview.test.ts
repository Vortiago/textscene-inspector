import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { isDrawingPreview } from './cameraPreview';
import { EditorControlsHandle } from './editorView/EditorControlsHandle';

const editorCamera = new THREE.PerspectiveCamera();
const controls = new EditorControlsHandle(editorCamera, () => {});

describe('isDrawingPreview', () => {
  it('is true while the canvas draws through another camera than the editor controls hold', () => {
    expect(isDrawingPreview({ camera: new THREE.PerspectiveCamera(), controls })).toBe(true);
  });

  it('is false while the canvas draws through the editor camera', () => {
    expect(isDrawingPreview({ camera: editorCamera, controls })).toBe(false);
  });

  it('is false in a canvas with no controls, or with controls that preview nothing (edge case)', () => {
    expect(isDrawingPreview({ camera: editorCamera, controls: null })).toBe(false);
    expect(isDrawingPreview({ camera: editorCamera, controls: new THREE.EventDispatcher() })).toBe(false);
  });
});
