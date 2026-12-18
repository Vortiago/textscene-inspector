import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { godotBinary, rounded } from '../../../../../godot/testing/measureKit.mjs';
import { surfaceGlb } from '../surfaceGlb.mjs';
import { CASES } from './cases.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUTPUT = resolve(HERE, '../../importLods.godot.json');
/** Single precision reads back from nine significant digits. */
const FLOAT_DIGITS = 9;

function importOf(imported, name) {
  const dumped = imported[`${name}.glb`];
  if (!dumped) throw new Error(`expected Godot's import of ${name}.glb, found none`);
  return dumped;
}

const directory = mkdtempSync(join(tmpdir(), 'gltf-lods-'));
try {
  const files = CASES.map(({ name, ...surface }) => {
    const file = join(directory, `${name}.glb`);
    writeFileSync(file, Buffer.from(surfaceGlb(surface)));
    return file;
  });
  // dump.gd prints the vertices and LODs Godot's import gives each GLB, as JSON on one line.
  const output = execFileSync(godotBinary(), ['--headless', '-s', join(HERE, 'dump.gd'), '--', ...files], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  const json = output.split('\n').findLast((line) => line.startsWith('{'));
  if (!json) throw new Error(`expected dump.gd to print a JSON line, got:\n${output}`);
  const imported = JSON.parse(json);
  const version = execFileSync(godotBinary(), ['--version'], { encoding: 'utf8' }).trim();
  const measured = {
    godot: version,
    cases: CASES.map((surface) => ({
      ...surface,
      ...rounded({ godot: importOf(imported, surface.name) }, FLOAT_DIGITS),
    })),
  };
  writeFileSync(OUTPUT, `${JSON.stringify(measured)}\n`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
