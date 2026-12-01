import * as THREE from 'three';
import { skyMaterialShader, textToVariant, transpileSky } from '@textscene/three-godot-shaders';
import { lightAxis, linear } from './godotView.js';

/** A sun as the sky reads it (`sky.cpp:1069-1097`), from its rotation, colour, energy and angular size in degrees. */
export function skyLight({ rotation, color, energy, size }) {
  return {
    direction: lightAxis(rotation),
    energy,
    color: linear(color),
    size: THREE.MathUtils.degToRad(size),
  };
}

/** The sky shader Godot generates for a sky material class with `properties`, transpiled for `pass`. */
export function skyOfMaterial({ class: className, properties }, pass) {
  const variants = Object.fromEntries(
    Object.entries(properties).map(([name, text]) => [name, textToVariant(text)])
  );
  const shader = skyMaterialShader(className, { properties: variants, textures: new Set() });
  if (!shader) throw new Error(`expected a sky material class, got ${className}`);
  const sky = transpileSky(shader.code, { pass });
  for (const [name, value] of Object.entries(shader.parameters)) sky.parameters.get(name)?.set(value);
  return sky;
}
