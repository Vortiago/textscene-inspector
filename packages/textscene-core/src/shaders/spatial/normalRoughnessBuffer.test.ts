import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { drawPrepass } from '../pipeline/depthPrepass.js';
import { NormalRoughnessBuffer } from './normalRoughnessBuffer.js';

vi.mock('./bestFitNormals.js', () => ({ filledBestFitNormals: vi.fn() }));
vi.mock('../pipeline/clearToZero.js', () => ({ clearToZero: vi.fn() }));
vi.mock('../pipeline/drawOffscreen.js', () => ({
  drawOffscreen: (_renderer: unknown, draw: () => void) => draw(),
}));
vi.mock('../pipeline/depthPrepass.js', () => ({ drawPrepass: vi.fn() }));

const renderer = { setRenderTarget: vi.fn() } as unknown as THREE.WebGLRenderer;

function camera(): THREE.PerspectiveCamera {
  const view = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  view.position.set(0, 0, 5);
  view.updateMatrixWorld();
  return view;
}

function sceneOf(...meshes: THREE.Mesh[]): THREE.Scene {
  const scene = new THREE.Scene().add(...meshes);
  scene.updateMatrixWorld();
  return scene;
}

const meshOf = (material: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(), material);

describe('the normal-roughness buffer', () => {
  beforeEach(() => vi.mocked(drawPrepass).mockClear());

  it('draws each surface the camera sees with the draw its material has', () => {
    const read = new THREE.MeshBasicMaterial();
    const draw = { material: new THREE.MeshBasicMaterial() };
    const buffer = new NormalRoughnessBuffer((material) => (material === read ? draw : null));
    const scene = sceneOf(meshOf(read));

    buffer.draw(renderer, scene, camera());

    expect(vi.mocked(drawPrepass).mock.calls.map((call) => call[4])).toEqual([draw]);
  });

  it('leaves out a surface whose material has no draw (edge case)', () => {
    const buffer = new NormalRoughnessBuffer(() => null);

    buffer.draw(renderer, sceneOf(meshOf(new THREE.MeshBasicMaterial())), camera());

    expect(drawPrepass).not.toHaveBeenCalled();
  });

  it('draws into its own target', () => {
    const buffer = new NormalRoughnessBuffer();

    buffer.draw(renderer, sceneOf(), camera());

    expect(renderer.setRenderTarget).toHaveBeenCalledWith(buffer.target);
  });
});

describe("the normal-roughness buffer's fit", () => {
  it('takes the frame size', () => {
    const buffer = new NormalRoughnessBuffer();

    buffer.fit(64, 32, { anisotropy: 1, repeats: false, clamps: false });

    expect([buffer.target.width, buffer.target.height]).toEqual([64, 32]);
  });

  it('keeps its storage for the same sampler', () => {
    const buffer = new NormalRoughnessBuffer();
    buffer.fit(64, 32, { anisotropy: 1, repeats: false, clamps: false });
    const freed = vi.spyOn(buffer.target, 'dispose');

    buffer.fit(64, 32, { anisotropy: 1, repeats: false, clamps: false });

    expect(freed).not.toHaveBeenCalled();
  });

  it('frees its storage for a new sampler, which three then makes (edge case)', () => {
    const buffer = new NormalRoughnessBuffer();
    buffer.fit(64, 32, { anisotropy: 1, repeats: false, clamps: false });
    const freed = vi.spyOn(buffer.target, 'dispose');

    buffer.fit(64, 32, { anisotropy: 16, repeats: true, clamps: false });

    expect(freed).toHaveBeenCalledOnce();
  });

  it('gives clamped reads a twin of its own while the frame reads both wraps', () => {
    const buffer = new NormalRoughnessBuffer();

    buffer.fit(64, 32, { anisotropy: 4, repeats: true, clamps: true });

    expect(buffer.clamped.texture).not.toBe(buffer.target.texture);
  });

  it('gives clamped reads the buffer itself while the frame reads one wrap', () => {
    const buffer = new NormalRoughnessBuffer();

    buffer.fit(64, 32, { anisotropy: 4, repeats: false, clamps: true });

    expect(buffer.clamped.texture).toBe(buffer.target.texture);
  });
});
