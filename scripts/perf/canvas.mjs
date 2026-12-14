import { writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { findRepoRoot, REPO_ROOT } from '../repoRoot.mjs';
import { sourceServer } from '../sourceServer.mjs';
import { canvasOptions, measureCanvas } from './canvasWork.mjs';

const request = canvasOptions(process.argv.slice(2));
const root = resolve(request.source ?? REPO_ROOT);
if (findRepoRoot(root) !== root) throw new Error('Expected a checkout root at ' + root);
const server = await sourceServer(root);
try {
  if (resolve(server.config.root) !== root) throw new Error('Expected TypeScript sources at ' + root);
  const report = {
    node: process.version,
    root,
    cpu: cpus()[0]?.model,
    ...(await measureCanvas(server, request)),
  };
  const output = JSON.stringify(report, null, 2);
  if (request.out) await writeFile(request.out, output + '\n');
  else console.log(output);
} finally {
  await server.close();
}
