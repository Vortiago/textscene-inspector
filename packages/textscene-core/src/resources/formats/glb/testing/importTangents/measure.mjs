/**
 * Writes `importTangents.godot.json`: the tangents Godot's glTF import gives each surface in `cases.mjs`.
 *
 *   node measure.mjs [--godot /usr/local/bin/godot]
 */

import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { godotBinary, rounded } from '../../../../../godot/testing/measureKit.mjs';
import { CASES } from './cases.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUTPUT = resolve(HERE, '../../importTangents.godot.json');
const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
/** Single precision reads back from nine significant digits. */
const FLOAT_DIGITS = 9;

function padded(bytes, fill) {
  const out = Buffer.alloc(Math.ceil(bytes.length / 4) * 4, fill);
  bytes.copy(out);
  return out;
}

function chunk(type, bytes) {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(bytes.length, 0);
  header.write(type, 4, 'latin1');
  return Buffer.concat([header, bytes]);
}

/** A glTF of one node drawing `surface` as its one primitive. */
function glbOf({ positions, normals, uvs, indices, targets = [] }) {
  const views = [];
  const accessors = [];
  const buffers = [];
  let byteOffset = 0;
  const accessor = (values, type, componentType = FLOAT) => {
    const typed = componentType === FLOAT ? new Float32Array(values) : new Uint16Array(values);
    const bytes = padded(Buffer.from(typed.buffer), 0);
    views.push({ buffer: 0, byteOffset, byteLength: typed.byteLength });
    buffers.push(bytes);
    byteOffset += bytes.length;
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
    const bounds = type === 'VEC3' && {
      min: [0, 1, 2].map((lane) => Math.min(...values.filter((_, i) => i % 3 === lane))),
      max: [0, 1, 2].map((lane) => Math.max(...values.filter((_, i) => i % 3 === lane))),
    };
    accessors.push({
      bufferView: views.length - 1,
      componentType,
      count: values.length / width,
      type,
      ...bounds,
    });
    return accessors.length - 1;
  };
  const attributes = { POSITION: accessor(positions, 'VEC3'), NORMAL: accessor(normals, 'VEC3') };
  if (uvs) attributes.TEXCOORD_0 = accessor(uvs, 'VEC2');
  const primitive = { attributes };
  if (indices) primitive.indices = accessor(indices, 'SCALAR', UNSIGNED_SHORT);
  if (targets.length)
    primitive.targets = targets.map((target) =>
      Object.fromEntries(Object.entries(target).map(([name, values]) => [name, accessor(values, 'VEC3')]))
    );
  const bin = Buffer.concat(buffers);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [primitive] }],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: bin.length }],
  };
  const body = Buffer.concat([
    chunk('JSON', padded(Buffer.from(JSON.stringify(json)), 0x20)),
    chunk('BIN\0', bin),
  ]);
  const header = Buffer.alloc(12);
  header.write('glTF', 0, 'latin1');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([header, body]);
}

const directory = mkdtempSync(join(tmpdir(), 'gltf-tangents-'));
try {
  const files = CASES.map(({ name, ...surface }) => {
    const file = join(directory, `${name}.glb`);
    writeFileSync(file, glbOf(surface));
    return file;
  });
  const output = execFileSync(godotBinary(), ['--headless', '-s', join(HERE, 'dump.gd'), '--', ...files], {
    encoding: 'utf8',
  });
  const imported = JSON.parse(output.split('\n').findLast((line) => line.startsWith('{')));
  const version = execFileSync(godotBinary(), ['--version'], { encoding: 'utf8' }).trim();
  const measured = {
    godot: version,
    cases: CASES.map((surface) => ({
      ...surface,
      ...rounded(imported[`${surface.name}.glb`], FLOAT_DIGITS),
    })),
  };
  writeFileSync(OUTPUT, `${JSON.stringify(measured)}\n`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
