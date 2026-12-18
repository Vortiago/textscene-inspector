/** The cloud container's fast SwiftShader: it compiles in seconds a shader CI's takes minutes on. */
const CONTAINER_RENDERER_VARIABLES = ['CHROMIUM_WEBGL_RENDERER', 'CHROMIUM_WEBGL_RENDERER_FIRST'];

/** A CI runner shares its cores with other jobs, so one core shows the waits that a fast host hides. */
const CI_CORE = '0';

/** The command that runs `gate` as CI does: on one core, with the SwiftShader that CI's Chromium has. */
export function ciLikeRun(gate, env) {
  if (gate.length === 0) throw new Error('expected a gate command, such as `pnpm test:visual`, got none');
  const ciEnv = Object.fromEntries(
    Object.entries(env).filter(([name]) => !CONTAINER_RENDERER_VARIABLES.includes(name))
  );
  return { command: 'taskset', args: ['-c', CI_CORE, ...gate], env: ciEnv };
}
