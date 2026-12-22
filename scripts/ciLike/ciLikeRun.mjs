/** The cloud container's fast SwiftShader: it compiles in seconds a shader CI's takes minutes on. */
const CONTAINER_RENDERER_VARIABLES = ['CHROMIUM_WEBGL_RENDERER', 'CHROMIUM_WEBGL_RENDERER_FIRST'];

/** The container wrappers' opt-outs: the headless shell's one by one, and the full Chromium's as a whole. */
const CI_CHROMIUM_VARIABLES = {
  CHROMIUM_KEEP_GL_SWITCHES: '1',
  CHROMIUM_LAZY_SOURCE_POSITIONS: '1',
  CHROMIUM_LATE_FRAME_SINK: '1',
  CHROMIUM_NO_DEV_SHM: '1',
  CHROMIUM_KEEP_XSLT: '1',
  CHROMIUM_HEADLESS_SHELL: 'playwright',
  CHROMIUM_FULL_AS_SHIPPED: '1',
};

/** A container may leave out core 0, which taskset then refuses. Core 0 where `status` lists none. */
export function firstAllowedCore(status) {
  const allowed = /^Cpus_allowed_list:\s*(\d+)/m.exec(status);
  return allowed ? allowed[1] : '0';
}

/** A CI runner shares its cores with other jobs, so one core shows the waits that a fast host hides. */
export function ciLikeRun(gate, env, core) {
  if (gate.length === 0) throw new Error('expected a gate command, such as `pnpm test:visual`, got none');
  const ciEnv = Object.fromEntries(
    Object.entries(env).filter(([name]) => !CONTAINER_RENDERER_VARIABLES.includes(name))
  );
  return { command: 'taskset', args: ['-c', core, ...gate], env: { ...ciEnv, ...CI_CHROMIUM_VARIABLES } };
}
