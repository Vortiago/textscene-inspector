/**
 * Portions ported from Godot Engine, used under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 * See THIRD-PARTY-NOTICES.md.
 */

import { MAX_DIRECTIONAL_LIGHTS } from '../../godot/rendering/lights/directionalShadow.js';
import { loweredTemplateText } from './loweredTemplates.js';
import { TEMPLATE_FILES } from './templateFiles.generated.js';
import { AREA_LIGHT_EDITS, AREA_LIGHT_FILES } from './areaLightTemplate.js';
import { CLUSTER_EDITS, CLUSTER_LAYOUT, ClusterLayout } from './clusterTemplate.js';
import type { TemplateEdit } from './templateEdit.js';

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
	} else {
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

/** Three keeps a sampler's state on its texture, so a projector reads its own view of the decal atlas. */
const PROJECTOR_SAMPLE: TemplateEdit = {
  godot: 'sampler2D(decal_atlas_srgb, light_projector_sampler)',
  edited: 'sampler2D(light_projector_atlas, light_projector_sampler)',
};

/** The view `PROJECTOR_SAMPLE` reads, on the sampler's line so every later line keeps Godot's number. */
const projectorTexture = (binding: number): TemplateEdit => ({
  godot: `layout(set = 1, binding = ${binding}) uniform sampler light_projector_sampler;\n`,
  edited: `layout(set = 1, binding = ${binding}) uniform sampler light_projector_sampler; uniform texture2D light_projector_atlas;\n`,
});

/** Only VoxelGI or SDFGI, never drawn here, sets the flag (`render_forward_clustered.cpp:1022`). */
const NO_GI_BUFFERS: TemplateEdit = {
  godot:
    'if (!sc_use_forward_gi() && bool(instances.data[instance_index].flags & INSTANCE_FLAGS_USE_GI_BUFFERS)) {',
  edited: 'if (false) {',
};

/** Folds the decal loop as Godot's mobile `sc_decals` does (`scene_forward_mobile.glsl:1479`). */
const DECALS_WHEN_DRAWN: TemplateEdit = {
  godot: '\t{\n\n\t\tuint cluster_decal_offset =',
  edited: '\tif (sc_draws_decals) {\n\n\t\tuint cluster_decal_offset =',
};

/** `scene_forward_mobile.glsl:1770` */
const PROBES_WHEN_HELD: TemplateEdit = {
  godot: '\t{\n\n\t\tvec4 reflection_accum =',
  edited: '\tif (sc_draws_reflection_probes) {\n\n\t\tvec4 reflection_accum =',
};

// Only per-pixel lighting needs a different program when a second sun arrives.
const DIRECTIONAL_LIMIT: TemplateEdit = {
  godot: '#include "scene_forward_clustered_inc.glsl"\n\n\n\n',
  edited:
    '#include "scene_forward_clustered_inc.glsl"\n' +
    '#if !defined(MODE_RENDER_DEPTH) && !defined(MODE_UNSHADED) && !defined(USE_VERTEX_LIGHTING)\n' +
    'layout(constant_id = 5) const uint sc_directional_light_limit = MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS;\n' +
    '#endif\n',
};

// scene_forward_clustered.glsl:2282-2286,2525-2529
function directionalLoop(limit: number | string): string {
  return `for (uint i = 0; i < ${limit}; i++) {\n\t\t\tif (i >= scene_data.directional_light_count)`;
}

const DIRECTIONAL_LOOPS: TemplateEdit = {
  godot: directionalLoop(MAX_DIRECTIONAL_LIGHTS),
  edited: directionalLoop('sc_directional_light_limit'),
};

// Both stages share this include. Vertex lighting walks these clusters before interpolation.
const POSITIONAL_LIGHTS: TemplateEdit = {
  godot: 'draw_call;\n\n\n\n',
  edited:
    'draw_call;\n' +
    '#if !defined(MODE_RENDER_DEPTH) && !defined(MODE_UNSHADED)\n' +
    'layout(constant_id = 6) const bool sc_draws_positional_lights = true;\n' +
    '#endif\n',
};

// scene_forward_clustered.glsl:555,590,2652,2713
function positionalLoop(declaration: string): TemplateEdit {
  return {
    godot: '\t{\n' + declaration,
    edited: '\tif (sc_draws_positional_lights) {\n' + declaration,
  };
}

/** The constants the folds read, on a line Godot has so every later line keeps its number. */
const DRAWN_ELEMENT_CONSTANTS: TemplateEdit = {
  godot: 'layout(constant_id = 2) const bool sc_emulate_point_size = false;\n',
  edited:
    'layout(constant_id = 2) const bool sc_emulate_point_size = false; ' +
    'layout(constant_id = 3) const bool sc_draws_decals = false; ' +
    'layout(constant_id = 4) const bool sc_draws_reflection_probes = false; ' +
    `layout(constant_id = 7) const uint ${CLUSTER_LAYOUT} = ${ClusterLayout.LISTS}u;\n`,
};

/** Every variant's Params holds the light list (ADR-0111). `} params;` keeps the file's line count. */
const DRAW_LIGHTS_IN_PARAMS: TemplateEdit = {
  godot: `	vec4 modulation;
	uvec4 lights;
#endif
}
params;

`,
  edited: `	vec4 modulation;
	uvec4 lights;
#else
	uint flags; uvec4 lights;
#endif
} params;
`,
};

/** The light list and count from Params, not the per-pixel varying: a per-pixel index gathers (ADR-0111). */
const LIGHTS_FROM_PARAMS: readonly TemplateEdit[] = [
  { godot: 'layout(location = 4) out flat uvec4 varying_C;\n', edited: '\n' },
  { godot: '\tvarying_C = read_draw_data_lights;\n', edited: '\n' },
  { godot: 'layout(location = 4) in flat uvec4 varying_C;\n', edited: '\n' },
  {
    godot: '#define read_draw_data_lights varying_C\n',
    edited: '#define read_draw_data_lights params.lights\n',
  },
  {
    godot: 'uint light_count = read_draw_data_flags & 15u;',
    edited: 'uint light_count = params.flags & 15u;',
  },
  {
    godot: 'bool(read_draw_data_flags & (INSTANCE_FLAGS_SHADOW_MASKED << i))',
    edited: 'bool(params.flags & (INSTANCE_FLAGS_SHADOW_MASKED << i))',
  },
];

/** Light blending only writes RGB. Keep custom light code and its derivatives in their original lanes. */
const ALPHA_WEIGHTED_RGB: TemplateEdit = {
  godot: '\tif (sc_use_lighting()) {',
  edited: `#if defined(SOURCE_ALPHA_WEIGHTS_RGB) && !defined(LIGHT_CODE_USED) && !defined(MODE_LIGHT_ONLY)
	if (sc_use_lighting() && color.a != 0.0) {
#else
	if (sc_use_lighting()) {
#endif`,
};

/** The atlas has one level. An explicit read needs no derivatives across the lighting branch. */
const SHADOW_BASE_LEVEL: TemplateEdit = {
  godot: 'texture(sampler2D(shadow_atlas_texture, shadow_sampler), unit_p.xy).r',
  edited: 'textureLod(sampler2D(shadow_atlas_texture, shadow_sampler), unit_p.xy, 0.0).r',
};

/** The edits that keep Godot's 4.6.3 pixels on WebGL 2. */
const PORT_EDITS: Readonly<Record<string, readonly TemplateEdit[]>> = {
  'canvas.glsl': [PCF_TAPS_AS_LOOP, ...LIGHTS_FROM_PARAMS, ALPHA_WEIGHTED_RGB, SHADOW_BASE_LEVEL],
  'canvas_uniforms_inc.glsl': [DRAW_LIGHTS_IN_PARAMS],
  'scene_forward_lights_inc.glsl': [PROJECTOR_SAMPLE],
  'forward_clustered/scene_forward_clustered.glsl': [
    NO_GI_BUFFERS,
    DECALS_WHEN_DRAWN,
    PROBES_WHEN_HELD,
    DIRECTIONAL_LIMIT,
    DIRECTIONAL_LOOPS,
    positionalLoop('\n\t\tuint cluster_omni_offset ='),
    positionalLoop('\t\tuint cluster_spot_offset ='),
    positionalLoop('\n\t\tuint cluster_spot_offset ='),
  ],
  'forward_clustered/scene_forward_clustered_inc.glsl': [
    projectorTexture(11),
    DRAWN_ELEMENT_CONSTANTS,
    POSITIONAL_LIGHTS,
  ],
  'forward_mobile/scene_forward_mobile_inc.glsl': [projectorTexture(12)],
};

/** Each file's edits from every list, in the order of the lists. */
function joinedEdits(
  ...lists: readonly Readonly<Record<string, readonly TemplateEdit[]>>[]
): Record<string, TemplateEdit[]> {
  const joined: Record<string, TemplateEdit[]> = {};
  for (const list of lists)
    for (const [path, edits] of Object.entries(list)) (joined[path] ??= []).push(...edits);
  return joined;
}

const EDITS = joinedEdits(PORT_EDITS, AREA_LIGHT_EDITS, CLUSTER_EDITS);

/** `text` of the template at `path` with each edit at every place; throws when its Godot text is gone. */
function editedText(path: string, text: string, edits: readonly TemplateEdit[]): string {
  return edits.reduce((edited, { godot, edited: replacement }) => {
    if (!edited.includes(godot))
      throw new Error(`expected ${path} to hold the text an edit replaces, found none: ${godot.trim()}`);
    return edited.replaceAll(godot, () => replacement);
  }, text);
}

const EDITED_FILES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(EDITS).map(([path, edits]) => [path, editedText(path, TEMPLATE_FILES[path]!, edits)])
);

/** The template at `path` as the translator reads it, or undefined when Godot has none and none lowers it. */
export const templateText = (path: string): string | undefined =>
  EDITED_FILES[path] ?? TEMPLATE_FILES[path] ?? AREA_LIGHT_FILES[path] ?? loweredTemplateText(path);
