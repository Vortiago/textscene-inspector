import { DEFAULT_QUALITY } from '@textscene/utils/viewShow';
import { describe, expect, it } from 'vitest';
import type { DrawStats, FrameRecording } from '../frameStats';
import type { FunctionProfile } from '../functionTimes/sampleFunctions';
import { runIssueUrl } from './runIssue';

/** The longest new-issue link GitHub opens. */
const MAX_ISSUE_URL_LENGTH = 8000;

const RECORDING: FrameRecording = {
  fps: 8.04,
  frameMs: 124.375,
  cpuMs: 3.456,
  drawCallsPerFrame: 212,
  objectsPerFrame: 0,
  primitivesPerFrame: 1500,
  programs: 4,
  frames: 120,
  lastFrameAt: 2000,
  mode: 'display',
  displayTicks: 120,
  framesPerDisplayFrame: 1,
  warmupFrames: 0,
  warmupMs: 0,
  gpuSpread: { medianMs: 118.5, lowMs: 110.25, highMs: 131 },
  device: {
    gpu: 'Adreno (TM) 830',
    url: 'https://preview.example/?fixture=dungeon.tscn',
    canvas: { width: 1440, height: 2856, pixelRatio: 3 },
    storedDepthRead: 'sampled',
    features: { floatLinear: true, floatRender: true, norm16: false, probeByte: 128 },
  },
  timings: {
    gpuMs: 120.5,
    gpuBusyShare: 120.5 / 124.375,
    gpuSamples: 117,
    gpuPending: 2,
    gpuDropped: 1,
    hasGpuTimer: true,
    uploadsPerFrame: 0,
    uploadedTexelsPerFrame: 0,
    uniformBufferUploadsPerFrame: 2.5,
    uniformBufferBytesPerFrame: 6144,
    sceneRendersPerFrame: 0,
    shadowDrawCallsPerFrame: 0,
    shadowObjectsPerFrame: 0,
    shadowRecordUploadsPerFrame: 0,
    shadowRecordBytesPerFrame: 0,
    positionalShadowUpdatesPerFrame: 2,
    positionalShadowReusesPerFrame: 4.5,
    spatialSceneReadsPerFrame: 2,
    spatialBlockPacksPerFrame: 6,
    worldTransformsPerFrame: 0,
    boundsUpdatesPerFrame: 0,
    boundsTestedPerFrame: 0,
    boundsInViewPerFrame: 0,
    tightShadowUpdatesPerFrame: 1,
    depthOnlyShadowPassesPerFrame: 1,
    colourShadowPassesPerFrame: 0,
    particleStepsPerFrame: 3.5,
    particleReadbacksPerFrame: 2,
    steps: [
      {
        step: '2D lights',
        cpuMs: 0.5,
        gpuMs: 100.25,
        runsPerFrame: 1,
        drawCallsPerFrame: 146,
        trianglesPerFrame: 492,
        linesPerFrame: 2,
        pointsPerFrame: 16000,
      },
      {
        step: 'Other',
        cpuMs: 2.956,
        gpuMs: null,
        runsPerFrame: 1,
        drawCallsPerFrame: 66,
        trianglesPerFrame: 1.5,
        linesPerFrame: 0,
        pointsPerFrame: 0,
      },
    ],
  },
};

function draw(object: string, gpuMs: number): DrawStats {
  return {
    step: '2D lights',
    object,
    material: 'ShaderMaterial',
    gpuMs,
    gpuSpread: { medianMs: gpuMs, lowMs: gpuMs, highMs: gpuMs },
    callsPerFrame: 2,
  };
}

const STALL = {
  recordedFrames: 43,
  expectedFrames: 120,
  reason: 'no frame in 5000 ms, so the view stopped drawing',
};

const NO_SAMPLER: FunctionProfile = { unavailableReason: 'this browser has no JS Self-Profiling API' };

function urlOf(views: FrameRecording[], functions: FunctionProfile = NO_SAMPLER): string {
  return runIssueUrl({ views, functions });
}

/** The new issue's title and body that `url` fills in. */
function issueOf(url: string): { title: string; body: string } {
  const params = new URL(url).searchParams;
  return { title: params.get('title') ?? '', body: params.get('body') ?? '' };
}

describe('runIssueUrl', () => {
  it("opens a new issue of the project's repository", () => {
    const url = new URL(urlOf([RECORDING]));
    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/Vortiago/textscene-inspector/issues/new');
  });

  it('reports the active overrides for each view', () => {
    const quality = { ...DEFAULT_QUALITY, renderScale: 0.75, shadows: false, ssr: false };
    const device = { ...RECORDING.device, quality };
    expect(issueOf(urlOf([{ ...RECORDING, device }])).body).toContain('75% scale, disabled: shadows, ssr');
  });

  it('titles the run with its GPU and frame rate', () => {
    expect(issueOf(urlOf([RECORDING])).title).toBe('Performance run: Adreno (TM) 830, 8.0 FPS');
  });

  it('names the page, the canvas and the frame and GPU times of the run', () => {
    const { body } = issueOf(urlOf([RECORDING]));
    expect(body).toContain('https://preview.example/?fixture=dungeon.tscn');
    expect(body).toContain('0 texture uploads a frame (0 texels)');
    expect(body).toContain('2.5 uniform buffer uploads a frame (6.0 KiB)');
    expect(body).toContain('2 shader scene reads, 6 blocks packed');
    expect(body).toContain('3.5 GPU particle steps, 2 pose readbacks a frame');
    expect(body).toContain('Positional shadows · 2 updated (1 tightly culled), 4.5 reused a frame');
    expect(body).toContain('Shadow atlases · 1 depth only, 0 with colour a frame');
    expect(body).toContain('1440×2856 at pixel ratio 3');
    expect(body).toContain('124.38 ms a frame over 120 frames, CPU 3.46 ms');
    expect(body).toContain('GPU 120.50 ms (median 118.50, 10th 110.25, 90th 131.00)');
    expect(body).toContain('97% of frame interval');
    expect(body).toContain('117 GPU samples, 2 pending, 1 dropped');
  });

  it('marks a view that stopped drawing as partial, with its frames and the reason', () => {
    const { title, body } = issueOf(urlOf([{ ...RECORDING, frames: 43, stall: STALL }]));
    expect(title).toBe('Performance run: Adreno (TM) 830, 8.0 FPS, partial');
    expect(body).toContain(
      '- Partial: 43 of 120 frames, as the recording ended early: no frame in 5000 ms, so the view stopped drawing'
    );
  });

  it('marks a run whose draw recording stopped early as partial, under its draws', () => {
    const drawCoverage = { ...RECORDING.timings, stall: STALL };
    const { title, body } = issueOf(urlOf([{ ...RECORDING, draws: [draw('Floor', 1)], drawCoverage }]));
    expect(title).toBe('Performance run: Adreno (TM) 830, 8.0 FPS, partial');
    expect(body).toContain('A second recording of 43 frames timed each draw');
    expect(body).toContain(
      'The draw recording is partial: 43 of 120 frames, as the recording ended early: no frame in 5000 ms'
    );
  });

  it('says why a view has no draw times', () => {
    const noDrawsReason = 'a view stopped drawing in the first recording';
    expect(issueOf(urlOf([{ ...RECORDING, noDrawsReason }])).body).toContain(
      'No draw times: a view stopped drawing in the first recording.'
    );
  });

  it('names the programs the renderer held, as the Performance panel does', () => {
    expect(issueOf(urlOf([RECORDING])).body).toContain('- 4 programs');
  });

  it('says the browser offers no GPU timer, as the Performance panel does (edge case)', () => {
    const timings = { ...RECORDING.timings, gpuMs: null, hasGpuTimer: false };
    const { body } = issueOf(urlOf([{ ...RECORDING, timings, gpuSpread: null }]));
    expect(body).toContain('- GPU n/a: this browser offers no GPU timer');
  });

  it("names the page's read of the sun's stored depth and the GPU features it rests on", () => {
    const { body } = issueOf(urlOf([RECORDING]));
    expect(body).toContain(
      '- Stored depth read: sampled, probe byte 128, float linear yes, float render yes, norm16 no'
    );
  });

  it("lists each step's CPU time, GPU time, draws and runs in a table", () => {
    const { body } = issueOf(urlOf([RECORDING]));
    expect(body).toContain('| 2D lights | 0.50 | 100.25 | 146 | 1 | 492 | 2 | 16000 |');
    expect(body).toContain('| Other | 2.96 | – | 66 | 1 | 1.5 | 0 | 0 |');
  });

  it('lists each draw with its step, object, material, GPU spread and calls', () => {
    const { body } = issueOf(urlOf([{ ...RECORDING, draws: [draw('Floor', 4.5)] }]));
    expect(body).toContain('| 2D lights | Floor | ShaderMaterial | 4.50 | 4.50 | 4.50 | 2 |');
  });

  it('says the draws were timed over frames of their own', () => {
    const { body } = issueOf(urlOf([{ ...RECORDING, draws: [draw('Floor', 4.5)] }]));
    expect(body).toContain('A second recording of 120 frames timed each draw, clear and blit');
  });

  it('reports missing draw samples independently of the frame timing window', () => {
    const drawCoverage = { hasGpuTimer: true, gpuSamples: 1, gpuPending: 110, gpuDropped: 9 };
    const { body } = issueOf(urlOf([{ ...RECORDING, drawCoverage, draws: [draw('Floor', 4.5)] }]));
    const lines = body.split('\n');
    expect(lines.find((line) => line.startsWith('- GPU '))).toContain(
      '117 GPU samples, 2 pending, 1 dropped'
    );
    expect(lines.find((line) => line.startsWith('A second recording'))).toContain(
      '1 GPU sample, 110 pending, 9 dropped'
    );
  });

  it('leaves out the fastest draws that do not fit a URL, and counts them (edge case)', () => {
    const draws = Array.from({ length: 400 }, (_, index) => draw(`Tile${index}`, 400 - index));
    const url = urlOf([{ ...RECORDING, draws }]);
    const { body } = issueOf(url);
    expect(url.length).toBeLessThanOrEqual(MAX_ISSUE_URL_LENGTH);
    const shown = body.match(/\bTile\d+\b/g) ?? [];
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(draws.length);
    expect(shown).toEqual(draws.slice(0, shown.length).map((row) => row.object));
    expect(body.split('\n')).toContain(`${draws.length - shown.length} more rows left out.`);
  });

  it('lists the draws by calls alone, most first, when the browser offers no GPU timer (edge case)', () => {
    const timings = { ...RECORDING.timings, gpuMs: null, hasGpuTimer: false };
    const untimed = (object: string, callsPerFrame: number) => ({
      ...draw(object, 0),
      gpuMs: null,
      gpuSpread: null,
      callsPerFrame,
    });
    const draws = [untimed('Clear', 1), untimed('Light2D2', 79)];
    const { body } = issueOf(urlOf([{ ...RECORDING, timings, gpuSpread: null, draws }]));
    expect(body).toContain('| Step | Object or call | Material or buffers | Calls |');
    const rows = body
      .split('\n')
      .filter((line) => line.includes('ShaderMaterial'))
      .map((line) =>
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim())
      );
    expect(rows).toEqual([
      ['2D lights', 'Light2D2', 'ShaderMaterial', '79'],
      ['2D lights', 'Clear', 'ShaderMaterial', '1'],
    ]);
  });

  it('keeps a draw whose names hold a table border or a line break in its own row (edge case)', () => {
    const named = { ...draw('Left|Right', 4.5), material: 'Two\nLines' };
    const { body } = issueOf(urlOf([{ ...RECORDING, draws: [named] }]));
    expect(body).toContain('| 2D lights | Left\\|Right | Two Lines | 4.50 |');
  });

  it('lists fewer functions when the views leave too little room for them all', () => {
    const longPage = {
      ...RECORDING,
      device: { ...RECORDING.device, url: `https://p.example/${'x'.repeat(5000)}` },
    };
    const functions: FunctionProfile = {
      intervalMs: 10,
      samples: 100,
      idleSamples: 0,
      functions: Array.from({ length: 20 }, (_, index) => ({
        name: `function${index}`,
        source: `three/build/three.module.js:${'1'.repeat(100)}`,
        selfMs: 20 - index,
        totalMs: 20 - index,
      })),
    };
    const url = urlOf([longPage], functions);
    expect(url.length).toBeLessThanOrEqual(MAX_ISSUE_URL_LENGTH);
    expect(issueOf(url).body).toContain('| function0 |');
    expect(issueOf(url).body).not.toContain('| function19 |');
  });

  it('fails with the length when the run does not fit a URL without its draws (error case)', () => {
    const longPage = {
      ...RECORDING,
      device: { ...RECORDING.device, url: `https://p.example/${'x'.repeat(9000)}` },
    };
    expect(() => urlOf([longPage])).toThrow(/expected an issue link of at most 8000 characters, got \d+/);
  });

  it('lists the functions by own time per frame, with their total time and source line', () => {
    const functions: FunctionProfile = {
      intervalMs: 10,
      samples: 1500,
      idleSamples: 600,
      functions: [{ name: 'renderLights', source: 'core/src/r3f/lights.ts:5', selfMs: 2.5, totalMs: 10 }],
    };
    const { body } = issueOf(urlOf([RECORDING], functions));
    expect(body).toContain('1500 samples, one every 10 ms, 40 % of them outside any script.');
    expect(body).toContain('| 2.50 | 10.00 | renderLights | core/src/r3f/lights.ts:5 |');
  });

  it("warns that the browser's sampler can credit time to another function than the one that spent it", () => {
    const functions: FunctionProfile = { intervalMs: 10, samples: 1, idleSamples: 0, functions: [] };
    const { body } = issueOf(urlOf([RECORDING], functions));
    expect(body).toContain('A sample can land in another function than the one that spent the time');
  });

  it('says why a run has no function times (edge case)', () => {
    const { body } = issueOf(urlOf([RECORDING]));
    expect(body).toContain('No function times: this browser has no JS Self-Profiling API.');
  });

  it('gives each recorded view its own section', () => {
    const { body } = issueOf(urlOf([RECORDING, { ...RECORDING, fps: 59.9 }]));
    expect(body).toContain('## View 1: 8.0 FPS');
    expect(body).toContain('## View 2: 59.9 FPS');
  });

  it('names a GPU the browser hides as unnamed (edge case)', () => {
    const hidden = { ...RECORDING, device: { ...RECORDING.device, gpu: null } };
    expect(issueOf(urlOf([hidden])).title).toBe('Performance run: unnamed GPU, 8.0 FPS');
  });
});
