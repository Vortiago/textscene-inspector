import { loweredTemplateText } from './loweredTemplates.js';
import { TEMPLATE_FILES } from './templateFiles.generated.js';

/** Godot's text and the text that replaces it, which must draw the same pixels. */
interface TemplateEdit {
  readonly godot: string;
  readonly edited: string;
}

/** canvas.glsl:507-535 as one loop with the same sums: SwiftShader spills on 18 taps (ADR-0106). */
const PCF_TAPS_AS_LOOP: TemplateEdit = {
  godot: `	} else if (shadow_mode == LIGHT_FLAGS_SHADOW_PCF5) {
		vec4 shadow_pixel_size = vec4(light_array.data[light_base].shadow_pixel_size, 0.0, 0.0, 0.0);
		shadow = 0.0;
		shadow += texture_shadow(shadow_uv - shadow_pixel_size * 2.0);
		shadow += texture_shadow(shadow_uv - shadow_pixel_size);
		shadow += texture_shadow(shadow_uv);
		shadow += texture_shadow(shadow_uv + shadow_pixel_size);
		shadow += texture_shadow(shadow_uv + shadow_pixel_size * 2.0);
		shadow /= 5.0;
	} else { //PCF13
		vec4 shadow_pixel_size = vec4(light_array.data[light_base].shadow_pixel_size, 0.0, 0.0, 0.0);
		shadow = 0.0;
		shadow += texture_shadow(shadow_uv - shadow_pixel_size * 6.0);
		shadow += texture_shadow(shadow_uv - shadow_pixel_size * 5.0);
		shadow += texture_shadow(shadow_uv - shadow_pixel_size * 4.0);
		shadow += texture_shadow(shadow_uv - shadow_pixel_size * 3.0);
		shadow += texture_shadow(shadow_uv - shadow_pixel_size * 2.0);
		shadow += texture_shadow(shadow_uv - shadow_pixel_size);
		shadow += texture_shadow(shadow_uv);
		shadow += texture_shadow(shadow_uv + shadow_pixel_size);
		shadow += texture_shadow(shadow_uv + shadow_pixel_size * 2.0);
		shadow += texture_shadow(shadow_uv + shadow_pixel_size * 3.0);
		shadow += texture_shadow(shadow_uv + shadow_pixel_size * 4.0);
		shadow += texture_shadow(shadow_uv + shadow_pixel_size * 5.0);
		shadow += texture_shadow(shadow_uv + shadow_pixel_size * 6.0);
		shadow /= 13.0;
	}
`,
  edited: `	} else {
		int reach = shadow_mode == LIGHT_FLAGS_SHADOW_PCF5 ? 2 : 6;
		vec4 shadow_pixel_size = vec4(light_array.data[light_base].shadow_pixel_size, 0.0, 0.0, 0.0);
		shadow = 0.0;
		for (int tap = -reach; tap <= reach; tap++) {
			shadow += texture_shadow(shadow_uv + shadow_pixel_size * float(tap));
		}
		shadow /= float(2 * reach + 1);
	}
`,
};

const EDITS: Readonly<Record<string, readonly TemplateEdit[]>> = { 'canvas.glsl': [PCF_TAPS_AS_LOOP] };

/** `text` of the template at `path` with each of `edits`; throws when Godot's text for one is gone. */
function editedText(path: string, text: string, edits: readonly TemplateEdit[]): string {
  return edits.reduce((edited, { godot, edited: replacement }) => {
    if (!edited.includes(godot))
      throw new Error(`expected ${path} to hold the text an edit replaces, found none: ${godot.trim()}`);
    return edited.replace(godot, () => replacement);
  }, text);
}

const EDITED_FILES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(EDITS).map(([path, edits]) => [path, editedText(path, TEMPLATE_FILES[path]!, edits)])
);

/** The template at `path` as the translator reads it, or undefined when Godot has none and none lowers it. */
export const templateText = (path: string): string | undefined =>
  EDITED_FILES[path] ?? TEMPLATE_FILES[path] ?? loweredTemplateText(path);
