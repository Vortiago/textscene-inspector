import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { renderInGodotRows } from '../../shaders/pipeline/godotRows.js';
import type { IndirectLightDraw } from './indirectLightDraw.js';
import { WorldIndirectLight, type IndirectLightSettings } from './worldIndirectLight.js';

/** A draw that keeps the projection each generation hands its passes. */
function recordingDraw() {
  const projections: THREE.Matrix4[] = [];
  const draw = {
    generateIndirectLight: vi.fn((_renderer, _buffers, inputs: { projection: THREE.Matrix4 }) => {
      projections.push(inputs.projection.clone());
    }),
    IndirectLightBuffers: class {
      readonly light = { texture: new THREE.Texture() };
      constructor(readonly shape: unknown) {}
    },
  } as unknown as IndirectLightDraw;
  return { draw, projections };
}

const frame = {
  prepass: { shape: { width: 8, height: 8 }, frameNormalRoughness: new THREE.Texture() },
  depth: {},
  lastFrame: { levels: Array.from({ length: 8 }, () => ({ texture: new THREE.Texture() })) },
} as unknown as Parameters<WorldIndirectLight['generate']>[1];

describe('WorldIndirectLight', () => {
  it("hands its passes the camera's upright projection from inside a render in Godot rows", () => {
    const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
    camera.updateProjectionMatrix();
    const upright = camera.projectionMatrix.clone();
    const { draw, projections } = recordingDraw();
    const settings = {
      ssil: {},
      project: { quality: 0, isHalfSize: false },
      draw,
    } as unknown as IndirectLightSettings;
    const indirectLight = new WorldIndirectLight();
    const renderer = {
      render: () => indirectLight.generate(renderer, frame, camera, settings),
    } as unknown as THREE.WebGLRenderer;

    renderInGodotRows(renderer, new THREE.Scene(), camera);

    expect(projections[0]!.equals(upright)).toBe(true);
  });
});
