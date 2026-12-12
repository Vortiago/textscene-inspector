import * as THREE from 'three';
import {
  bakeSkyRadiance,
  bindRadiance,
  disposeSky,
  SkyResolutionPasses,
  transpileSky,
  writeSkyBindings,
} from '@textscene/three-godot-shaders';
import { framePixels } from './framePixels.js';
import { displayRenderer, godotCamera, linear, shaderTime } from './godotView.js';
import { skyLight, skyOfMaterial } from './skyDraw.js';
import { withSceneGlobals } from './sceneGlobals.js';

/** The sky's own radiance, baked from its octmap pass as Godot bakes it (`sky.cpp:1273`), lit by `lights`. */
const radianceOf = (source, lights) =>
  bakeSkyRadiance(displayRenderer, transpileSky(source, { pass: 'octmap' }), { lights });

/** The sky of a scene's shader, or of its sky material class through the shader Godot generates for it. */
const sceneSky = ({ source, material }) => (material ? skyOfMaterial(material) : transpileSky(source));

/** The pixels of `scene`'s sky, or `{ error }` when the transpilation refuses it. */
function drawSky(spec) {
  let sky;
  try {
    sky = sceneSky(spec);
  } catch (error) {
    return { error: String(error.message ?? error) };
  }
  const { width, height } = spec;
  const camera = godotCamera(spec);
  const fog = spec.fog && {
    lightColor: linear(spec.fog.color),
    lightEnergy: spec.fog.energy,
    sunScatter: spec.fog.sunScatter,
    skyAffect: spec.fog.skyAffect,
    aerialPerspective: spec.fog.aerialPerspective,
    density: 0.01,
  };
  const lights = spec.lights.map(skyLight);
  const baked = spec.readsRadiance ? radianceOf(spec.source, lights) : null;
  if (baked) bindRadiance(sky, baked.radiance.layers);
  writeSkyBindings(sky, {
    camera,
    time: shaderTime(spec.clock),
    brightness: 1,
    fog,
    lights,
    ...(baked && { borderSize: 1 - 2 * baked.radiance.borderSize }),
  });
  const passes = new SkyResolutionPasses(sky);
  passes.draw(displayRenderer, camera, new THREE.Vector2(width, height));
  const scene = new THREE.Scene();
  scene.add(sky.mesh);
  const pixels = framePixels(displayRenderer, scene, camera, {
    width,
    height,
    colorSpace: THREE.SRGBColorSpace,
  });
  passes.dispose();
  baked?.dispose();
  disposeSky(sky);
  return { pixels: Array.from(opaque(pixels)) };
}

/** Godot's viewport with no transparent background reads opaque, and the sky writes alpha 0. */
function opaque(pixels) {
  for (let alpha = 3; alpha < pixels.length; alpha += 4) pixels[alpha] = 255;
  return pixels;
}

globalThis.drawSky = withSceneGlobals(drawSky);
