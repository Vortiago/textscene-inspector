import * as THREE from 'three';
import {
  beforeEachDraw,
  disposeSpatial,
  sceneOfDraw,
  transpileSpatial,
  withGodotAttributes,
  writeSpatialBindings,
} from '@textscene/three-godot-shaders';
import { framePixels } from './framePixels.js';
import { displayRenderer } from './godotView.js';

/** A user's mipmapped texture arrives after the material drew with Godot's default white. */
export function checkTextureSwap() {
  const spatial = transpileSpatial(`shader_type spatial;
    render_mode unshaded, cull_disabled;
    uniform sampler2D image : filter_linear_mipmap;
    uniform usampler2D ids : filter_nearest;
    void fragment() {
      vec4 texel = texture(image, UV);
      if (texture(ids, UV).r == 2u) texel = texel.bgra;
      ALBEDO = UV.x < 0.5 ? texel.rgb : texel.aaa;
    }`);
  const { material } = spatial;
  const image = spatial.parameters.get('image');
  const mesh = new THREE.Mesh(withGodotAttributes(new THREE.PlaneGeometry(2, 2)), material);
  const scene = new THREE.Scene().add(mesh);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 10);
  camera.position.z = 1;
  const view = {
    camera,
    width: 4,
    height: 4,
    time: 0,
    ambientLight: new THREE.Color(0, 0, 0),
    hasEnvironment: false,
    emissiveExposure: 1,
    directionalLights: [],
  };
  beforeEachDraw(spatial, (drawn) => writeSpatialBindings(spatial, sceneOfDraw(spatial, view, drawn)));
  // Three calls this after each node build, even when it can reuse a linked GL program.
  let builds = 0;
  material.onBeforeCompile = () => builds++;
  const white = [255, 255, 255];
  const textures = [];
  const bind = (format, texel) => {
    const bytes = new Uint8Array(texel.length * view.width * view.height);
    for (let offset = 0; offset < bytes.length; offset += texel.length) bytes.set(texel, offset);
    const texture = new THREE.DataTexture(bytes, view.width, view.height, format);
    texture.generateMipmaps = true;
    textures.push(texture);
    image.set(texture);
  };
  const draw = (rgb, alpha = 255) => {
    const pixels = framePixels(displayRenderer, scene, camera, view);
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const left = (offset / 4) % view.width < view.width / 2;
      const expected = left ? rgb : [alpha, alpha, alpha];
      const actual = pixels.slice(offset, offset + 3);
      if (actual.some((lane, index) => lane !== expected[index]))
        throw new Error(`Expected sampler ${left ? 'RGB' : 'alpha'} ${expected}, got ${actual}`);
    }
  };
  try {
    draw(white);
    bind(THREE.RGBAFormat, [0, 255, 0, 255]);
    // Have three look the program up even when the binding left the material version alone.
    material.needsUpdate = true;
    draw([0, 255, 0]);
    image.set(null);
    material.needsUpdate = true;
    draw(white);
    if (builds !== 1) throw new Error(`Expected one node build across texture swaps, got ${builds}`);
    // A change of channel count must work on the next draw without help from the host.
    bind(THREE.RedFormat, [255]);
    draw([255, 0, 0]);
    bind(THREE.RedFormat, [0]);
    draw([0, 0, 0]);
    bind(THREE.RGFormat, [255, 255]);
    draw([255, 255, 0]);
    const ids = spatial.parameters.get('ids');
    const swap = new THREE.DataTexture(
      new Uint32Array([2, 0, 0, 1]),
      1,
      1,
      THREE.RGBAIntegerFormat,
      THREE.UnsignedIntType
    );
    textures.push(swap);
    ids.set(swap);
    draw([0, 255, 255]);
    // Rebuilding the integer read must keep the material subscribed to the next edit of image.
    bind(THREE.RGBAFormat, [0, 0, 255, 0]);
    draw([255, 0, 0], 0);
    ids.set(null);
    draw([0, 0, 255], 0);
    // Three can draw a disposed material again while a copy still follows the uniforms.
    const copy = material.clone();
    try {
      material.dispose();
      ids.set(swap);
      draw([255, 0, 0], 0);
      ids.set(null);
      draw([0, 0, 255], 0);
      // Three can also compile a disposed material without calling its draw hook.
      material.dispose();
      displayRenderer.compile(scene, camera);
      const compiled = material.version;
      ids.set(swap);
      if (material.version === compiled) throw new Error('The precompiled material missed the integer edit');
      draw([255, 0, 0], 0);
      scene.remove(mesh);
      material.dispose();
      scene.add(new THREE.Mesh(mesh.geometry, copy));
      displayRenderer.compile(scene, camera);
      const removed = material.version;
      const retained = copy.version;
      ids.set(null);
      if (copy.version === retained) throw new Error('The remaining material missed the integer edit');
      if (material.version !== removed)
        throw new Error('A removed material still follows the integer sampler');
    } finally {
      copy.dispose();
    }
  } finally {
    disposeSpatial(spatial);
    mesh.geometry.dispose();
    for (const texture of textures) texture.dispose();
  }
}
