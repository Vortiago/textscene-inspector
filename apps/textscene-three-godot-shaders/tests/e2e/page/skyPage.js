import * as THREE from 'three';
import {
  bakeSkyRadiance,
  bindRadiance,
  skyMaterialShader,
  SkyResolutionPasses,
  textToVariant,
  transpileSky,
  writeSkyBindings,
} from '@textscene/three-godot-shaders';
import { framePixels } from './framePixels.js';
import { displayRenderer, godotCamera, lightAxis, linear, shaderTime } from './godotView.js';

function skyLight(light) {
  const direction = lightAxis(light.rotation);
  const color = linear(light.color);
  return { direction, energy: light.energy, color, size: THREE.MathUtils.degToRad(light.size) };
}

/** The sky's own radiance, baked from its octmap pass as Godot bakes it (`sky.cpp:1273`), lit by `lights`. */
const radianceOf = (source, lights) =>
  bakeSkyRadiance(displayRenderer, transpileSky(source, { pass: 'octmap' }), { lights });

/** The sky of a scene's shader, or of its sky material class through the shader Godot generates for it. */
function sceneSky({ source, material }) {
  if (!material) return transpileSky(source);
  const properties = Object.fromEntries(
    Object.entries(material.properties).map(([name, text]) => [name, textToVariant(text)])
  );
  const shader = skyMaterialShader(material.class, { properties, textures: new Set() });
  if (!shader) throw new Error(`expected a sky material class, got ${material.class}`);
  const sky = transpileSky(shader.code);
  for (const [name, value] of Object.entries(shader.parameters)) sky.parameters.get(name)?.set(value);
  return sky;
}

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
  for (const draw of [sky, sky.half, sky.quarter]) if (draw) disposeDraw(draw);
  return { pixels: Array.from(opaque(pixels)) };
}

function disposeDraw(draw) {
  draw.mesh.geometry.dispose();
  draw.mesh.material.dispose();
}

/** Godot's viewport with no transparent background reads opaque, and the sky writes alpha 0. */
function opaque(pixels) {
  for (let alpha = 3; alpha < pixels.length; alpha += 4) pixels[alpha] = 255;
  return pixels;
}

globalThis.drawSky = drawSky;
