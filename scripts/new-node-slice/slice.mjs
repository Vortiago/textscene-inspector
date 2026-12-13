/**
 * Scaffolds a node-type vertical slice: its files, its fixture, its sheet and the three
 * aggregation imports that make the registrations reachable.
 */

import { execSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { BASE_TYPE_TO_PARSER_SUBPATH } from '../../packages/textscene-core/src/linter/testing/baseParserSubpaths.ts';
import { descendsFrom, parentLinterParser, parentParser } from './ancestry.mjs';
import { BASES, GEOMETRY_INSTANCE_BASE } from './bases.mjs';
import { checkChain } from './catalogChecks.mjs';
import { CORE_SRC, NODES_ROOT, REPO_ROOT, fail } from './paths.mjs';
import { drawsFiles } from './templates/drawsSlice.mjs';
import { fixtureFor } from './templates/fixture.mjs';
import { linterFiles } from './templates/linterSlice.mjs';
import { reusedParserFiles } from './templates/reusedParser.mjs';
import { sheetFile } from './templates/sheet.mjs';
import { kebab, wireImport, wireUnsweptSlice } from './wiring.mjs';

/**
 * Whether the parser at `importPath`, seen from `sliceDir`, is a base parser of the parity guard. A
 * slice that registers one is unswept. The guard sweeps a slice that registers any other parser.
 */
function isGuardBaseParser(sliceDir, importPath) {
  const subpath = relative(NODES_ROOT, resolve(sliceDir, `${importPath}.ts`)).replaceAll('\\', '/');
  return Object.values(BASE_TYPE_TO_PARSER_SUBPATH).includes(subpath);
}

export function scaffoldSlice({ typeName, category, base: baseKey, intent, linter, dryRun }) {
  const { parent: chain, note: chainNote } = checkChain(typeName);
  // Only `draws` gets its own types, parser and Component: property knowledge lives in
  // linterParser.ts. True for both `transform-only` and `pending`, so it names the reuse.
  const reusesBaseParser = intent !== 'draws';
  const base =
    baseKey === 'node3d' && descendsFrom(typeName, 'GeometryInstance3D')
      ? GEOMETRY_INSTANCE_BASE
      : BASES[baseKey];
  const lower = typeName.toLowerCase();
  const camel = typeName[0].toLowerCase() + typeName.slice(1);
  const kebabName = kebab(typeName);

  const sliceRel = `nodes/${category}/${lower}`;
  const sliceDir = join(CORE_SRC, sliceRel);
  // A dry run writes nothing, so it prints the plan of an existing slice too: the contract tests
  // name real Godot types, which get scaffolded in time.
  if (!dryRun && existsSync(sliceDir)) fail(`slice already exists: ${sliceDir}`);
  // Checked before any write: a failure after the slice files land would leave a half-scaffold
  // that the next run refuses as "slice already exists".
  const fixtureName = `unit-${kebabName}.tscn`;
  const fixturePath = join(REPO_ROOT, 'scenes/fixtures', fixtureName);
  if (!dryRun && existsSync(fixturePath)) fail(`fixture already exists: ${fixturePath}`);

  const catDepth = category.split('/').length;
  const toSrc = '../'.repeat(catDepth + 2);
  const toBase = '../'.repeat(catDepth + 1) + base.dir;

  // The nearest ancestor's parser, not the --base flag's, for every intent: a `draws` parser
  // delegates to it and its `types.ts` aliases what it returns, so the flag would lose the
  // ancestor's properties one layer down (SoftBody3D under MeshInstance3D).
  const reusedParser = parentParser(typeName, sliceDir, {
    importPath: `${toBase}/parser`,
    fn: base.parser,
    propsType: base.propsType,
    typesPath: `${toBase}/types`,
  });
  const reusesGuardBaseParser = isGuardBaseParser(sliceDir, reusedParser.importPath);
  // Resolved once for the generated import and the plan line, since it walks the whole nodes/ tree.
  const parentLinterImport = linter
    ? parentLinterParser(typeName, chain, sliceDir, `${toBase}/linterParser.js`)
    : null;

  // Slice-relative name to content, in the order the plan prints them.
  const files = reusesBaseParser
    ? reusedParserFiles({ typeName, lower, camel, intent, base, toSrc, toBase, reusedParser })
    : drawsFiles({ typeName, lower, camel, base, toSrc, toBase, reusedParser });

  if (linter) {
    for (const [name, content] of linterFiles({
      typeName,
      lower,
      chain,
      kebabName,
      base,
      toSrc,
      parentLinterImport,
    })) {
      files.set(name, content);
    }
  }

  const fixtureContent = fixtureFor(baseKey, typeName);

  const wirings = [
    wireImport(
      join(CORE_SRC, 'parser/TscnParser.ts'),
      `import '../${sliceRel}/index.js';`,
      `'../nodes/${category}/`
    ),
  ];
  // The badge reads `renderIntent`, not an absent registration, so a `pending` slice still wires
  // its base, keeping `visible` and the workspace split. A `control` base lays out, so it does not.
  if (files.has('index.r3f.ts')) {
    wirings.push(
      wireImport(
        join(CORE_SRC, 'r3f/nodes/index.ts'),
        `import '../../${sliceRel}/index.r3f';`,
        `'../../nodes/${category}/`
      )
    );
  }
  if (linter) {
    wirings.push(
      wireImport(
        join(CORE_SRC, 'linter/index.ts'),
        `import '../${sliceRel}/index.linter.js';`,
        `'../nodes/${category}/`
      )
    );
    if (reusesBaseParser) wirings.push(wireUnsweptSlice(sliceRel));
  }

  const imageBasename = fixtureName.replace(/\.tscn$/, '');
  files.set('comparison.md', sheetFile({ typeName, baseKey, intent, fixtureName, imageBasename }));

  console.log(
    `[new-node-slice] ${typeName} → ${sliceRel} (base: ${baseKey}, intent: ${intent}${linter ? ', linter' : ''})`
  );
  for (const name of files.keys()) console.log(`  create  ${sliceRel}/${name}`);
  console.log(`  create  scenes/fixtures/${fixtureName}`);
  for (const w of wirings) console.log(`  wire    ${w.filePath.slice(REPO_ROOT.length + 1)} (${w.action})`);
  console.log(`  chain   ${chainNote}`);
  console.log(`  parser  ${reusedParser.fn} from ${reusedParser.importPath}`);
  if (linter && reusesBaseParser && !reusesGuardBaseParser) {
    console.log(
      `  note    the parity guard knows no ${reusedParser.fn} hop: add it to BASE_TYPE_TO_PARSER_SUBPATH`
    );
  }
  if (linter) {
    console.log(`  inherit ${parentLinterImport}`);
  }

  if (dryRun) {
    console.log('[new-node-slice] dry run — nothing written.');
    return;
  }

  mkdirSync(sliceDir, { recursive: true });
  for (const [name, content] of files) writeFileSync(join(sliceDir, name), content);
  writeFileSync(fixturePath, fixtureContent);
  for (const w of wirings) {
    if (w.content) writeFileSync(w.filePath, w.content);
  }

  const lint = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts/lintFixtures.mjs'), fixturePath], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (lint.error) console.error(lint.error);
  if (lint.signal) console.error(`Fixture lint stopped on ${lint.signal}`);
  execSync('pnpm generate:fixtures', { cwd: REPO_ROOT, stdio: 'inherit' });

  const advice =
    lint.status === 0
      ? ''
      : `\n  Fix the fixture lint errors above, then rerun pnpm lint:fixtures scenes/fixtures/${fixtureName}`;
  console.log(`[new-node-slice] done. Next steps:${advice}
  1. Write ${sliceRel}/linterParser.ts from the Godot source: every own member of
     doc/classes/${typeName}.xml, skipping any tagged \`overrides=\` (a default
     override, already validated on the parent) and any ADD_PROPERTY flagged
     PROPERTY_USAGE_NONE (never written to a .tscn). Quote the source line beside
     each numeric bound.
  2. Fill scenes/fixtures/${fixtureName} with every property you validate, at
     VALID values. Run pnpm lint:fixtures scenes/fixtures/${fixtureName} after edits.
  3. pnpm docs:lint-sections — fills the sheet's generated Linting block, and
     rewrite the lenient-parser prose under it. CI checks both.
  4. pnpm --filter @textscene/core test -- ${lower} && npx eslint <changed files>${
    intent === 'pending'
      ? `
  5. When someone renders it: add Component.tsx, point index.r3f.ts at it, drop
     \`renderIntent\`, and move the sheet off \`status: unimplemented\`.`
      : intent === 'transform-only'
        ? ''
        : `
  5. Uncomment \`image:\` in comparison.md, then pnpm recapture --only ${imageBasename}`
  }`);
  if (lint.status !== 0) process.exitCode = lint.status ?? 1;
}
