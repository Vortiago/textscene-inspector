import { createHash } from 'node:crypto';
import { withParitySession } from '../godot-ref/capture-ours.mjs';
import { resolveFixture } from '../godot-ref/diff.mjs';
import { parseSet } from '../godot-ref/run.mjs';
import { compareImages } from '../visual/imageDelta.mjs';
import {
  attachDiagnostics,
  createCaptureContext,
  errorReport,
  loggedErrors,
  openScene,
  settleCanvas,
  windowForCanvas,
} from '../visual/previewServer.mjs';

const canvas = { width: 640, height: 360 };
const frames = 8;

export function lightEdits(args) {
  if (!args.length) {
    return {
      fixture: 'unit-spatial-shader-omni-spot.tscn',
      edits: [
        'ProjectorSpot:light_energy=0.25',
        'ProjectorSpot:spot_angle=48.0',
        'ShadowedOmni:light_size=0.0',
        'ShadowedOmni:light_cull_mask=2',
        'PlainOmni:visible=false',
      ].map(parseSet),
    };
  }
  const edits = [];
  for (let index = 1; index < args.length; index += 2) {
    if (args[index] !== '--set') throw new Error(`Expected --set, got ${args[index]}`);
    edits.push(parseSet(args[index + 1]));
  }
  if (!edits.length) throw new Error('Pass the scene and at least one --set <path>:<property>=<value>');
  return { fixture: resolveFixture(args[0]).fixtureName, edits };
}

async function editAndRecord({ frames, edit, original, restore }) {
  const { scene, variant, profile } = globalThis.textscene;
  const node = edit && scene.getNode(edit.path);
  const value = edit && (restore ? original : variant(edit.text));
  const recording = profile({ frames });
  if (node && !(await node.set(edit.property, value)))
    throw new Error(`Rejected ${edit.path}.${edit.property}`);
  const records = await recording;
  if (records.length !== 1) throw new Error(`expected one profiled view, got ${records.length}`);
  const { device, timings, drawCallsPerFrame, programs } = records[0];
  return {
    device,
    drawCallsPerFrame,
    programs,
    uploads: timings.uploadsPerFrame * frames,
    uploadedTexels: timings.uploadedTexelsPerFrame * frames,
  };
}

async function measure(page, baseUrl, { fixture, edits }) {
  const diagnostics = attachDiagnostics(page);
  const { target, reason } = await openScene(page, baseUrl, fixture);
  if (!target) throw new Error(reason);
  const capture = async () => {
    const { buffer, reason } = await settleCanvas(page, target);
    if (!buffer) throw new Error(reason);
    return buffer;
  };
  let previous = await capture();
  const results = [];
  let device;
  async function record(edit, original, restore = false) {
    const recording = await page.evaluate(editAndRecord, { frames, edit, original, restore });
    const next = await capture();
    const { changedPixels, sizeMismatch } = compareImages(previous, next);
    if (sizeMismatch) throw new Error(`the canvas changed size during ${JSON.stringify(edit)}`);
    if (edit ? !changedPixels : changedPixels !== 0)
      throw new Error(`unexpected change of ${changedPixels} pixels for ${JSON.stringify(edit)}`);
    const { device: recordedDevice, ...counts } = recording;
    if (!Number.isFinite(counts.uploadedTexels)) throw new Error('expected the texture upload counters');
    device = recordedDevice;
    results.push({
      edit,
      restore,
      ...counts,
      changedPixels,
      sha256: createHash('sha256').update(next).digest('hex'),
    });
    previous = next;
  }
  await record(null);
  const opening = previous;
  for (const edit of edits) {
    const original = await page.evaluateHandle(
      ({ path, property }) => globalThis.textscene.scene.getNode(path).get(property),
      edit
    );
    try {
      await record(edit);
      await record(edit, original, true);
      const { changedPixels } = compareImages(opening, previous);
      if (changedPixels)
        throw new Error(`restoring ${edit.path}.${edit.property} left ${changedPixels} changed pixels`);
    } finally {
      await original.dispose();
    }
  }
  if (loggedErrors(diagnostics).length) throw new Error(errorReport(diagnostics));
  return { fixture, canvas, frames, device, results };
}

export function recordLightEdits(args) {
  const options = lightEdits(args);
  return withParitySession(async (browser, baseUrl) => {
    const context = await createCaptureContext(browser, {
      frameOnOpen: false,
      viewport: windowForCanvas(canvas),
      showPerformance: true,
    });
    try {
      return await measure(await context.newPage(), baseUrl, options);
    } finally {
      await context.close();
    }
  });
}
