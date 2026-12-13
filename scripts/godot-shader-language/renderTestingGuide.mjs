import { RANDOM_CASES } from '../godot-probes/materialTexts.mjs';

export const TESTING_FILE = 'testing.md';

const count = (items, test) => items.filter(test).length;

/** A table cell's text: a pipe, `||` in a program included, would end the cell (GFM tables). */
const cell = (text) => String(text).replaceAll('|', '\\|');

/** The source a corpus shader comes from: the first part of its id, the `rejected/` prefix left out. */
const sourceOf = (shader) => shader.id.replace(/^rejected\//, '').split('/')[0];

function operatorSection(operatorCases, operatorRecord) {
  const accepted = count(operatorCases, (test) => operatorRecord.cases[test.id] === 'accepted');
  const rows = count(operatorCases, (test) => test.row !== undefined);
  return `## Every operator rule against Godot

One one-line shader for each of Godot's typed operators and each tuple of the value types \`bool\` to \`mat4\`: ${operatorCases.length.toLocaleString('en-GB')} shaders. Godot ${operatorRecord.godot.replace(/-stable.*/, '')} accepts ${accepted} of them. The instruction table has ${rows} operator rows, read from \`_validate_operator\` by an interpreter of its C++ (\`scripts/godot-shader-language/operatorRules.mjs\`), and the test fails when one case has a row and Godot refuses it, or the reverse.

The same cases go through the transpiler's front end. On each one, it accepts what Godot accepts, refuses with Godot's message, or names the issue that transpiles the operator. Any other answer fails the test.`;
}

function knownDifferenceRows(knownDifferences) {
  return Object.entries(knownDifferences).map(
    ([name, known]) =>
      `| \`${name}\` | \`${cell(known.source)}\` | ${known.program ? `\`${known.program}\`` : 'none'} | ${cell(known.lane)} | ${cell(known.cause)} | ${known.owner} |`
  );
}

const PRINTER_SECTION = `## The printer against Godot

The printer writes a parsed tree back as shading language text. \`pnpm godot:probes\` prints the tree of each probe, random program and known-difference case that the transpiler parses, and runs each printed text in Godot beside its original. Godot must give the same verdict and the same result bits to both, or the same refusal at any line. A rewrite step that prints its tree is then checked by Godot itself. A probe the front end refuses has no tree, and a probe that ends Godot is refused by the front end.`;

const ANSWERS_SECTION = `## Godot's answers

\`pnpm godot:probes\` asks Godot 4.6.3 for every answer on each run: the result bits of each probe and random program, and the verdict on each operator case and corpus shader, and the shader text of each material. The tests and this guide read that run. The real-GL comparison runs in its own job, "Shader probes on the GPU", and reads the run's six answer families from an artifact of the "Shader package" job. The repository keeps \`tests/godot-answers.json\` only: Godot's version and adapter, a SHA-256 digest of each family of answers, and a smoke subset of about one case in 32, picked by the digest of its name. The "Shader package" job fails when a digest of its run differs from the committed one. Godot's answers of each runner therefore match the committed digests, and a new Godot, Mesa or LLVM in the CI image shows as a change of that file in review. It also fails when Godot is missing, since \`SHADER_ANSWERS=live\` makes every reader refuse the smoke subset. Outside the CI image, \`pnpm test:unit\` compares the smoke subset only.

lavapipe compiles each shader for the CPU it runs on, and each of the three shader jobs prints the CPU model, its vector flags and the Mesa and LLVM packages on every run. A float lane that is NaN agrees with any NaN, in the digest and in the comparison on a real GL context alike (\`scripts/godot-probes/laneAgreement.mjs\`). GLSL ES 3.00 section 4.5.1 leaves the sign and payload of a NaN to the device, and lavapipe on the same Mesa 25.2.8 and LLVM 20.1.2 gives some matrix products a NaN of the other sign on an AMD EPYC 7763 (AVX2) than on an Intel Xeon with AVX-512. A NaN against a number, against an infinity, and -0 against +0 still differ, and an int, uint or bool lane agrees bit for bit.`;

/** The keywords of the flows the lowering removes, as `a`, `b` or `c`. */
function keywordList(loweredAway) {
  const keywords = Object.values(loweredAway).map(({ keyword }) => `\`${keyword}\``);
  return keywords.length === 1 ? keywords[0] : `${keywords.slice(0, -1).join(', ')} or ${keywords.at(-1)}`;
}

/** One row for each cause of the listed programs, with how many it covers. */
function causeRows(knownProgramDifferences) {
  const byCause = new Map();
  for (const { cause, owner } of Object.values(knownProgramDifferences)) {
    const row = byCause.get(cause) ?? { owner, count: 0 };
    row.count += 1;
    byCause.set(cause, row);
  }
  return [...byCause].map(([cause, { owner, count }]) => `| ${cell(cause)} | ${count} | ${owner} |`);
}

function randomSection({ programs, seed, rootRows, knownDifferences, knownProgramDifferences, loweredAway }) {
  const cases = Object.keys(knownDifferences).length;
  const named = Object.values(knownDifferences).filter((each) => each.program !== undefined).length;
  const differing = named + Object.keys(knownProgramDifferences).length;
  const withFunctions = programs.filter((program) => program.functions !== undefined).length;
  return `## Random programs against Godot

A generator writes random functions that are correct by type, from the signatures of the transpiled rows only, so each slice that transpiles rows gets random programs over them with no change to the generator. Operators take only the brackets Godot's priorities need, so a program tests the order of evaluation as a user's shader does.

The fixed set has seed ${seed}: ${programs.length} programs, one rooted at each of the ${rootRows} transpiled rows a program can produce, the rest with random roots, and ${withFunctions} that declare functions of their own. Such a program declares one to three functions, and each may call an earlier one. They hold \`in\`, \`const in\`, \`out\` and \`inout\` parameters, struct and array arguments and results, \`void\` functions, and an early \`return\` in a branch or a loop. A written argument is a variable, a member, an element or a swizzle, and an element's index may be a variable that another argument of the call writes. Godot accepts every one. \`pnpm godot:probes\` asks Godot for its result bits, and \`pnpm test:shaders:gpu\` runs the transpiled text of each program on a real GL context and compares the bits, as for a probe. There is no tolerance: a lane passes when its bits equal Godot's, or when both are NaN in a float lane.

**${programs.length - differing} of ${programs.length} random programs bit-equal with Godot, NaN lanes compared as NaN. The other ${differing} are listed, each with its cause.**

| Cause | Programs | Owner |
| --- | --- | --- |
${causeRows(knownProgramDifferences).join('\n')}

The ${cases} known-difference ${cases === 1 ? 'case is' : 'cases are'} fixed, each with its cause: a float rewrite by the probe GPU's driver on one side only, or a result GLSL leaves undefined. A program that differs is reduced against a live Godot to a small program that still differs, and a program with functions of its own prints whole. Each known difference is a fixed case: its reduced program and its inputs, run on every pass whatever the seed, the set size or the generator. The list only shrinks: a case leaves it only when its own program equals Godot. A program of the set that differs and is no case's program fails the run.

Every program of the set also passes the tree check before and after lowering, and prints as text that parses to the same tree (\`tests/random/programs.test.mjs\`). After lowering, the tree holds no ${keywordList(loweredAway)}, its one loop is \`while (true)\`, and no \`return\` stands before a function's last statement. Hand-broken trees show that each check fails (\`tests/verdicts/trees.test.mjs\`).

| Case | Reduced program | Program of the set | First lane that differs | Cause | Owner |
| --- | --- | --- | --- | --- | --- |
${knownDifferenceRows(knownDifferences).join('\n')}

\`pnpm test:shaders:random --seed <n> --count <n>\` runs more programs with another seed against a live Godot, for a developer. No pipeline runs it.

For a before and after check, run \`pnpm test:shaders:random --seed 20261212 --no-reduce --report /tmp/before.json\` on the first checkout and repeat with \`/tmp/after.json\` on the second. Use the same engine, driver and browser. Compare the files with \`cmp\` or \`git diff --no-index\`. Each report retains the source, input bits, Godot results and every result bit or refusal from the installed package. An exact file comparison also sees differences in NaN bits that the shader test accepts.

\`--no-reduce\` skips the extra Godot runs that shrink failing examples. The comparisons and exit status stay the same. Omit it to investigate the failing expressions. The seed and counts reproduce the generated programs, including the programs rooted at each supported instruction.`;
}

/** The corpus shaders by state, the not transpiled yet ones by owner. */
function stateCounts(states) {
  const byState = new Map();
  for (const state of Object.values(states)) byState.set(state, (byState.get(state) ?? 0) + 1);
  return [...byState].sort((a, b) => b[1] - a[1]);
}

/** The printed trees of the corpus, which exist only once a shader transpiles. */
function printedTreesParagraph(transpiled) {
  const files =
    transpiled === 0
      ? 'No shader transpiles yet, so the folder holds no file yet.'
      : `It holds ${transpiled} ${transpiled === 1 ? 'file' : 'files'}.`;
  return `The printed tree of each shader the transpiler accepts is a checked-in file under \`tests/corpus/trees/\`, so a review shows how a change moves a real shader's tree. ${files} \`vitest -u\` writes a moved tree, and a tree file whose shader the transpiler no longer accepts fails the test. The generated GLSL gets no file: three.js writes that text, and each upgrade of three.js would change every file.`;
}

function corpusSection({ corpus, corpusRecord, states, knownMismatches }) {
  const accepted = corpus.filter((shader) => corpusRecord.cases[shader.id] === 'accepted');
  const transpiled = count(accepted, (shader) => states[shader.id] === 'transpiled');
  const sources = [...new Set(corpus.map(sourceOf))];
  const sourceLines = sources.map((source) => {
    const shaders = corpus.filter((shader) => sourceOf(shader) === source);
    const types = [...new Set(shaders.map((shader) => shader.shaderType))].join(', ');
    return `| ${source} | ${count(shaders, (shader) => !shader.changedFrom)} | ${count(shaders, (shader) => shader.changedFrom)} | ${types} |`;
  });
  const stateLines = stateCounts(states).map(([state, number]) => `| ${state} | ${number} |`);
  const openLines = corpus
    .filter((shader) => states[shader.id]?.startsWith('not transpiled yet'))
    .map(
      (shader) => `| \`${shader.id}\` | ${states[shader.id].replace(/^not transpiled yet \((.*)\)$/, '$1')} |`
    );
  const mismatchLines = Object.entries(knownMismatches).map(
    ([id, known]) => `| \`${id}\` | ${cell(known.cause)} | ${known.owner} |`
  );
  return `## A corpus of real shaders against Godot

The instruction count says how much of the language is transpiled, not how many real shaders transpile: one open row stops a whole shader. The corpus holds whole shaders of all five types, each with its source and licence (\`tests/corpus/corpus.json\`, \`tests/corpus/NOTICE.md\`): the text Godot's material generators write over a sweep of their flags, the shaders of Godot's demo projects and documentation, this repository's fixtures, and one shader made by one change to each of them. \`pnpm shaders:corpus\` collects them, and \`pnpm godot:probes\` records Godot's verdict on each: accepted, or Godot's message and line.

| Source | Shaders | Made by one change | Types |
| --- | --- | --- | --- |
${sourceLines.join('\n')}

**${transpiled} of ${accepted.length} real shaders transpile.** Godot rejects the other ${corpus.length - accepted.length}. Each shader ends in one of three states: transpiled, refused as Godot refuses with the same message and line, or not transpiled yet, where the transpiler names the open row and its owner. Any other outcome fails the test. A shader never moves back from transpiled or from refused as Godot refuses, so the shaders not transpiled yet only grow fewer.

${printedTreesParagraph(transpiled)}

| State | Shaders |
| --- | --- |
${stateLines.join('\n')}

The mismatches below are known, each with its owner. The list only shrinks, as for the random programs.

| Shader | Cause | Owner |
| --- | --- | --- |
${mismatchLines.join('\n')}
${openShadersList(openLines)}`;
}

/** The folded list of the shaders not transpiled yet, or nothing once every shader transpiles. */
function openShadersList(openLines) {
  if (openLines.length === 0) return '';
  return `
<details><summary>${shadersNotTranspiled(openLines.length)}</summary>

| Shader | Owner |
| --- | --- |
${openLines.join('\n')}

</details>`;
}

/** The material family from the sweep's counts (`materialCounts`), which a run that skips the sweep keeps. */
function materialSection({ materials, nextPasses, texts }) {
  const number = (value) => value.toLocaleString('en-GB');
  return `## BaseMaterial3D against Godot

Godot writes the shader of a StandardMaterial3D or an ORMMaterial3D from the material's properties (\`BaseMaterial3D::_update_shader\`, \`material.cpp:685\`). \`baseMaterialSurface\` in core writes the same text, character for character.

\`pnpm godot:probes\` sweeps the properties Godot's \`ClassDB\` lists for BaseMaterial3D. Each bool is set to the value its default is not, each enum to each value, each flag set to each bit and to all bits, and each integer range to its minimum, the minimum plus 1 and its maximum. The sweep holds the default material, each value alone, and each pair of values of two properties, for both classes. Pairs do not reach a condition on three or more properties, such as a heightmap with deep parallax and a flipped texture. So the sweep also holds ${number(RANDOM_CASES)} materials of each class with 3 to 12 properties set at once, drawn from a fixed seed. An outline or x-ray stencil makes a next pass, and the sweep records that pass too. Godot gives a script no material's shader, so the recorder reads the one shader Godot makes between two shaders of its own (\`scripts/godot-probes/materialTexts.mjs\`).

The sweep holds ${number(materials)} materials, ${number(nextPasses)} of them next passes, and Godot writes ${number(texts)} distinct texts for them. The test fails on the first material whose text differs, and shows both texts. Godot's compiler also gives a verdict on each distinct text, and the parser must accept each text Godot accepts and refuse each other with Godot's message and line. The repository keeps only a digest of each text, for the smoke subset.`;
}

/** The text of the chapter. */
export function renderTestingGuide({ operators, random, corpus, materials }) {
  return `# How the tests check the transpiler against Godot

A probe checks one instruction on a table of inputs. Four more tests check what probes cannot: every operator rule, instructions combined in random programs, whole shaders from the wild, and the shader text of Godot's built-in material. Godot 4.6.3 is the judge of each, through its answers on every run. Generated by \`pnpm godot:shader-language\`: do not edit by hand.

${operatorSection(operators.cases, operators.record)}

${randomSection(random)}

${ANSWERS_SECTION}

${PRINTER_SECTION}

${corpusSection(corpus)}

${materialSection(materials)}
`;
}

/** The summary of the shaders not transpiled yet: one shader, or a count of them. */
const shadersNotTranspiled = (count) =>
  count === 1
    ? 'The 1 shader not transpiled yet, with its owner'
    : `The ${count} shaders not transpiled yet, with their owners`;
