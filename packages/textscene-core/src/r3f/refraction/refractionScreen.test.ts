import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { coverOneSampleTarget } from '../materials/godotAlphaAntialiasing';
import { bindScreenCopy } from './refractionScreen';

vi.mock('../materials/godotAlphaAntialiasing', () => ({ coverOneSampleTarget: vi.fn() }));
vi.mock('../canvasRenderer/canvasNodesHandler.js', () => ({ installNodesHandlerOnLoad: vi.fn() }));

describe('bindScreenCopy', () => {
  it("keeps an alpha-antialiased surface's own hook", () => {
    const material = new THREE.MeshPhysicalMaterial({ transmission: 1 });
    material.onBeforeRender = coverOneSampleTarget;
    bindScreenCopy(material);
    bindScreenCopy(material);
    material.onBeforeRender(
      {} as THREE.WebGLRenderer,
      new THREE.Scene(),
      new THREE.Camera(),
      null!,
      new THREE.Mesh(),
      null!
    );
    expect(coverOneSampleTarget).toHaveBeenCalledTimes(1);
  });
});
