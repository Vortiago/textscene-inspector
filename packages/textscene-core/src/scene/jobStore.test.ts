import { describe, expect, it } from 'vitest';
import { JobRecorder, type JobReport } from '../r3f/frameProfile/jobRecorder.js';
import { jobReportOf, setJobRecorder, showWorkerJobs } from './jobStore.js';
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

describe('showWorkerJobs', () => {
  it('gives the shown report, with its upload events when asked', () => {
    const scene = newScene();
    const report = workerReport();
    setJobRecorder(scene, new JobRecorder(() => 7));
    showWorkerJobs(scene, report);

    expect(jobReportOf(scene, true)).toBe(report);
    setJobRecorder(scene);
  });

  it('leaves out the upload events unless asked', () => {
    const scene = newScene();
    setJobRecorder(scene, new JobRecorder(() => 7));
    showWorkerJobs(scene, workerReport());

    expect(jobReportOf(scene)).not.toHaveProperty('uploads');
    setJobRecorder(scene);
  });

  it('shows the recorder again for null', () => {
    const scene = newScene();
    setJobRecorder(scene, new JobRecorder(() => 7));
    showWorkerJobs(scene, workerReport());
    showWorkerJobs(scene, null);

    expect(jobReportOf(scene, true)?.uploads).toEqual([]);
    setJobRecorder(scene);
  });
});
