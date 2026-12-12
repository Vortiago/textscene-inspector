import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { drawPrepass } from '../../shaders/pipeline/depthPrepass.js';
import { setNormalRoughnessDraw } from '../../shaders/pipeline/normalRoughnessDraws.js';
import { drawNormalRoughnessPrepass } from './normalRoughnessPrepass.js';
import type { PrepassBuffers } from './prepassBuffers.js';

vi.mock('../../shaders/pipeline/bestFitNormalsTable.js', () => ({ fillBestFitNormalsTable: vi.fn() }));
vi.mock('./prepassBuffers.js', () => ({ resolveSamples: vi.fn() }));
vi.mock('../../shaders/pipeline/clearToZero.js', () => ({ clearToZero: vi.fn() }));
vi.mock('../../shaders/pipeline/depthPrepass.js', () => ({ drawPrepass: vi.fn() }));

const renderer = { setRenderTarget: vi.fn() } as unknown as THREE.WebGLRenderer;
const buffers = { samplePrepasses: [new THREE.WebGLRenderTarget(1, 1)] } as unknown as PrepassBuffers;

function camera(): THREE.PerspectiveCamera {
  const view = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  view.position.set(0, 0, 5);
  view.updateMatrixWorld();
  return view;
}

function sceneOf(material: THREE.Material): THREE.Scene {
  const scene = new THREE.Scene().add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  scene.updateMatrixWorld();
  return scene;
}

const drawnMaterials = () => vi.mocked(drawPrepass).mock.calls.map((call) => call[4].material);

describe("the screen-space effects' normal-roughness prepass", () => {
  beforeEach(() => vi.mocked(drawPrepass).mockClear());

  it('draws a translated surface with the normal-roughness draw its maker set', () => {
    const translated = new THREE.ShaderMaterial();
    const variant = new THREE.ShaderMaterial();
    setNormalRoughnessDraw(translated, { material: variant });

    drawNormalRoughnessPrepass(renderer, sceneOf(translated), camera(), buffers);

    expect(drawnMaterials()).toEqual([variant]);
  });

  it('leaves out a standard surface, whose program writes no normal-roughness output', () => {
    drawNormalRoughnessPrepass(renderer, sceneOf(new THREE.MeshStandardMaterial()), camera(), buffers);

    expect(drawPrepass).not.toHaveBeenCalled();
  });

  it('leaves out a surface no maker set a draw for (edge case)', () => {
    drawNormalRoughnessPrepass(renderer, sceneOf(new THREE.ShaderMaterial()), camera(), buffers);

    expect(drawPrepass).not.toHaveBeenCalled();
  });
});
