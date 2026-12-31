export function canStepShaderTime(seconds) {
  // render_scene_data_rd.h:88
  return Number.isFinite(seconds) && seconds >= 0 && Number.isFinite(Math.fround(seconds));
}
