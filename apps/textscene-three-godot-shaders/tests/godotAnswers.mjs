import { AnswerFiles } from '../../../scripts/godot-probes/answerFiles.mjs';

export const PROBE_ANSWERS = new AnswerFiles(import.meta.dirname);
export const ANSWERS_FILE = PROBE_ANSWERS.committed;

export function godotAnswers() {
  return answersOf({ requireLive: process.env.SHADER_ANSWERS === 'live' });
}

export function liveGodotAnswers() {
  return answersOf({ requireLive: true });
}

function answersOf({ requireLive }) {
  const requireMaterials = process.env.MATERIAL_SWEEP === 'true';
  const { committed, answers } = PROBE_ANSWERS.read({ requireLive, requireMaterials });
  const { smoke, godot, adapter } = committed;
  const materials = answers?.materials
    ? { live: true, ...answers.materials }
    : { live: false, godot, cases: smoke.materials, verdicts: smoke.materialVerdicts };
  if (answers) return { live: true, ...answers, materials };
  return {
    live: false,
    probes: { godot, adapter, probes: smoke.probes },
    random: { godot, adapter, probes: smoke.random },
    operators: { godot, cases: smoke.operators },
    corpus: { godot, cases: smoke.corpus },
    expressions: { godot, cases: smoke.expressions },
    heads: { godot, cases: smoke.heads },
    materials,
  };
}

export function liveMaterialTexts() {
  return PROBE_ANSWERS.materialTexts();
}
