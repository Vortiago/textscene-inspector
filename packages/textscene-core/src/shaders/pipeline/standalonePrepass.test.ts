import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { LAST_OPAQUE_STEP } from '../../godot/rendering/forwardClustered.js';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { installGodotShading } from '../godotShading.js';
import { setNormalRoughnessDraw } from './normalRoughnessDraws.js';
import { createLastOpaqueSentinel } from './opaqueSentinel.js';
import { prepassView } from './prepassView.js';
import { StandalonePrepass } from './standalonePrepass.js';

async function host(fallback = false, samples = 0) {
  const { renderer } = await testRenderer();
  installGodotShading(renderer);
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 4;
  const scene = new THREE.Scene();
  const surface = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const registered = new THREE.MeshNormalMaterial();
  const custom = new THREE.MeshNormalMaterial();
  const prepass = new StandalonePrepass(
    fallback ? (material) => (material.visible ? { material: custom } : null) : undefined
  );
  const world = new THREE.WebGLRenderTarget(32, 16, { samples });
  if (samples) Object.assign(renderer.properties.get(world) as object, { __useRenderToTexture: false });
  world.depthTexture = new THREE.DepthTexture(32, 16, THREE.FloatType);
  const drawn: THREE.Material[] = [];
  const reads: THREE.Texture[] = [];
  for (const material of [surface.material, registered, custom]) {
    material.onBeforeRender = () => {
      drawn.push(material);
    };
  }
  const last = createLastOpaqueSentinel('BackBuffers', LAST_OPAQUE_STEP.backBufferCopy, (gl, root, view) => {
    prepass.draw(gl, root, view, (_renderer, draw) => draw());
    reads.push(prepassView().buffers!.frameDepth);
  });
  scene.add(surface, last);
  renderer.setRenderTarget(world);
  onTestFinished(() => {
    last.dispose();
    prepass.dispose();
    surface.geometry.dispose();
    for (const material of [surface.material, registered, custom]) material.dispose();
    world.dispose();
  });
  return { surface, registered, custom, world, reads, drawn, render: () => renderer.render(scene, camera) };
}

describe('normal-roughness for a host with only the back buffers', () => {
  it('prefers the registered variant and never overwrites the completed world depth', async () => {
    const { surface, registered, world, reads, drawn, render } = await host(true);
    setNormalRoughnessDraw(surface.material, { material: registered });
    render();
    expect(drawn).toEqual([surface.material, registered]);
    expect(reads[0]).toBeInstanceOf(THREE.DepthTexture);
    expect(reads[0]).not.toBe(world.depthTexture);
  });

  it('skips a surface without a normal variant instead of drawing its colour into the buffer', async () => {
    const { surface, drawn, render } = await host();
    render();
    expect(drawn).toEqual([surface.material]);
  });

  it('uses the host fallback when a live material loses its registered draw', async () => {
    const { surface, registered, custom, drawn, render } = await host(true);
    setNormalRoughnessDraw(surface.material, { material: registered });
    render();
    setNormalRoughnessDraw(surface.material, null);
    render();
    expect(drawn).toEqual([surface.material, registered, surface.material, custom]);
  });

  it('keeps the selected draw for every sample and picks up a visibility change on the next render', async () => {
    const { surface, custom, drawn, render } = await host(true, 4);
    custom.onBeforeRender = () => {
      drawn.push(custom);
      surface.material.visible = false;
    };
    render();
    expect(drawn).toEqual([surface.material, custom, custom, custom, custom]);
    drawn.length = 0;
    render();
    expect(drawn).toHaveLength(0);
  });
});
