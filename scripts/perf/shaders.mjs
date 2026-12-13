#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { findRepoRoot, REPO_ROOT } from '../repoRoot.mjs';
import { sourceServer } from '../sourceServer.mjs';
import {
  MATERIALS,
  measureDistinctEdits,
  measureSharedEdit,
  SAMPLES,
  shaderInputs,
  WARMUP,
} from './shaderWork.mjs';

const { values } = parseArgs({
  options: { source: { type: 'string' }, out: { type: 'string' }, gc: { type: 'boolean' } },
});
const root = resolve(values.source ?? REPO_ROOT);
if (findRepoRoot(root) !== root) throw new Error(`Expected a checkout root at ${root}`);
const weave = await readFile(
  resolve(REPO_ROOT, 'scenes/fixtures/hot-reload-light-shader/weave.gdshader'),
  'utf8'
);
const server = await sourceServer(root);
try {
  if (resolve(server.config.root) !== root) throw new Error(`Expected TypeScript sources at ${root}`);
  const shaders = '/packages/textscene-core/src/shaders/';
  const { parsedShader } = await server.ssrLoadModule(shaders + 'language/parseShader.ts');
  const { transpileSpatial, disposeSpatial } = await server.ssrLoadModule(
    shaders + 'spatial/transpileSpatial.ts'
  );
  const { transpileCanvasItem } = await server.ssrLoadModule(shaders + 'canvas/transpileCanvas.ts');
  const entries = {
    spatial: { prepare: transpileSpatial, dispose: disposeSpatial },
    canvas_item: {
      prepare: transpileCanvasItem,
      dispose: (item) => {
        for (const binding of item.parameters.values()) binding.dispose?.();
      },
    },
  };
  const parse = {
    prepare: parsedShader,
    bands: ({ tree }) => tree.uniforms.find((uniform) => uniform.name === 'bands').defaultValue[0],
  };
  const bands = (material) => material.parameters.get('bands').declaration.defaultValue[0];
  const results = [];
  for (const input of shaderInputs(weave)) {
    for (const measure of [measureSharedEdit, measureDistinctEdits]) {
      const build = { ...entries[input.kind], bands };
      const options = { gc: values.gc };
      results.push({ phase: 'parse', ...(await measure(input, parse, options)) });
      results.push({ phase: 'material', ...(await measure(input, build, options)) });
    }
  }
  const report = {
    node: process.version,
    root,
    cpu: cpus()[0]?.model,
    materials: MATERIALS,
    warmup: WARMUP,
    samples: SAMPLES,
    results,
  };
  const text = JSON.stringify(report, null, 2);
  if (values.out) await writeFile(values.out, text + '\n');
  else console.log(text);
} finally {
  await server.close();
}
