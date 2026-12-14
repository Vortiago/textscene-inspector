import { hash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  assertExtensionBuilt,
  driveScene,
  EXTENSION_DIR,
  resolveVscodeBinary,
} from '../vscode/driveScene.mjs';
import {
  checkHotReload,
  checkRun,
  editCaptureOptions,
  editorRecording,
  GateResults,
} from '../vscode/editChecks.mjs';
import { editPlan } from './editPlan.mjs';

function bundle() {
  return hash('sha256', readFileSync(path.join(EXTENSION_DIR, 'dist/webview/webview.js')));
}

/** Apply an ordered sequence in one webview, then compare each step with a new editor process. */
export async function replayEdits({
  manifest,
  output,
  port,
  binary,
  drive = driveScene,
  readBundle = bundle,
}) {
  const folder = path.join(realpathSync(path.dirname(output)), path.basename(output));
  const workspace = mkdtempSync(path.join(realpathSync(tmpdir()), 'textscene-replay-'));
  try {
    const { scene, changes, replaySha256 } = await editPlan(manifest, workspace, folder);
    if (!Number.isInteger(port) || port < 1 || port + changes.length > 65535)
      throw new Error('Choose a starting port with room for the live and fresh launches');
    mkdirSync(folder);
    const gate = new GateResults();
    const bundleSha256 = readBundle();
    let launch = 0;
    async function capture(edit) {
      const name = edit ? 'live' : 'fresh-' + launch;
      const report = await drive({
        binary,
        scene,
        workspace,
        edit,
        outDir: path.join(folder, name),
        port: port + launch++,
        ...editCaptureOptions(),
        headed: false,
        verbose: false,
        log: (message) => console.log(`[edits:${name}] ${message}`),
      });
      checkRun(gate, name, report);
      gate.check(readBundle() === bundleSha256, 'The extension bundle changed during the recording');
      return report;
    }
    const originals = new Map();
    for (const { file } of changes) if (!originals.has(file)) originals.set(file, readFileSync(file));
    const live = await capture(changes);
    for (const [file, bytes] of originals) writeFileSync(file, bytes);

    let previous = live;
    for (const [index, { file, contents, label }] of changes.entries()) {
      writeFileSync(file, contents);
      const fresh = await capture();
      const edit = live.edits?.[index];
      gate.check(fresh.browser === live.browser, `[${label}] browser changed during the replay`);
      gate.check(edit?.sha256?.contents === hash('sha256', contents), `[${label}] unexpected edit bytes`);
      checkHotReload(gate, label, previous, fresh, edit);
      previous = edit ?? {};
    }
    const report = editorRecording(gate, { binary, browser: live.browser, bundleSha256 });
    const recording = { ...report, replaySha256, failures: gate.failures };
    const destination = path.join(folder, 'edits.json');
    writeFileSync(destination, JSON.stringify(recording, null, 2) + '\n');
    if (!gate.ok) throw new Error(`Edit replay failed in ${destination}\n${gate.failures.join('\n')}`);
    return recording;
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { out: { type: 'string' }, port: { type: 'string', default: '9520' } },
  });
  if (!values.out || positionals.length !== 1)
    throw new Error('Usage: pnpm perf:edits <plan.json> --out <new folder> [--port 9520]');
  assertExtensionBuilt();
  const binary = await resolveVscodeBinary();
  const output = path.resolve(values.out);
  const result = await replayEdits({ manifest: positionals[0], output, binary, port: Number(values.port) });
  console.log(
    `Verified ${result.edits.length} disk saves against fresh previews. Recording in ${path.join(output, 'edits.json')}`
  );
}
