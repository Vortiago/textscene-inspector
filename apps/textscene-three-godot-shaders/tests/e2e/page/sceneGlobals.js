import { defaultGlobalShaderUniforms, textToVariant } from '@textscene/three-godot-shaders';
import { dataTexture } from './dataTexture.js';

/** A scene's global as the page draws it: a texture from its texels, else the Variant of its text. */
function globalValue({ texture, value }) {
  return texture ? dataTexture(texture) : textToVariant(value);
}

/** `draw(spec)` with the scene's globals and overrides in the page's buffer, removed and freed after. */
export function withSceneGlobals(draw) {
  return (spec) => {
    const { parameters } = defaultGlobalShaderUniforms();
    const globals = (spec.globals ?? []).map((global) => ({ ...global, value: globalValue(global) }));
    const overrides = (spec.overrides ?? []).map((override) => ({
      ...override,
      value: globalValue(override),
    }));
    for (const { name, type, value } of globals) parameters.add(name, type, value);
    for (const { name, value } of overrides) parameters.setOverride(name, value);
    try {
      return draw(spec);
    } finally {
      for (const { name } of globals) parameters.remove(name);
      for (const { value } of [...globals, ...overrides]) if (value.isTexture) value.dispose();
    }
  };
}
