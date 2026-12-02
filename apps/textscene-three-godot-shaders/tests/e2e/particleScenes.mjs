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

/** A shader that places each particle and runs `start` and `process` after it. */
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

/** One scene of each group of built-ins, each shown in a channel of `COLOR`. */
const BUILT_IN_SCENES = [
  {
    name: 'particles-start-number',
    start: '\tCOLOR = vec4(float(NUMBER) / 16.0, LIFETIME * 0.5, DELTA * 10.0, 1.0);',
    rows: [
      'particles.start.COLOR',
      'particles.start.NUMBER',
      'particles.start.LIFETIME',
      'particles.start.DELTA',
    ],
  },
  {
    name: 'particles-process-index',
    process: '\tCOLOR = vec4(float(INDEX) / 16.0, float(NUMBER % 3u) * 0.4, LIFETIME * 0.25, 1.0);',
    rows: [
      'particles.process.COLOR',
      'particles.process.INDEX',
      'particles.process.NUMBER',
      'particles.process.LIFETIME',
    ],
  },
].map(({ start, process, rows, ...scene }) => ({
  ...SIZE,
  source: particlesShader({ start, process }),
  camera: CAMERA,
  emitter: EMITTER,
  rows: [...PLACED_ROWS, ...rows],
  ...scene,
}));

export const PARTICLE_SCENES = [...BUILT_IN_SCENES];
