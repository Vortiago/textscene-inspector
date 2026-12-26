#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { CORPUS } from '../../apps/textscene-three-godot-shaders/tests/corpus/corpus.mjs';
import { PROBE_ANSWERS } from '../../apps/textscene-three-godot-shaders/tests/godotAnswers.mjs';
import { HEAD_CASES } from '../../apps/textscene-three-godot-shaders/tests/heads/headCases.mjs';
import { OPERATOR_CASES } from '../../apps/textscene-three-godot-shaders/tests/operators/operatorCases.mjs';
import { PROBES } from '../../apps/textscene-three-godot-shaders/tests/probes/probes.mjs';
import {
  KNOWN_DIFFERENCE_CASES,
  recordedRandomProbes,
} from '../../apps/textscene-three-godot-shaders/tests/random/knownDifferences.mjs';
import { RANDOM_PROGRAMS } from '../../apps/textscene-three-godot-shaders/tests/random/randomSet.mjs';
import { expressionRecord } from '../godot-variant/godotExpressions.mjs';
import { sourceServer } from '../sourceServer.mjs';
import { runProbesInGodot } from './godotProject.mjs';
import { eachAtOnce, requireGodotVersion } from './godotRun.mjs';
import { materialRecord } from './materialTexts.mjs';
import { isDrawn, probeRecord } from './record.mjs';
import { loadPrinter, printedProbes, printedRejection, printedTextFaults } from './printedText.mjs';
import { frontEndRejections, godotRejection } from './rejection.mjs';
import { godotVerdicts, verdictRecord } from './shaderVerdicts.mjs';

const EXPRESSION_SET = '/apps/textscene-three-godot-shaders/tests/expressions/expressionSet.mjs';

/** The Expression cases. Vite loads them, since their set imports the port's TypeScript sources. */
async function loadExpressions() {
  const server = await sourceServer();
  try {
    return (await server.ssrLoadModule(EXPRESSION_SET)).EXPRESSIONS;
  } finally {
    await server.close();
  }
}

/** The record of Godot's verdict on each case of each set, `{ id, text }`, from one Godot run. */
async function verdictRecords(...sets) {
  const cases = sets.flat();
  const { godot, verdicts } = await godotVerdicts(cases.map((each) => each.text));
  requireGodotVersion(godot);
  let next = 0;
  return sets.map((set) => {
    const ofSet = verdicts.slice(next, (next += set.length));
    return verdictRecord(
      godot,
      set.map((each) => each.id),
      ofSet
    );
  });
}

/** A probe that ends Godot runs alone from the start, since it would end every probe's run. */
async function rejections(probes, { pixels }) {
  const rejected = probes.filter((probe) => probe.endsGodot || !isDrawn(probe, pixels.get(probe.name)));
  const frontEnd = await frontEndRejections(rejected.filter((probe) => !probe.endsGodot));
  const alone = rejected.filter((probe) => !frontEnd.has(probe.name));
  const reasons = await eachAtOnce(alone, (probe) =>
    probe.original ? printedRejection(probe) : endingRejection(probe)
  );
  return new Map([...frontEnd, ...alone.map((probe, index) => [probe.name, reasons[index]])]);
}

/** Godot's reason for `probe`, which must be a crash exactly when the probe says it ends Godot. */
async function endingRejection(probe) {
  const rejection = await godotRejection(probe).catch((error) => {
    throw new Error(`probe ${probe.name}: ${error.message}`);
  });
  if ((rejection.stage === 'Godot') !== Boolean(probe.endsGodot))
    throw new Error(
      `expected ${probe.name} ${probe.endsGodot ? 'to end' : 'not to end'} Godot, got: ${rejection.message}`
    );
  return rejection;
}

async function capture() {
  const randomProbes = recordedRandomProbes(RANDOM_PROGRAMS);
  const expressions = await loadExpressions();
  const printer = await loadPrinter();
  const lowered = printedProbes([...PROBES, ...randomProbes], printer.lower, 'lowered');
  const printed = [...printedProbes([...PROBES, ...randomProbes], printer.print), ...lowered];
  const probes = [...PROBES, ...randomProbes, ...printed];
  const output = await runProbesInGodot(probes.filter((probe) => !probe.endsGodot));
  const reasons = await rejections(probes, output);
  const [operatorRecord, corpusRecord, headRecord] = await verdictRecords(
    OPERATOR_CASES.map(({ id, godotText }) => ({ id, text: godotText })),
    CORPUS,
    HEAD_CASES
  );
  const materials = process.env.MATERIAL_SWEEP === 'false' ? undefined : await materialRecord();
  const records = {
    probes: probeRecord(output, PROBES, reasons),
    random: probeRecord(output, randomProbes, reasons),
    operators: operatorRecord,
    corpus: corpusRecord,
    expressions: await expressionRecord(expressions),
    heads: headRecord,
    ...(materials && { materials: materials.record }),
  };
  const materialCount = materials ? Object.keys(materials.record.cases).length : 'the committed';
  const summary = `${PROBES.length} probes, ${RANDOM_PROGRAMS.length} random programs, ${KNOWN_DIFFERENCE_CASES.length} known-difference cases, ${OPERATOR_CASES.length} operator cases, ${CORPUS.length} corpus shaders, ${HEAD_CASES.length} head cases, ${expressions.length} expressions, ${printed.length - lowered.length} printed texts as parsed and ${lowered.length} as lowered, ${materialCount} materials`;
  return { records, texts: materials?.texts, faults: printedTextFaults(printed, output, reasons), summary };
}

// `pathToFileURL`, not a `file://` template: on Windows `process.argv[1]` is a `C:\...` path.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await PROBE_ANSWERS.record(capture, { check: process.argv.includes('--check') });
}
