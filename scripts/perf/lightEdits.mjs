import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { onlyRecording, withParitySession } from '../godot-ref/capture-ours.mjs';
import { prepareSceneWrite } from '../visual/sceneWrites.mjs';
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
    const samePixels = args[index] === '--set-same-pixels';
    if (args[index] !== '--set' && !samePixels)
      throw new Error(`Expected --set or --set-same-pixels, got ${args[index]}`);
    const edit = parseSet(args[index + 1]);
    edits.push(samePixels ? { ...edit, samePixels } : edit);
  }
  if (!edits.length) throw new Error('Pass the scene and at least one --set <path>:<property>=<value>');
  return { fixture: resolveFixture(args[0]).fixtureName, edits };
}

async function editAndRecord({ frames, prepared, restore }) {
  const recorded = globalThis.textscene.profile({ frames });
  if (!prepared) return recorded;
  const { node, path, property, value, original } = prepared;
  const [records, accepted] = await Promise.all([recorded, node.set(property, restore ? original : value)]);
  if (!accepted) throw new Error(`Rejected write to ${path}.${property}`);
  return records;
}

/** Read the settled node outside the recording, keeping the original value for comparison. */
async function readBack({ node, property, original }) {
  return { original, value: await node.get(property) };
}

async function measure(page, baseUrl, { fixture, edits }, frames) {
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
  async function record(edit, prepared, restore = false) {
    const recording = onlyRecording(await page.evaluate(editAndRecord, { frames, prepared, restore }));
    const next = await capture();
    const readback = prepared ? await page.evaluate(readBack, prepared) : null;
    if (restore && !isDeepStrictEqual(readback.original, readback.value))
      throw new Error(`restoring ${edit.path}.${edit.property} left a different property value`);
    if (edit?.samePixels && !restore && isDeepStrictEqual(readback.original, readback.value))
      throw new Error(`writing ${edit.path}.${edit.property} left the property unchanged`);
    const { changedPixels, sizeMismatch } = compareImages(previous, next);
    if (sizeMismatch) throw new Error(`the canvas changed size during ${JSON.stringify(edit)}`);
    if (edit && !edit.samePixels ? !changedPixels : changedPixels !== 0)
      throw new Error(`unexpected change of ${changedPixels} pixels for ${JSON.stringify(edit)}`);
    const { device: recordedDevice, timings, drawCallsPerFrame, programs } = recording;
    const uploads = Math.round(timings.uploadsPerFrame * frames);
    const uploadedTexels = Math.round(timings.uploadedTexelsPerFrame * frames);
    if (!Number.isFinite(uploadedTexels)) throw new Error('expected the texture upload counters');
    const uniformBufferUploads = Math.round(timings.uniformBufferUploadsPerFrame * frames);
    const uniformBufferBytes = Math.round(timings.uniformBufferBytesPerFrame * frames);
    if (!Number.isFinite(uniformBufferUploads) || !Number.isFinite(uniformBufferBytes))
      throw new Error('expected the uniform buffer upload counters');
    const { objectsPerFrame, primitivesPerFrame } = recording;
    if (
      !Number.isFinite(objectsPerFrame) ||
      !Number.isFinite(primitivesPerFrame) ||
      !Array.isArray(timings.steps)
    )
      throw new Error('expected the viewport counters and measured steps');
    const shadows = timings.steps.find(({ step }) => step === 'Shadows');
    const shadowDrawCallsPerFrame = shadows ? shadows.drawCallsPerFrame : 0;
    if (!Number.isFinite(shadowDrawCallsPerFrame)) throw new Error('expected the shadow draw count');
    device = recordedDevice;
    results.push({
      edit,
      restore,
      readback,
      drawCallsPerFrame,
      shadowDrawCallsPerFrame,
      objectsPerFrame,
      primitivesPerFrame,
      programs,
      uploads,
      uploadedTexels,
      uniformBufferUploads,
      uniformBufferBytes,
      changedPixels,
      sha256: createHash('sha256').update(next).digest('hex'),
    });
    previous = next;
  }
  await record(null);
  const opening = previous;
  for (const edit of edits) {
    const prepared = await prepareSceneWrite(page, edit);
    try {
      await record(edit, prepared);
      await record(edit, prepared, true);
      const { changedPixels } = compareImages(opening, previous);
      if (changedPixels)
        throw new Error(`restoring ${edit.path}.${edit.property} left ${changedPixels} changed pixels`);
    } finally {
      await prepared.dispose();
    }
  }
  if (loggedErrors(diagnostics).length) throw new Error(errorReport(diagnostics));
  return { fixture, canvas, frames, device, results };
}

export function recordLightEdits(args, frames) {
  const options = lightEdits(args);
  return withParitySession(async (browser, baseUrl) => {
    const context = await createCaptureContext(browser, {
      frameOnOpen: false,
      viewport: windowForCanvas(canvas),
      showPerformance: true,
    });
    try {
      return await measure(await context.newPage(), baseUrl, options, frames);
    } finally {
      await context.close();
    }
  });
}
