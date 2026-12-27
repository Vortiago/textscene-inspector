import { createHash } from 'node:crypto';
import { oneGodot } from './godotRun.mjs';
import { isNaNBits, returnsFloat } from './laneAgreement.mjs';
import { NEXT_PASS } from './materialTexts.mjs';

/** About one case in 32, read from the id alone, so a new case leaves the others where they are. */
const SMOKE_BYTE_BELOW = 8;

/** GLSL ES 3.00 section 4.5.1 leaves a NaN's bits to the device, and lavapipe's differ by CPU. */
const CANONICAL_NAN = '7fc00000';

const sha256 = (text) => createHash('sha256').update(text).digest();

export const isSmokeId = (id) => sha256(id)[0] < SMOKE_BYTE_BELOW;

const isNaNLane = (lane) => isNaNBits(Number.parseInt(lane, 16));

/** `entry` with each NaN lane of a float result as one value. */
function canonicalEntry(entry) {
  if (entry.results === undefined || !returnsFloat(entry.source)) return entry;
  return {
    ...entry,
    results: entry.results.map((row) => row.map((lane) => (isNaNLane(lane) ? CANONICAL_NAN : lane))),
  };
}

/** The SHA-256 of a family's answers, `{ id: answer }`. */
const familyDigest = (answers) => sha256(JSON.stringify(Object.entries(answers))).toString('hex');

const smokeOf = (answers) => Object.fromEntries(Object.entries(answers).filter(([id]) => isSmokeId(id)));

const canonicalProbes = (record) => ({
  ...record,
  adapter: adapterWithoutWidth(record.adapter),
  probes: Object.fromEntries(
    Object.entries(record.probes).map(([name, entry]) => [name, canonicalEntry(entry)])
  ),
});

/** `llvmpipe (LLVM 20.1.2, 256 bits)` as `llvmpipe (LLVM 20.1.2)`: lavapipe names the CPU's vector width. */
function adapterWithoutWidth(adapter) {
  if (!adapter) throw new Error('Expected the adapter that rendered the probes, found none');
  return adapter.replace(/, \d+ bits\)$/, ')');
}

/** The same on every CPU: one NaN form, and the adapter without its vector width. */
export function canonicalAnswers({ probes, random, ...verdicts }) {
  if (!probes.godot) throw new Error('Expected the Godot version that rendered the probes, found none');
  const answers = { probes: canonicalProbes(probes), random: canonicalProbes(random), ...verdicts };
  oneGodot([answers.probes, answers.random]);
  oneGodot([{ godot: probes.godot }, ...Object.values(verdicts).filter(Boolean)]);
  return answers;
}

// The family digests cover case entries only. The source of those entries is in the file header.
export function answerSourceDifference(expected, actual) {
  if (expected.godot === actual.godot && expected.adapter === actual.adapter) return undefined;
  return `Expected Godot ${expected.godot} on ${expected.adapter}, got ${actual.godot} on ${actual.adapter}.`;
}

/** Each family's answers, `{ id: answer }`: by probe name, by text hash for verdicts, else by case id. */
const familiesOf = ({ probes, random, operators, corpus, expressions, heads, materials }) => ({
  probes: probes.probes,
  random: random.probes,
  operators: operators.cases,
  corpus: corpus.cases,
  expressions: expressions.cases,
  heads: heads.cases,
  ...(materials && { materials: materials.cases, materialVerdicts: materials.verdicts }),
});

/** The families of the answers file, in its order. */
const FAMILY_NAMES = [
  'probes',
  'random',
  'operators',
  'corpus',
  'expressions',
  'heads',
  'materials',
  'materialVerdicts',
];

/** The families of canonical `answers` whose digest is not the one `committed` holds. */
export function staleFamilies(answers, committed) {
  return Object.entries(familiesOf(answers))
    .filter(([family, entries]) => familyDigest(entries) !== committed.digests[family])
    .map(([family]) => family);
}

/** The JSON text of `answers`, with each answer on one line so the file stays short. */
function renderEntries(answers) {
  const indent = '  ';
  const lines = Object.entries(answers).map(
    ([id, answer]) => `${indent} ${JSON.stringify(id)}: ${JSON.stringify(answer)}`
  );
  return lines.length === 0 ? '{}' : `{\n${lines.join(',\n')}\n${indent}}`;
}

/** The counts the testing guide prints for a sweep: materials, next passes and distinct texts. */
export function materialCounts(cases) {
  const ids = Object.keys(cases);
  return {
    materials: ids.length,
    nextPasses: ids.filter((id) => id.endsWith(`|${NEXT_PASS}`)).length,
    texts: new Set(Object.values(cases)).size,
  };
}

/** The sweep's counts, kept from `kept` when the run skipped the sweep, as the smoke cases hold too few. */
function countsOf(answers, kept) {
  if (answers.materials) return materialCounts(answers.materials.cases);
  if (kept?.materialCounts === undefined)
    throw new Error('expected the material counts recorded or in the committed answers file, found neither');
  return kept.materialCounts;
}

/** The committed answers file. A family the run skipped keeps its digest and smoke cases from `kept`. */
export function renderAnswersFile(records, kept) {
  const answers = canonicalAnswers(records);
  const families = familiesOf(answers);
  const keptFamily = (family) => {
    if (kept?.digests[family] === undefined)
      throw new Error(`expected family ${family} recorded or in the committed answers file, found neither`);
    return { digest: kept.digests[family], smoke: kept.smoke[family] };
  };
  const recorded = (family) =>
    family in families
      ? { digest: familyDigest(families[family]), smoke: smokeOf(families[family]) }
      : keptFamily(family);
  const byFamily = FAMILY_NAMES.map((family) => [family, recorded(family)]);
  const digests = Object.fromEntries(byFamily.map(([family, { digest }]) => [family, digest]));
  const smoke = byFamily.map(
    ([family, entries]) => `  ${JSON.stringify(family)}: ${renderEntries(entries.smoke)}`
  );
  return [
    '{',
    ` "godot": ${JSON.stringify(answers.probes.godot)},`,
    ` "adapter": ${JSON.stringify(answers.probes.adapter)},`,
    ` "digests": ${JSON.stringify(digests, null, 1).replace(/\n/g, '\n ')},`,
    ` "materialCounts": ${JSON.stringify(countsOf(answers, kept))},`,
    ` "smoke": {\n${smoke.join(',\n')}\n }`,
    '}',
    '',
  ].join('\n');
}
