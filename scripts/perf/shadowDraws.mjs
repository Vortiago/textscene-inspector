import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  fixtureFileUrl,
  profileCanvas,
  withHostGpuSession,
  withParitySession,
} from '../godot-ref/capture-ours.mjs';
import { sceneCameraPath } from '../godot-ref/ourCamera.mjs';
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

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const projectRoot = 'demos/perf/shadows';
const fixture = projectRoot + '/casters.tscn';
const camera = 'Camera';

/** One surface per generated box makes a WebGL shadow draw comparable to a Godot shadow object. */
export function compareShadowDraws({ recording, source, expected, actual, objects, canvas }) {
  const shadows = recording.timings?.steps?.find(({ step }) => step === 'Shadows');
  const draws = shadows?.drawCallsPerFrame;
  if (!Number.isFinite(draws)) throw new Error('Missing WebGL shadow draw count');
  const pixels = compareImages(expected, actual, { overDelta: 2 });
  if (pixels.sizeMismatch || pixels.width !== canvas.width || pixels.height !== canvas.height)
    throw new Error('Expected both shadow captures to have the requested canvas size');
  return {
    sceneSha256: digest(source),
    referenceSha256: digest(expected),
    sha256: digest(actual),
    draws,
    gap: draws - objects,
    pixels,
    recording,
  };
}

/** A generated project in one page, using the same subscene URLs as an unlisted demo. */
async function capture(browser, baseUrl, { frames, saturate }, { source, project, out, objects, canvas }) {
  const path = sceneCameraPath(source, camera);
  if (!path) throw new Error('Missing generated shadow camera');
  const context = await createCaptureContext(browser, {
    frameOnOpen: false,
    viewport: windowForCanvas(canvas),
    showPerformance: true,
  });
  try {
    const page = await context.newPage();
    const diagnostics = attachDiagnostics(page);
    const files = new Map([
      [fixture, source],
      [projectRoot + '/project.godot', project],
    ]);
    for (const [file, body] of files) {
      const url = new URL(fixtureFileUrl(file), baseUrl);
      await page.route(url.href, (route) => route.fulfill({ body, contentType: 'text/plain' }));
    }
    const { target, reason } = await openScene(page, baseUrl, fixture, { camera: path });
    if (!target) throw new Error(reason);
    const settled = await settleCanvas(page, target);
    if (!settled.buffer) throw new Error(settled.reason);
    const recording = await profileCanvas(page, frames, { saturate });
    if (loggedErrors(diagnostics).length) throw new Error(errorReport(diagnostics));
    return compareShadowDraws({
      recording,
      source,
      expected: await readFile(out),
      actual: settled.buffer,
      objects,
      canvas,
    });
  } finally {
    await context.close();
  }
}

export function withShadowDraws(options, check) {
  const { frames, hostGpu } = options;
  const session = hostGpu ? withHostGpuSession : withParitySession;
  return session((browser, baseUrl) =>
    check({
      reference: { sceneCamera: true, sceneCameraPath: camera, gpuTimeFrames: hostGpu ? frames : 0 },
      capture: (view) => capture(browser, baseUrl, options, view),
    })
  );
}
