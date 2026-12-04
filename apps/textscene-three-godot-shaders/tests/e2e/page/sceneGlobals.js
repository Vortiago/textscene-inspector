import { defaultGlobalShaderUniforms, textToVariant } from '@textscene/three-godot-shaders';
import { dataTexture } from './dataTexture.js';

/** A scene's global as the page draws it: a texture from its texels, else the Variant of its text. */
function globalValue({ texture, value }) {
  return texture ? dataTexture(texture) : textToVariant(value);
}

/** `draw(spec)` with the scene's globals and overrides in the page's buffer, removed after. */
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
