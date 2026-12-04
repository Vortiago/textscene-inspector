import * as THREE from 'three';
import { defaultGlobalShaderUniforms, textToVariant } from '@textscene/three-godot-shaders';

/** A scene's global as the page draws it: a texture from its texels, else the Variant of its text. */
function globalValue({ texture, value }) {
  if (!texture) return textToVariant(value);
  const drawn = new THREE.DataTexture(Uint8Array.from(texture.texels.flat()), texture.width, texture.height);
  drawn.needsUpdate = true;
  return drawn;
}

/** `draw(spec)` with the scene's globals and overrides added to the buffer the page draws with, then removed. */
export function withSceneGlobals(draw) {
  return (spec) => {
    const { parameters } = defaultGlobalShaderUniforms();
    const globals = spec.globals ?? [];
    for (const global of globals) parameters.add(global.name, global.type, globalValue(global));
    for (const override of spec.overrides ?? []) parameters.setOverride(override.name, globalValue(override));
    try {
      return draw(spec);
    } finally {
      for (const global of globals) parameters.remove(global.name);
    }
  };
}
