import { describe, expect, it } from 'vitest';
import { JobRecorder, type JobReport } from '../r3f/frameProfile/jobRecorder.js';
import { jobScene } from '../r3f/frameProfile/jobRecorder.testkit.js';
import {
  jobReportOf,
  registerJobReader,
  runImportStep,
  sampleSceneJobs,
  setJobRecorder,
} from './jobStore.js';
import type { Scene } from './openScene.js';

const newScene = () => ({}) as Scene;

function workerReport(): JobReport {
  const report = new JobRecorder(() => 7).snapshot(true);
  return { ...report, uploads: [{ job: 1, atMs: 0, bytes: 4, cpuMs: 1 }] as JobReport['uploads'] };
}

describe('jobReportOf', () => {
  it('gives null for a scene with no recorder', () => {
    expect(jobReportOf(newScene())).toBeNull();
  });

  it('gives the recorder snapshot when no worker jobs are shown', () => {
    const scene = newScene();
    setJobRecorder(scene, new JobRecorder(() => 7));
    expect(jobReportOf(scene)?.summary).toEqual(new JobRecorder(() => 7).snapshot(false).summary);
    setJobRecorder(scene);
  });
});

describe('requesting a job report', () => {
  it('preserves the new reader when the previous view unmounts', async () => {
    const { scene } = jobScene();
    const previous = jobScene().scene;
    const next = jobScene().scene;
    await next.recordJobs();
    const stop = registerJobReader(scene, (events) => sampleSceneJobs(previous, events));
    const detach = registerJobReader(scene, (events) => sampleSceneJobs(next, events));
    stop.remove();
    expect((await sampleSceneJobs(scene, true)).trace).toMatchObject({ jobs: [], uploads: [] });
    detach.remove();
    expect((await sampleSceneJobs(scene)).trace).toBeNull();
  });

  it('rejects a sample if the recording stops before it arrives', async () => {
    const { scene } = jobScene();
    const drawn = jobScene().scene;
    await scene.recordJobs();
    await drawn.recordJobs();
    const detach = registerJobReader(scene, (events) => sampleSceneJobs(drawn, events));
    const snapshot = sampleSceneJobs(scene);
    void scene.recordJobs(false);
    await expect(snapshot).rejects.toThrow(/scene changed/);
    detach.remove();
  });

  it('keeps a worker revision distinct from the page and switches back when the view leaves', async () => {
    const { scene } = jobScene();
    const drawn = jobScene().scene;
    await scene.recordJobs();
    await drawn.recordJobs();
    drawn.setSource('[gd_scene format=3]\n[node name="Root" type="Node3D"]');
    expect(drawn.revision()).not.toBe(scene.revision());
    const detach = registerJobReader(scene, (events) => sampleSceneJobs(drawn, events));
    const worker = await sampleSceneJobs(scene);
    expect(worker.revision).toBe(drawn.revision());
    expect(worker.trace?.revision).toBe(drawn.revision());
    detach.remove();
    const page = await sampleSceneJobs(scene);
    expect(page.revision).toBe(scene.revision());
    expect(page.trace?.revision).toBe(scene.revision());
  });
});

describe('published worker jobs', () => {
  function attach(scene: Scene) {
    const drawn = jobScene().scene;
    return registerJobReader(scene, (events) => sampleSceneJobs(drawn, events));
  }

  it('keeps each live view’s last frame with its own reader', async () => {
    const { scene } = jobScene();
    await scene.recordJobs();
    const first = attach(scene);
    const second = attach(scene);
    const older = workerReport();
    const newer = workerReport();
    second.publish(newer);
    first.publish(older);
    expect(jobReportOf(scene, true)).toBe(newer);
    second.remove();
    expect(jobReportOf(scene, true)).toBe(older);
    await scene.recordJobs(false);
    await scene.recordJobs();
    expect(jobReportOf(scene, true)?.uploads).toEqual([]);
  });

  it('gives the shown report, with its upload events when asked', () => {
    const scene = newScene();
    const report = workerReport();
    setJobRecorder(scene, new JobRecorder(() => 7));
    attach(scene).publish(report);

    expect(jobReportOf(scene, true)).toBe(report);
    setJobRecorder(scene);
  });

  it('leaves out the upload events unless asked', () => {
    const scene = newScene();
    setJobRecorder(scene, new JobRecorder(() => 7));
    attach(scene).publish(workerReport());

    expect(jobReportOf(scene)).not.toHaveProperty('uploads');
    setJobRecorder(scene);
  });

  it('shows the recorder again for null', () => {
    const scene = newScene();
    setJobRecorder(scene, new JobRecorder(() => 7));
    const view = attach(scene);
    view.publish(workerReport());
    view.publish(null);

    expect(jobReportOf(scene, true)?.uploads).toEqual([]);
    setJobRecorder(scene);
  });
});

describe('runImportStep', () => {
  const surface = {
    positions: new Float32Array(9),
    indices: new Uint32Array([0, 1, 2]),
    isDeformable: false,
  };
  const input = { surface, normalMergeAngle: 60 };
  const step = () => [{ distance: 1, indices: new Uint32Array(3) }];

  it('records the step as a job the recording reports, timed on this thread', () => {
    const scene = newScene();
    setJobRecorder(scene, new JobRecorder(() => 7));

    runImportStep('mesh-lods', input, step);

    const [job] = jobReportOf(scene)!.jobs;
    setJobRecorder(scene);
    expect(job).toMatchObject({ kind: 'mesh-lods', outcome: 'success', outputBytes: 12 });
    expect(job!.attempts[0]).toMatchObject({ path: 'sync', outcome: 'success' });
    expect(job!.attempts[0]!.executionMs).not.toBeNull();
  });

  it('gives the step output with no recording', () => {
    expect(runImportStep('mesh-lods', input, step)).toHaveLength(1);
  });

  it('records a failed step and passes its error on', () => {
    const scene = newScene();
    setJobRecorder(scene, new JobRecorder(() => 7));

    expect(() =>
      runImportStep('mesh-lods', input, () => {
        throw new Error('no LODs');
      })
    ).toThrow('no LODs');

    const [job] = jobReportOf(scene)!.jobs;
    setJobRecorder(scene);
    expect(job!.outcome).toBe('failed');
  });
});
