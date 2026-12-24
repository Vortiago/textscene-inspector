import { describe, expect, it, vi } from 'vitest';
import type { Scene } from '../../scene/openScene.js';
import { jobReportOf, setJobRecorder } from '../../scene/jobStore.js';
import { JobRecorder, type JobReport } from '../frameProfile/jobRecorder.js';
import { channelPair } from './portChannel.testkit';
import type { JobRecordingProtocol } from './jobRecordingRelay';
import { servePageJobRecording, serveWorkerJobRecording } from './jobRecordingRelay.js';
import { configureJobWorkers, pageJobPolicy } from '../../workers/jobPolicy.js';

vi.mock('../../workers/jobPolicy.js', async (actual) => ({
  ...(await actual<typeof import('../../workers/jobPolicy.js')>()),
  configureJobWorkers: vi.fn(),
}));

const delivered = () => new Promise((resolve) => setTimeout(resolve, 10));

function sceneWithJobs(report: JobReport | null = null) {
  return { recordJobs: vi.fn(async () => {}), jobs: vi.fn(() => report) } as unknown as Scene;
}

function workerReport(revision: number): JobReport {
  const report = new JobRecorder(() => revision).snapshot(true);
  return { ...report, uploads: [{ job: 1, atMs: 0, bytes: 4, cpuMs: 1 }] as JobReport['uploads'] };
}

function relayed() {
  const { page, worker } = channelPair<JobRecordingProtocol>();
  return {
    page: servePageJobRecording(page),
    worker: serveWorkerJobRecording(worker, async (task) => task?.()),
  };
}

describe('the job recording relay', () => {
  it("records jobs in the worker's scene while the page's scene records", async () => {
    const { page, worker } = relayed();
    const pageScene = sceneWithJobs();
    const drawn = sceneWithJobs();
    worker.sceneOpened(drawn);
    page.show(pageScene);

    setJobRecorder(pageScene, new JobRecorder(() => 1));
    await delivered();
    expect(drawn.recordJobs).toHaveBeenLastCalledWith(true);

    setJobRecorder(pageScene);
    await delivered();
    expect(drawn.recordJobs).toHaveBeenLastCalledWith(false);
  });

  it("answers the page's scene with the jobs the worker's scene recorded", async () => {
    const { page, worker } = relayed();
    const pageScene = sceneWithJobs();
    const report = workerReport(3);
    worker.sceneOpened(sceneWithJobs(report));
    page.show(pageScene);
    setJobRecorder(pageScene, new JobRecorder(() => 3));

    worker.report();
    await delivered();

    expect(jobReportOf(pageScene, true)).toEqual(report);
  });

  it('leaves out the upload events unless asked', async () => {
    const { page, worker } = relayed();
    const pageScene = sceneWithJobs();
    worker.sceneOpened(sceneWithJobs(workerReport(1)));
    page.show(pageScene);
    setJobRecorder(pageScene, new JobRecorder(() => 1));

    worker.report();
    await delivered();

    expect(jobReportOf(pageScene, false)).not.toHaveProperty('uploads');
  });

  it("drops a report of the scene the worker drew before the page's next", async () => {
    const { page, worker } = relayed();
    const before = sceneWithJobs();
    const next = sceneWithJobs();
    worker.sceneOpened(sceneWithJobs(workerReport(1)));
    page.show(before);
    page.show(next);
    setJobRecorder(next, new JobRecorder(() => 1));

    worker.report();
    await delivered();

    expect(jobReportOf(next, true)?.uploads).toEqual([]);
  });

  it('answers nothing for a scene that records no jobs', async () => {
    const { page, worker } = relayed();
    const pageScene = sceneWithJobs();
    worker.sceneOpened(sceneWithJobs(workerReport(1)));
    page.show(pageScene);

    worker.report();
    await delivered();

    expect(jobReportOf(pageScene, true)).toBeNull();
  });

  it("gives the worker's job workers the page's width while nothing records", async () => {
    const { page, worker } = relayed();
    worker.sceneOpened(sceneWithJobs());
    page.show(sceneWithJobs());
    await delivered();
    expect(configureJobWorkers).toHaveBeenCalledWith(pageJobPolicy().requested);
  });
});
