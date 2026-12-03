import { TEMPLATE_FILES } from './templateFiles.generated.js';

/** A template the previewer draws in place of Godot's, and the file of Godot's it lowers. */
interface LoweredTemplate {
  readonly lowers: string;
  readonly text: string;
}

/** One exact span of Godot's text and what takes its place, so a change in Godot's text fails loudly. */
type Replacement = readonly [from: string, to: string];

function lowered(file: string, replacements: readonly Replacement[]): LoweredTemplate {
  let text = TEMPLATE_FILES[file]!;
  for (const [from, to] of replacements) {
    const at = text.indexOf(from);
    if (at === -1 || text.indexOf(from, at + 1) !== -1)
      throw new Error(`expected ${file} to hold this text once:\n${from}`);
    text = text.slice(0, at) + to + text.slice(at + from.length);
  }
  return { lowers: file, text };
}

const EMIT_SUBPARTICLE_BODY = `	bool valid = false;

	int dst_index = atomicAdd(dst_particles.particle_count, 1);

	if (dst_index >= dst_particles.particle_max) {
		atomicAdd(dst_particles.particle_count, -1);
		return false;
	}

	dst_particles.data[dst_index].xform = p_xform;
	dst_particles.data[dst_index].velocity = p_velocity;
	dst_particles.data[dst_index].color = p_color;
	dst_particles.data[dst_index].custom = p_custom;
	dst_particles.data[dst_index].flags = p_flags;

	return true;
}
`;

const EMIT_SUBPARTICLE_HEAD =
  'bool emit_subparticle(mat4 p_xform, vec3 p_velocity, vec4 p_color, vec4 p_custom, uint p_flags) {\n';

const SOURCE_INDEX = 'int src_index = atomicAdd(src_particles.particle_count, -1) - 1;';

const PUSH_END = '	bool trail_pass;\n}\nparams;\n';

const MAIN_END = `	PARTICLE.flags &= ~PARTICLE_FLAG_ACTIVE;
	if (particle_active) {
		PARTICLE.flags |= PARTICLE_FLAG_ACTIVE;
	}
}
`;

/** The flag a captured emission's element carries, above every `EMISSION_FLAG_*`. */
export const EMISSION_CAPTURED = 0x80000000;

/**
 * WebGL 2 has no atomics, so a step neither appends an emission nor takes one by an atomic count.
 * The step answers `can_emit` for an emission, and a sub-emitter's particle takes the emission at
 * its own index from the end: the order lavapipe's atomics run in, while every particle before it
 * is free, as in the clearing step a sub-emitter consumes in (`particles_storage.cpp:1130-1151`).
 */
const PARTICLES_STEP = lowered('particles.glsl', [
  [EMIT_SUBPARTICLE_BODY, '	return true;\n}\n'],
  [SOURCE_INDEX, 'int src_index = src_particles.particle_count - 1 - int(index);'],
]);

/**
 * The step again, its element holding the emission of the call `params.emission_wanted` names in
 * place of the particle, flagged with `EMISSION_CAPTURED`, or no flag for no such call.
 */
const PARTICLES_EMISSION_CAPTURE = lowered('particles.glsl', [
  [PUSH_END, '	bool trail_pass;\n	uint emission_wanted;\n}\nparams;\n'],
  [
    EMIT_SUBPARTICLE_HEAD,
    `uint emission_calls = 0u;
bool emission_captured = false;
ParticleEmission emission;

${EMIT_SUBPARTICLE_HEAD}`,
  ],
  [
    EMIT_SUBPARTICLE_BODY,
    `	if (emission_calls == params.emission_wanted) {
		emission_captured = true;
		emission.xform = p_xform;
		emission.velocity = p_velocity;
		emission.color = p_color;
		emission.custom = p_custom;
		emission.flags = p_flags;
	}
	emission_calls++;
	return true;
}
`,
  ],
  [SOURCE_INDEX, 'int src_index = src_particles.particle_count - 1 - int(index);'],
  [
    MAIN_END,
    `	PARTICLE.xform = emission.xform;
	PARTICLE.velocity = emission.velocity;
	PARTICLE.color = emission.color;
	PARTICLE.custom = emission.custom;
	PARTICLE.flags = emission_captured ? (emission.flags | ${EMISSION_CAPTURED}u) : 0u;
}
`,
  ],
]);

/** The particles step the previewer draws, and the pass that reads one emission of each particle. */
export const PARTICLES_STEP_TEMPLATE = 'particles.step.glsl';
export const PARTICLES_EMISSION_TEMPLATE = 'particles.emission.glsl';

const LOWERED_TEMPLATES: Readonly<Record<string, LoweredTemplate>> = {
  [PARTICLES_STEP_TEMPLATE]: PARTICLES_STEP,
  [PARTICLES_EMISSION_TEMPLATE]: PARTICLES_EMISSION_CAPTURE,
};

/** The text of a template file, Godot's or a lowered one. */
export function templateFile(path: string): string | undefined {
  return TEMPLATE_FILES[path] ?? LOWERED_TEMPLATES[path]?.text;
}

/** The file of Godot's a template is, or lowers. */
export function godotTemplateOf(path: string): string {
  return LOWERED_TEMPLATES[path]?.lowers ?? path;
}
