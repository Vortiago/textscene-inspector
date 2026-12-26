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
    uniform sampler2D image : source_color, filter_linear_mipmap;
    void fragment() { ALBEDO = texture(image, UV).rgb; }`);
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
  const texture = new THREE.DataTexture(
    new Uint8Array(4 * view.width * view.height),
    view.width,
    view.height
  );
  texture.generateMipmaps = true;
  const draw = (value) => {
    // Have three look the program up again even when the parameter left the material version alone.
    material.needsUpdate = true;
    const pixels = framePixels(displayRenderer, scene, camera, view);
    if (pixels.some((lane, index) => index % 4 !== 3 && lane !== value))
      throw new Error(`Expected the bound sampler to read ${value}, got ${pixels.slice(0, 4)}`);
  };
  try {
    draw(255);
    image.set(texture);
    draw(0);
    image.set(null);
    draw(255);
    if (builds !== 1) throw new Error(`Expected one node build across texture swaps, got ${builds}`);
  } finally {
    disposeSpatial(spatial);
    mesh.geometry.dispose();
    texture.dispose();
  }
}
