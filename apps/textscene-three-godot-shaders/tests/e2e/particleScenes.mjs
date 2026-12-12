import {
  GLOBAL_CELLS,
  GLOBAL_DECLARATIONS,
  GLOBAL_ROWS,
  PROJECT_GLOBALS,
  PROJECT_OVERRIDES,
} from './globalScenes.mjs';

/** Sixteen particles a scene, each at its own cell of a 4 by 4 grid that the camera frames. */
const EMITTER = {
  amount: 16,
  lifetime: 1,
  preprocess: 0.5,
  fixedFps: 30,
  explosiveness: 1,
  randomness: 0,
  seed: 7,
  quad: 0.75,
};

const SIZE = { width: 64, height: 64, chapter: 'particles.md' };

const CAMERA = { projection: 'orthogonal', size: 4, fov: 75, rotation: [0, 0, 0], position: [0, 0, 5] };

/** `start()` puts each particle at the cell of its `INDEX`, where a scene's values show as its colour. */
const PLACE = 'TRANSFORM[3].xyz = vec3(float(INDEX % 4u) - 1.5, float(INDEX / 4u) - 1.5, 0.0);';

/** A shader that places each particle, then runs `start` and `process`. */
const particlesShader = ({ start = '', process = '', head = '' }) => `shader_type particles;
${head}
void start() {
	${PLACE}
	${start}
}

void process() {
	${process}
}
`;

const PLACED_ROWS = ['shader_type particles', 'particles.start.TRANSFORM', 'particles.start.INDEX'];

const shown = (red, green, blue) => `COLOR = vec4(${red}, ${green}, ${blue}, 1.0);`;
const asFloat = (flag) => `(${flag} ? 1.0 : 0.25)`;

/** One scene of each group of built-ins, each shown in a channel of `COLOR`. */
const BUILT_IN_SCENES = [
  {
    name: 'particles-start-number',
    start: shown('float(NUMBER) / 16.0', 'LIFETIME * 0.5', 'DELTA * 10.0'),
    rows: [
      'particles.start.COLOR',
      'particles.start.NUMBER',
      'particles.start.LIFETIME',
      'particles.start.DELTA',
    ],
  },
  {
    name: 'particles-start-restart',
    start: shown(asFloat('RESTART_POSITION'), asFloat('RESTART_ROT_SCALE'), asFloat('RESTART_VELOCITY')),
    rows: [
      'particles.start.COLOR',
      'particles.start.RESTART_POSITION',
      'particles.start.RESTART_ROT_SCALE',
      'particles.start.RESTART_VELOCITY',
    ],
  },
  {
    name: 'particles-start-restart-colour',
    start: shown(asFloat('RESTART_COLOR'), asFloat('RESTART_CUSTOM'), asFloat('ACTIVE')),
    rows: [
      'particles.start.COLOR',
      'particles.start.RESTART_COLOR',
      'particles.start.RESTART_CUSTOM',
      'particles.start.ACTIVE',
    ],
  },
  {
    name: 'particles-start-emitter',
    start: shown(
      'EMISSION_TRANSFORM[0].x * 0.5 + EMITTER_VELOCITY.x',
      'INTERPOLATE_TO_END + AMOUNT_RATIO * 0.75',
      'fract(float(RANDOM_SEED) * 0.1)'
    ),
    rows: [
      'particles.start.COLOR',
      'particles.start.EMISSION_TRANSFORM',
      'particles.start.EMITTER_VELOCITY',
      'particles.start.INTERPOLATE_TO_END',
      'particles.start.AMOUNT_RATIO',
      'particles.start.RANDOM_SEED',
    ],
  },
  {
    name: 'particles-start-flags',
    start: `${shown('float(FLAG_EMIT_POSITION | FLAG_EMIT_ROT_SCALE) / 4.0', 'float(FLAG_EMIT_VELOCITY) / 8.0', 'float(FLAG_EMIT_COLOR + FLAG_EMIT_CUSTOM) / 32.0')}
	COLOR.r += emit_subparticle(TRANSFORM, VELOCITY, COLOR, CUSTOM, FLAG_EMIT_POSITION) ? 0.5 : 0.0;`,
    rows: [
      'particles.start.COLOR',
      'particles.start.VELOCITY',
      'particles.start.CUSTOM',
      'particles.start.FLAG_EMIT_POSITION',
      'particles.start.FLAG_EMIT_ROT_SCALE',
      'particles.start.FLAG_EMIT_VELOCITY',
      'particles.start.FLAG_EMIT_COLOR',
      'particles.start.FLAG_EMIT_CUSTOM',
      'particles.start.emit_subparticle(mat4,vec3,vec4,vec4,uint)',
    ],
  },
  {
    name: 'particles-start-handed-on',
    start: 'CUSTOM = vec4(float(INDEX) / 16.0, 0.25, 0.5, 0.75);\n\tMASS = 0.5 + float(INDEX % 3u) * 0.25;',
    process: shown('CUSTOM.x', 'MASS * 0.5', 'CUSTOM.w'),
    rows: [
      'particles.start.CUSTOM',
      'particles.start.MASS',
      'particles.process.COLOR',
      'particles.process.CUSTOM',
      'particles.process.MASS',
    ],
  },
  {
    name: 'particles-start-userdata',
    start:
      'USERDATA1 = vec4(0.1); USERDATA2 = vec4(0.2); USERDATA3 = vec4(0.3);\n\tUSERDATA4 = vec4(float(INDEX) / 32.0); USERDATA5 = vec4(0.5); USERDATA6 = vec4(0.6);',
    process: shown('USERDATA1.x + USERDATA4.y', 'USERDATA2.z + USERDATA5.w', 'USERDATA3.x + USERDATA6.y'),
    rows: [
      'particles.process.COLOR',
      ...[1, 2, 3, 4, 5, 6].flatMap((n) => [
        `particles.start.USERDATA${n}`,
        `particles.process.USERDATA${n}`,
      ]),
    ],
  },
  {
    name: 'particles-process-index',
    process: shown('float(INDEX) / 16.0', 'float(NUMBER % 3u) * 0.4', 'LIFETIME * 0.25'),
    rows: [
      'particles.process.COLOR',
      'particles.process.INDEX',
      'particles.process.NUMBER',
      'particles.process.LIFETIME',
    ],
  },
  {
    name: 'particles-process-frame',
    process: shown(
      'DELTA * 10.0 + float(RANDOM_SEED) * 0.01',
      'EMISSION_TRANSFORM[1].y * 0.5 + EMITTER_VELOCITY.y',
      'INTERPOLATE_TO_END + AMOUNT_RATIO * 0.5'
    ),
    rows: [
      'particles.process.COLOR',
      'particles.process.DELTA',
      'particles.process.RANDOM_SEED',
      'particles.process.EMISSION_TRANSFORM',
      'particles.process.EMITTER_VELOCITY',
      'particles.process.INTERPOLATE_TO_END',
      'particles.process.AMOUNT_RATIO',
    ],
  },
  {
    name: 'particles-process-collision',
    process: `${shown(`${asFloat('COLLIDED')} + COLLISION_DEPTH`, 'length(COLLISION_NORMAL) + length(ATTRACTOR_FORCE) + 0.5', asFloat('RESTART'))}`,
    rows: [
      'particles.process.COLOR',
      'particles.process.COLLIDED',
      'particles.process.COLLISION_NORMAL',
      'particles.process.COLLISION_DEPTH',
      'particles.process.ATTRACTOR_FORCE',
      'particles.process.RESTART',
    ],
  },
  {
    name: 'particles-process-flags',
    process: `${shown('float(FLAG_EMIT_POSITION | FLAG_EMIT_ROT_SCALE) / 4.0', 'float(FLAG_EMIT_VELOCITY) / 8.0', 'float(FLAG_EMIT_COLOR + FLAG_EMIT_CUSTOM) / 32.0')}
	COLOR.g += emit_subparticle(TRANSFORM, VELOCITY, COLOR, CUSTOM, FLAG_EMIT_COLOR) ? 0.5 : 0.0;`,
    rows: [
      'particles.process.COLOR',
      'particles.process.TRANSFORM',
      'particles.process.VELOCITY',
      'particles.process.FLAG_EMIT_POSITION',
      'particles.process.FLAG_EMIT_ROT_SCALE',
      'particles.process.FLAG_EMIT_VELOCITY',
      'particles.process.FLAG_EMIT_COLOR',
      'particles.process.FLAG_EMIT_CUSTOM',
      'particles.process.emit_subparticle(mat4,vec3,vec4,vec4,uint)',
    ],
  },
  {
    name: 'particles-process-active',
    process: 'ACTIVE = INDEX % 3u != 0u;\n\tCOLOR = vec4(PI / 4.0, TAU / 8.0, E / 4.0, 1.0);',
    rows: [
      'particles.process.ACTIVE',
      'particles.process.COLOR',
      'particles.constants.PI',
      'particles.constants.TAU',
      'particles.constants.E',
    ],
  },
];

/** A particle that flies: its velocity moves it each step unless a render mode stops it. */
const FLYING = {
  start: 'VELOCITY = vec3(0.0, 1.0, 0.0);',
  process:
    'TRANSFORM[0].x = 1.0 + float(INDEX % 2u) * 0.5;\n\tVELOCITY.x += 0.25;\n\tCOLOR = vec4(0.9, 0.6, float(INDEX) / 16.0, 1.0);',
};

const RENDER_MODE_SCENES = [
  { name: 'particles-flying', renderModes: '', rows: [] },
  {
    name: 'particles-disable-velocity',
    renderModes: 'disable_velocity',
    rows: ['particles render_mode disable_velocity'],
  },
  {
    name: 'particles-disable-force',
    renderModes: 'disable_force',
    rows: ['particles render_mode disable_force'],
  },
  { name: 'particles-keep-data', renderModes: 'keep_data', rows: ['particles render_mode keep_data'] },
  {
    name: 'particles-collision-use-scale',
    renderModes: 'collision_use_scale',
    rows: ['particles render_mode collision_use_scale'],
  },
].map(({ renderModes, rows, ...scene }) => ({
  ...FLYING,
  head: renderModes && `render_mode ${renderModes};\n`,
  rows: [
    'particles.start.VELOCITY',
    'particles.process.TRANSFORM',
    'particles.process.VELOCITY',
    'particles.process.COLOR',
    ...rows,
  ],
  ...scene,
}));

/** `TIME` of the first frame, which runs the preprocess (`particles_storage.cpp:847`). */
const TIME_SCENES = [
  {
    name: 'particles-time',
    process: shown('fract(TIME * 4.0)', 'TIME * 0.5', '0.25'),
    clock: { fixedFps: 8, rolloverSeconds: 3600, frames: 1 },
    rows: ['particles.global.TIME', 'particles.process.COLOR'],
  },
];

/** Each particle shows the global of its cell, at a quarter into the cell for the texture. */
const shaderGlobalScene = (name, fields) => ({
  name,
  head: `${GLOBAL_DECLARATIONS}\n\n${GLOBAL_CELLS}`,
  process: 'COLOR = vec4(global_cell((vec2(float(INDEX % 4u), float(INDEX / 4u)) + 0.25) / 4.0), 1.0);',
  rows: ['particles.process.COLOR', 'particles.process.INDEX', ...GLOBAL_ROWS],
  globals: PROJECT_GLOBALS,
  ...fields,
});

const SHADER_GLOBAL_SCENES = [
  shaderGlobalScene('particles-shader-globals', {}),
  shaderGlobalScene('particles-shader-globals-overridden', { overrides: PROJECT_OVERRIDES }),
];

export const PARTICLE_SCENES = [
  ...BUILT_IN_SCENES,
  ...RENDER_MODE_SCENES,
  ...TIME_SCENES,
  ...SHADER_GLOBAL_SCENES,
].map(({ start, process, head, rows, ...scene }) => ({
  ...SIZE,
  source: particlesShader({ start, process, head }),
  camera: CAMERA,
  emitter: EMITTER,
  rows: [...PLACED_ROWS, ...rows],
  ...scene,
}));
