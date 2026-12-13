#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { Window } from 'happy-dom';
import { findRepoRoot, REPO_ROOT } from '../repoRoot.mjs';
import { sourceServer } from '../sourceServer.mjs';
import { measureTemplate, templateRequest } from './templateWork.mjs';

const request = templateRequest(process.argv.slice(2));
const root = resolve(request.source ?? REPO_ROOT);
if (findRepoRoot(root) !== root) throw new Error(`Expected a checkout root at ${root}`);
const server = await sourceServer(root);
const window = new Window();
try {
  if (resolve(server.config.root) !== root) throw new Error(`Expected TypeScript sources at ${root}`);
  // Only the unstarted WebGL backend needs a canvas. No rendering or GPU timing takes place.
  globalThis.document = window.document;
  const load = (name) => server.ssrLoadModule('/packages/textscene-core/src/shaders/' + name);
  const { ownTemplateStage } = await load('template/link.ts');
  const { computePasses } = await load('template/compute/computePasses.ts');
  const { emitComputePass } = await load('template/compute/emitComputePass.ts');
  const { oneBackendBuilds } = await load('generatedShader.testkit.ts');
  const result = await measureTemplate(request, {
    parse: ownTemplateStage,
    lower: computePasses,
    emit: emitComputePass,
    backend: oneBackendBuilds,
  });
  const report = { node: process.version, root, cpu: cpus()[0]?.model, ...result };
  const text = JSON.stringify(report, null, 2);
  if (request.out) await writeFile(request.out, text + '\n');
  else console.log(text);
} finally {
  delete globalThis.document;
  await server.close();
  await window.happyDOM.close();
}
