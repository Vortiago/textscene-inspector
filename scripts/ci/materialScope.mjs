/** The generator, the sweep that records Godot's texts, its digests and the image that holds Godot. */
const SWEEP_INPUTS =
  /^(?:packages\/textscene-core\/src\/(?:shaders\/material\/|godot\/rendering\/materials\/|godot\/scene\/baseMaterial3D\.ts$)|scripts\/godot-probes\/(?:materialTexts|shaderBetween|shaderVerdicts|godotRun|answerDigest|run)\.mjs$|apps\/textscene-three-godot-shaders\/tests\/(?:materials\/|godotAnswers\.mjs$)|\.github\/ci-image\/)/;

export const isSweepInput = (path) => SWEEP_INPUTS.test(path);
