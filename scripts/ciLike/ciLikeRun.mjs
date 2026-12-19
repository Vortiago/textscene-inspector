/** The cloud container's fast SwiftShader: it compiles in seconds a shader CI's takes minutes on. */
const CONTAINER_RENDERER_VARIABLES = ['CHROMIUM_WEBGL_RENDERER', 'CHROMIUM_WEBGL_RENDERER_FIRST'];

/** The container wrapper's opt-outs: CI's Chromium keeps its GL switches, flags, `/dev/shm` use and shell. */
const CI_CHROMIUM_VARIABLES = {
  CHROMIUM_KEEP_GL_SWITCHES: '1',
  CHROMIUM_LAZY_SOURCE_POSITIONS: '1',
  CHROMIUM_LATE_FRAME_SINK: '1',
  CHROMIUM_NO_DEV_SHM: '1',
  CHROMIUM_HEADLESS_SHELL: 'playwright',
};

/** A CI runner shares its cores with other jobs, so one core shows the waits that a fast host hides. */
const CI_CORE = '0';

/** The command that runs `gate` as CI does: on one core, with the Chromium and SwiftShader that CI has. */
export function ciLikeRun(gate, env) {
  if (gate.length === 0) throw new Error('expected a gate command, such as `pnpm test:visual`, got none');
  const ciEnv = Object.fromEntries(
    Object.entries(env).filter(([name]) => !CONTAINER_RENDERER_VARIABLES.includes(name))
  );
  return { command: 'taskset', args: ['-c', CI_CORE, ...gate], env: { ...ciEnv, ...CI_CHROMIUM_VARIABLES } };
}
