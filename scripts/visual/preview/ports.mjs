/**
 * The local port each harness serves the page its browser opens, and the variable that moves it.
 */

export const PREVIEW_PORTS = {
  visual: { port: 4317, envName: 'VISUAL_PORT' },
  parity: { port: 4319, envName: 'PARITY_PORT' },
  /** The sheet captures (`capture`, `recapture`, `capture-complex`), which never run together. */
  compareDocs: { port: 4321, envName: 'COMPARE_PORT' },
  compareAnimation: { port: 4323, envName: 'COMPARE_ANIMATION_PORT' },
  perf: { port: 4325, envName: 'PERF_PORT' },
  perfRecord: { port: 4351, envName: 'PERF_RECORD_PORT' },
  perfResources: { port: 4355, envName: 'PERF_RESOURCES_PORT' },
  perfResponsiveness: { port: 4357, envName: 'PERF_RESPONSIVENESS_PORT' },
  d3dWarp: { port: 4353, envName: 'D3D_WARP_PORT' },
  skyLayersGpu: { port: 4327, envName: 'GPU_GATE_PORT' },
  decalGpu: { port: 4337, envName: 'DECAL_GPU_PORT' },
  skyCoordsGpu: { port: 4341, envName: 'SKY_COORDS_GPU_PORT' },
  postProcessGpu: { port: 4349, envName: 'POST_PROCESS_GPU_PORT' },
  e2eWeb: { port: 4329, envName: 'E2E_WEB_PORT' },
  uniformVectors: { port: 4331, envName: 'UNIFORM_VECTORS_PORT' },
  rendererConsumer: { port: 4335, envName: 'RENDERER_CONSUMER_PORT' },
  shaderProbes: { port: 4343, envName: 'SHADER_PROBES_PORT' },
  shaderEndToEnd: { port: 4345, envName: 'SHADER_E2E_PORT' },
  shaderCompute: { port: 4361, envName: 'SHADER_COMPUTE_PORT' },
  perfCompute: { port: 4359, envName: 'PERF_COMPUTE_PORT' },
  glowGarden: { port: 4347, envName: 'GLOW_GARDEN_PORT' },
  showcase: { port: 4188, envName: 'SHOWCASE_PORT' },
  /** The run-textscene-web skill's driver, which an agent runs beside any gate. */
  runWeb: { port: 4339, envName: 'RUN_WEB_PORT' },
};

/** The port `harness` serves on, its override or its default, and the name of that override. */
export function previewPort(harness) {
  const entry = PREVIEW_PORTS[harness];
  if (!entry) {
    throw new Error(`expected one of ${Object.keys(PREVIEW_PORTS).join(', ')}, got "${harness}"`);
  }
  const override = process.env[entry.envName];
  if (override && (!/^\d+$/.test(override) || Number(override) < 1 || Number(override) > 65535)) {
    throw new Error(`${entry.envName} must be a port from 1 to 65535`);
  }
  return {
    port: override ? Number(override) : entry.port,
    portEnvName: entry.envName,
    strictPort: Boolean(override),
  };
}
