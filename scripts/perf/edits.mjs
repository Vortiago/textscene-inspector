import { hash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  assertExtensionBuilt,
  captureEditorBuild,
  driveScene,
  resolveVscodeBinary,
} from '../vscode/driveScene.mjs';
import {
  checkEditPixels,
  checkHotReload,
  checkRun,
  editCaptureOptions,
  editorRecording,
  GateResults,
} from '../vscode/editChecks.mjs';
import { withEditPlan } from './editPlan.mjs';
import {
  enableJobRecording,
  jobFlags,
  jobWidth,
  readJobGpu,
  readJobSample,
  recordingMode,
  webBuild,
} from './jobRecording.mjs';
import { isPortFree, withPreviewBrowser, previewPort } from '../visual/previewServer.mjs';
import { launchHostVulkanBrowser } from '../showcase/browser.mjs';
import { driveWeb } from './webEdits.mjs';
import { rendererMemory } from './rendererMemory.mjs';
import { drawOnPageThread, renderThreadFlag, renderThreadOption } from './renderThread.mjs';
import { PNG } from 'pngjs';

function submissionDeltas(previous, next) {
  const changes = [];
  for (const [i, job] of next.jobs.entries()) {
    for (const [delivery, use] of job.deliveries.entries()) {
      const before = previous?.jobs[i]?.deliveries[delivery];
      const uploads = use.uploads - (before?.uploads ?? 0);
      if (!uploads) continue;
      changes.push({
        job: job.id,
        delivery,
        uploads,
        uploadBytes: use.uploadBytes - (before?.uploadBytes ?? 0),
        uploadCpuMs: use.uploadCpuMs - (before?.uploadCpuMs ?? 0),
        lastUploadMs: use.lastUploadMs,
      });
    }
  }
  return changes;
}

/** Apply an ordered sequence in one webview, then compare each step with a new editor process. */
export async function replayEdits({
  manifest,
  output,
  port,
  binary,
  host = 'vscode',
  mode,
  width: requestedWidth,
  renderThread,
  drive = driveScene,
  build = captureEditorBuild(),
}) {
  return withEditPlan(manifest, output, async ({ scene, changes, replaySha256, folder, workspace }) => {
    if (!Number.isInteger(port) || port < 1 || port + changes.length > 65535)
      throw new Error('Choose a starting port with room for the live and fresh launches');
    mkdirSync(folder);
    const gate = new GateResults();
    const web = host === 'web';
    const samples = [];
    const freshSamples = [];
    let sample;
    let launch = 0;
    async function capture(edit) {
      const name = edit ? 'live' : 'fresh-' + launch;
      const editorPort = port + launch++;
      if (!web && !(await isPortFree(editorPort)))
        throw new Error(
          `VS Code ${name} port ${editorPort} is unavailable. Free it or choose --port with ${changes.length + 1} consecutive free ports.`
        );
      const selection = edit ? mode : 'off';
      const initScripts = renderThread === 'page' ? [[drawOnPageThread]] : [];
      if (mode && selection !== 'off') initScripts.push([enableJobRecording, requestedWidth]);
      const onSettled = async (frame, file) => {
        const next = await frame.evaluate(readJobSample, selection);
        const { width, height, data } = PNG.sync.read(readFileSync(file));
        const row = {
          width,
          height,
          atMs: next.atMs,
          revision: next.revision,
          rgbaSha256: hash('sha256', data),
        };
        if (edit) {
          const count = sample?.trace?.jobs.length ?? 0;
          if (requestedWidth !== undefined && next.trace) {
            if (next.trace.policy?.requested !== requestedWidth)
              throw new Error('Incorrect job width in preview');
            row.memory = await rendererMemory(frame);
          }
          if (next.trace) row.jobIds = next.trace.jobs.slice(count).map((job) => job.id);
          if (selection === 'jobs') row.submissions = submissionDeltas(sample?.trace, next.trace);
          sample = next;
          samples.push(row);
          // Read the GPU once to avoid an extra worker request between writes.
          if (samples.length === changes.length + 1) sample.gpu = await frame.evaluate(readJobGpu);
        } else freshSamples.push(row);
      };
      const report = await drive({
        binary,
        scene,
        workspace,
        edit,
        initScripts,
        ...(mode && { onSettled }),
        outDir: path.join(folder, name),
        port: editorPort,
        ...editCaptureOptions(),
        headed: false,
        verbose: false,
        log: (message) => console.log(`[edits:${name}] ${message}`),
      });
      if (!web) checkRun(gate, name, report);
      gate.check(build.unchanged(), 'The extension or webview bundle changed during the recording');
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
      if (web) {
        const { canvasPath, ...row } = edit;
        checkEditPixels(gate, label, previous, fresh, { canvasPath }, row);
        gate.edits.push(row);
      } else checkHotReload(gate, label, previous, fresh, edit);
      previous = edit ?? {};
    }
    const report = web
      ? {
          passed: gate.ok,
          cpu: build.cpu,
          node: build.node,
          browser: live.browser,
          bundleSha256: build.bundleSha256,
          viewport: live.viewport,
          edits: gate.edits,
        }
      : editorRecording(gate, { binary, browser: live.browser, build });
    const recording = { ...report, renderThread, replaySha256, failures: gate.failures };
    if (mode) {
      if (samples.length !== changes.length + 1 || freshSamples.length !== changes.length)
        throw new Error('Missing opening, edit or fresh samples');
      recording.profile = { version: 1, host, mode, sample, samples, fresh: freshSamples };
    }
    const destination = path.join(folder, 'edits.json');
    writeFileSync(destination, JSON.stringify(recording, null, 2) + '\n');
    if (!gate.ok) throw new Error(`Edit replay failed in ${destination}\n${gate.failures.join('\n')}`);
    return recording;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      ...jobFlags,
      ...renderThreadFlag,
      host: { type: 'string', default: 'vscode' },
      out: { type: 'string' },
      port: { type: 'string', default: '9520' },
    },
  });
  if (!values.out || positionals.length !== 1)
    throw new Error(
      'Usage: pnpm perf:edits <plan.json> --out <new folder> [--host vscode|web] [--port 9520] [--render-thread page] [--jobs [--job-events] [--job-width auto|1|2|4]]'
    );
  const output = path.resolve(values.out);
  const args = {
    manifest: positionals[0],
    output,
    host: values.host,
    port: Number(values.port),
    mode: recordingMode(values),
    width: jobWidth(values),
    renderThread: renderThreadOption(values['render-thread']),
  };
  let result;
  if (values.host === 'web') {
    const preview = { ...previewPort('perfRecord'), launchBrowser: launchHostVulkanBrowser };
    result = await withPreviewBrowser(preview, (browser, url) => {
      const build = webBuild();
      return replayEdits({
        ...args,
        build: { ...build, unchanged: () => webBuild().bundleSha256 === build.bundleSha256 },
        drive: (options) => driveWeb(browser, url, options),
      });
    });
  } else {
    if (values.host !== 'vscode') throw new Error('Expected --host web or vscode');
    assertExtensionBuilt();
    result = await replayEdits({ ...args, binary: await resolveVscodeBinary() });
  }
  console.log(
    `Verified ${result.edits.length} saves against fresh previews. Recording in ${path.join(output, 'edits.json')}`
  );
}
