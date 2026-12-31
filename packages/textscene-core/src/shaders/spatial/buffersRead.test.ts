import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generatedMaterial } from '../material/baseMaterialShader.js';
import { buffersRead, readScratch, setDepthVertex } from './buffersRead.js';
import { withGodotAttributes } from './meshAttributes.js';
import { needsClampedTwin } from './storedSampler.js';
import { disposeSpatial, transpileSpatial } from './transpileSpatial.js';

describe('depth readers of the current view', () => {
  function readers() {
    const camera = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 20);
    camera.position.z = 5;
    camera.updateMatrixWorld();
    const scene = new THREE.Scene();
    const target = new THREE.WebGLRenderTarget(800, 600);
    const scratch = readScratch();
    const { surface, depthVertex } = generatedMaterial(
      'StandardMaterial3D',
      { proximity_fade_enabled: 'true' },
      {}
    );
    const fade = transpileSpatial(surface.code);
    const quad = withGodotAttributes(new THREE.PlaneGeometry());
    const mesh = new THREE.Mesh(quad, fade.material);
    scene.add(mesh);
    const read = () => buffersRead(scene, camera, scratch, target);
    return { read, mesh, fade, depthVertex: depthVertex! };
  }

  it('starts with a full frame until the generator identifies the vertex path', () => {
    const { read, fade, depthVertex } = readers();
    expect(read().depthRegions).toBeNull();
    setDepthVertex(fade.material, depthVertex);
    expect(read().depthRegions).toHaveLength(1);
    disposeSpatial(fade);
  });

  it('does not let the bounds of a previous camera layer affect the next copy', () => {
    const { read, mesh, fade, depthVertex } = readers();
    setDepthVertex(fade.material, depthVertex);
    expect(read().depthRegions).toHaveLength(1);
    mesh.layers.set(2);
    expect(read().hints.has('hint_depth_texture')).toBe(false);
    expect(read().depthRegions).toBeNull();
    mesh.layers.set(0);
    expect(read().depthRegions).toHaveLength(1);
    disposeSpatial(fade);
  });

  it('cannot revive a disposed reader', () => {
    const { read, fade, depthVertex } = readers();
    disposeSpatial(fade);
    setDepthVertex(fade.material, depthVertex);
    expect(read().hints.has('hint_depth_texture')).toBe(false);
    expect(read().depthRegions).toBeNull();
  });
});

/** A spatial shader that reads `hint` anisotropically through one uniform of each wrap in `repeats`. */
function anisotropicReader(hint: string, ...repeats: readonly string[]): string {
  const uniforms = repeats.map(
    (repeat, index) =>
      `uniform sampler2D read${index} : ${hint}, filter_linear_mipmap_anisotropic, ${repeat};`
  );
  const reads = repeats.map((_, index) => `texture(read${index}, SCREEN_UV).rgb`).join(' + ');
  return `shader_type spatial;\nrender_mode unshaded;\n${uniforms.join('\n')}\nvoid fragment() {\n\tALBEDO = ${reads};\n}\n`;
}

/** What a camera sees read in a scene of one quad for each of `sources`. */
function frameRead(...sources: readonly string[]) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 2;
  camera.updateMatrixWorld();
  const scene = new THREE.Scene();
  for (const source of sources)
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), transpileSpatial(source).material));
  scene.updateMatrixWorld();
  return buffersRead(scene, camera, readScratch()).samplers;
}

describe('the samplers a frame reads its back buffers with', () => {
  it('keep each buffer apart, so a repeating screen read leaves a clamped depth read clamped', () => {
    const samplers = frameRead(
      anisotropicReader('hint_screen_texture', 'repeat_enable'),
      anisotropicReader('hint_depth_texture', 'repeat_disable')
    );

    expect(samplers.hint_depth_texture).toMatchObject({ repeats: false, clamps: true });
  });

  it('ask for a clamped twin of a buffer one shader reads with both wraps', () => {
    const samplers = frameRead(anisotropicReader('hint_screen_texture', 'repeat_enable', 'repeat_disable'));

    expect(needsClampedTwin(samplers.hint_screen_texture)).toBe(true);
  });

  it('ask for a clamped twin of a buffer two shaders read with a wrap each', () => {
    const samplers = frameRead(
      anisotropicReader('hint_normal_roughness_texture', 'repeat_enable'),
      anisotropicReader('hint_normal_roughness_texture', 'repeat_disable')
    );

    expect(needsClampedTwin(samplers.hint_normal_roughness_texture)).toBe(true);
  });

  it('ask for no twin of a buffer read with one wrap', () => {
    const samplers = frameRead(anisotropicReader('hint_screen_texture', 'repeat_disable', 'repeat_disable'));

    expect(needsClampedTwin(samplers.hint_screen_texture)).toBe(false);
  });

  it('ask for no twin for a uniform the shader declares but never reads (edge case)', () => {
    const unread =
      'uniform sampler2D unread : hint_screen_texture, filter_linear_mipmap_anisotropic, repeat_disable;\n';
    const source = anisotropicReader('hint_screen_texture', 'repeat_enable').replace(
      'void fragment',
      unread + 'void fragment'
    );

    const samplers = frameRead(source);

    expect(needsClampedTwin(samplers.hint_screen_texture)).toBe(false);
  });
});
