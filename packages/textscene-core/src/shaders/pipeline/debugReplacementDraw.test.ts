import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { installDebugReplacementDraw } from './debugReplacementDraw.js';
import { drawWithDebugSurfaces, setDebugReplacements } from './debugSurfaces.js';

type DrawArgs = Parameters<THREE.WebGLRenderer['renderBufferDirect']>;

/** A renderer that records the material of each draw. */
function recordingRenderer() {
  const materials: THREE.Material[] = [];
  const renderer = {
    renderBufferDirect: (...[, , , material]: DrawArgs) => void materials.push(material),
  } as unknown as THREE.WebGLRenderer;
  installDebugReplacementDraw(renderer);
  const draw = (material: THREE.Material) =>
    renderer.renderBufferDirect(
      ...([null, null, null, material, new THREE.Mesh(), null] as unknown as DrawArgs)
    );
  return { renderer, materials, draw };
}

function surfaceReplacedBy(replacement: THREE.Material): THREE.Material {
  const material = new THREE.MeshBasicMaterial();
  setDebugReplacements(material, () => ({ material: replacement, dispose: () => {} }));
  return material;
}

describe('installDebugReplacementDraw', () => {
  it('draws a surface with its replacement during the draw alone', () => {
    const { materials, draw } = recordingRenderer();
    const replacement = new THREE.MeshBasicMaterial();
    const surface = surfaceReplacedBy(replacement);
    drawWithDebugSurfaces('lighting', draw, surface);
    draw(surface);
    expect(materials).toEqual([replacement, surface]);
  });

  it('draws a material of no surface as it is (edge case)', () => {
    const { materials, draw } = recordingRenderer();
    const sky = new THREE.MeshBasicMaterial();
    drawWithDebugSurfaces('overdraw', draw, sky);
    expect(materials).toEqual([sky]);
  });

  it('runs the replacement’s own hook once, before its draw', () => {
    const { materials, draw } = recordingRenderer();
    const replacement = new THREE.MeshBasicMaterial();
    const drawsAtHook: number[] = [];
    replacement.onBeforeRender = () => void drawsAtHook.push(materials.length);
    drawWithDebugSurfaces('shadow-splits', draw, surfaceReplacedBy(replacement));
    expect(drawsAtHook).toEqual([0]);
  });

  it('wraps a renderer once, however often it is installed', () => {
    const { renderer } = recordingRenderer();
    const installed = renderer.renderBufferDirect;
    installDebugReplacementDraw(renderer);
    expect(renderer.renderBufferDirect).toBe(installed);
  });
});
