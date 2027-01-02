import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { FrameRecording } from '../frameStats';
import type { Run } from './recordRun';
import { RunSender } from './RunSender';

const RECORDING = {
  fps: 30,
  frameMs: 33.3,
  cpuMs: 2,
  drawCallsPerFrame: 10,
  objectsPerFrame: 0,
  primitivesPerFrame: 0,
  programs: 4,
  frames: 120,
  lastFrameAt: 2000,
  mode: 'display',
  displayTicks: 120,
  framesPerDisplayFrame: 1,
  warmupFrames: 0,
  warmupMs: 0,
  gpuSpread: null,
  device: {
    gpu: 'Test GPU',
    url: 'https://preview.example/',
    canvas: { width: 100, height: 100, pixelRatio: 1 },
    storedDepthRead: 'sampled',
    features: { floatLinear: true, floatRender: true, norm16: true, probeByte: 128 },
  },
  timings: {
    gpuMs: null,
    gpuBusyShare: null,
    gpuSamples: 0,
    gpuPending: 0,
    gpuDropped: 0,
    hasGpuTimer: false,
    uploadsPerFrame: 0,
    uploadedTexelsPerFrame: 0,
    uniformBufferUploadsPerFrame: 0,
    uniformBufferBytesPerFrame: 0,
    sceneRendersPerFrame: 0,
    shadowDrawCallsPerFrame: 0,
    shadowObjectsPerFrame: 0,
    shadowRecordUploadsPerFrame: 0,
    shadowRecordBytesPerFrame: 0,
    positionalShadowUpdatesPerFrame: 0,
    positionalShadowReusesPerFrame: 0,
    spatialSceneReadsPerFrame: 0,
    spatialBlockPacksPerFrame: 0,
    worldTransformsPerFrame: 0,
    boundsUpdatesPerFrame: 0,
    boundsTestedPerFrame: 0,
    boundsInViewPerFrame: 0,
    tightShadowUpdatesPerFrame: 0,
    depthOnlyShadowPassesPerFrame: 0,
    colourShadowPassesPerFrame: 0,
    particleStepsPerFrame: 0,
    particleReadbacksPerFrame: 0,
    steps: [],
  },
} satisfies FrameRecording;

function runOf(views: FrameRecording[]): Run {
  return { views, functions: { unavailableReason: 'no sampler in this test' } };
}

/** A record call the test settles by hand. */
function pendingRecord() {
  let settle!: { resolve: (run: Run) => void; reject: (error: Error) => void };
  const record = () => new Promise<Run>((resolve, reject) => (settle = { resolve, reject }));
  return { record, settle: () => settle };
}

describe('RunSender', () => {
  it('offers a Send link to a filled-in GitHub issue once a run is recorded', async () => {
    const { record, settle } = pendingRecord();
    render(<RunSender record={record} />);
    fireEvent.click(screen.getByRole('button', { name: 'Record run' }));
    await act(async () => settle().resolve(runOf([RECORDING])));
    const send = screen.getByRole('link', { name: 'Send to GitHub' });
    expect(send.getAttribute('href')).toMatch(
      /^https:\/\/github\.com\/Vortiago\/textscene-inspector\/issues\/new\?/
    );
    expect(send.getAttribute('href')).toContain('Test+GPU');
  });

  it('shows the run as recording, and takes no second press meanwhile', () => {
    render(<RunSender record={pendingRecord().record} />);
    fireEvent.click(screen.getByRole('button', { name: 'Record run' }));
    expect(screen.getByRole('button', { name: 'Recording…' })).toHaveProperty('disabled', true);
  });

  it('shows why a run failed, and offers to record again (edge case)', async () => {
    const { record, settle } = pendingRecord();
    render(<RunSender record={record} />);
    fireEvent.click(screen.getByRole('button', { name: 'Record run' }));
    await act(async () => settle().reject(new Error('no frame in 5000 ms')));
    expect(screen.getByRole('alert').textContent).toBe('no frame in 5000 ms');
    expect(screen.getByRole('button', { name: 'Record run' })).toBeTruthy();
  });

  it('shows why a recorded run could not become an issue (error case)', async () => {
    const { record, settle } = pendingRecord();
    render(<RunSender record={record} />);
    fireEvent.click(screen.getByRole('button', { name: 'Record run' }));
    await act(async () => settle().resolve(runOf([])));
    expect(screen.getByRole('alert').textContent).not.toBe('');
    expect(screen.getByRole('button', { name: 'Record run' })).toBeTruthy();
  });

  it('offers to record again after a recorded run', async () => {
    const { record, settle } = pendingRecord();
    render(<RunSender record={record} />);
    fireEvent.click(screen.getByRole('button', { name: 'Record run' }));
    await act(async () => settle().resolve(runOf([RECORDING])));
    expect(screen.getByRole('button', { name: 'Record again' })).toBeTruthy();
  });
});
