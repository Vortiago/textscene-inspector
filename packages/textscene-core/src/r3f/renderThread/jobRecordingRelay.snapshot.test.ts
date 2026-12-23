import { describe, expect, it, onTestFinished } from 'vitest';
import { registerJobReader, sampleSceneJobs, setJobRecorder } from '../../scene/jobStore';
import { manualClock } from '../frameProfile/frameProfile.testkit';
import { JobRecorder } from '../frameProfile/jobRecorder';
import { jobScene, noiseSheet } from '../frameProfile/jobRecorder.testkit';
import { serveWorkerJobRecording, type JobRecordingProtocol } from './jobRecordingRelay';
import { jobRecordingPair } from './jobRecordingRelay.testkit';
import { channelPair } from './portChannel.testkit';

describe('reading jobs between rendered frames', () => {
  it('bounds a new snapshot by its request without retiming a previously published frame', async () => {
    const { page, worker } = channelPair<JobRecordingProtocol>();
    const { scene } = jobScene();
    const writer = serveWorkerJobRecording(worker, async (task) => task?.());
    writer.sceneOpened(scene);
    const clock = manualClock();
    // Page request and translated worker time from Chromium with reduced timer precision.
    const request = 13861.5;
    const recorder = new JobRecorder(scene.revision, { ...clock, timeOrigin: 1797986930194.3 });
    setJobRecorder(scene, recorder);
    const previous = recorder.snapshot(true);
    const drawn = jobScene().scene;
    registerJobReader(scene, (events) => sampleSceneJobs(drawn, events)).publish(previous);
    clock.advance(13861.39990234375);
    const { drop } = noiseSheet(recorder.view());
    onTestFinished(drop);
    const sample = () => page.request('sampleJobs', [1, true, request]);
    const { trace } = await sample();
    expect(trace?.endMs).toBe(request);
    expect(trace?.jobs).toHaveLength(1);
    expect(trace?.jobs[0]?.queuedMs).toBe(clock.now());
    expect(previous).toMatchObject({ endMs: 0, jobs: [] });
    clock.advance(2);
    expect((await sample()).trace?.endMs).toBe(clock.now());
  });

  it('waits for recording to start and sees jobs the worker has yet to publish', async () => {
    const { scene, drawn } = jobRecordingPair();
    await scene.recordJobs();
    expect((await sampleSceneJobs(scene)).trace).toMatchObject({ jobs: [] });
    const { drop } = noiseSheet(drawn.view());
    onTestFinished(drop);
    expect(scene.jobs()?.jobs).toHaveLength(0);
    const { trace } = await sampleSceneJobs(scene, true);
    expect(trace?.jobs).toHaveLength(1);
    expect(trace?.uploads).toEqual([]);
    expect((await sampleSceneJobs(scene)).trace).not.toHaveProperty('uploads');
    await scene.recordJobs(false);
    expect((await sampleSceneJobs(scene)).trace).toBeNull();
  });

  it('pairs jobs with the revision of the scene that rendered them', async () => {
    const { scene, drawn } = jobRecordingPair();
    await scene.recordJobs();
    drawn.scene.setSource('[gd_scene format=3]\n[node name="Room" type="Node3D"]');
    expect(drawn.scene.revision()).not.toBe(scene.revision());
    const { revision, trace } = await sampleSceneJobs(scene);
    expect(revision).toBe(drawn.scene.revision());
    expect(trace?.revision).toBe(revision);
  });

  it('samples the surviving worker when the newest view of one scene closes', async () => {
    const { scene, drawn } = jobRecordingPair();
    await scene.recordJobs();
    await sampleSceneJobs(scene);
    const { drop } = noiseSheet(drawn.view());
    onTestFinished(drop);
    const next = jobRecordingPair(scene);
    expect((await sampleSceneJobs(scene)).trace?.jobs).toHaveLength(0);
    const pending = sampleSceneJobs(scene);
    next.reader.dispose();
    await expect(pending).rejects.toThrow(/scene changed/);
    expect((await sampleSceneJobs(scene)).trace?.jobs).toHaveLength(1);
  });

  it('rejects a response that crosses a scene edit or replacement', async () => {
    const { scene, writer } = jobRecordingPair();
    await scene.recordJobs();
    const pending = sampleSceneJobs(scene);
    scene.setSource('[gd_scene format=3]\n[node name="Room" type="Node3D"]');
    await expect(pending).rejects.toThrow(/scene changed/);
    writer.sceneOpened(jobScene().scene);
    await expect(sampleSceneJobs(scene)).rejects.toThrow(/scene changed/);
  });

  it('rejects an outstanding read on detach and resumes sampling on the page', async () => {
    const { scene, reader } = jobRecordingPair();
    await scene.recordJobs();
    const pending = sampleSceneJobs(scene);
    reader.dispose();
    await expect(pending).rejects.toThrow(/scene changed/);
    expect(await sampleSceneJobs(scene, true)).toMatchObject({
      revision: scene.revision(),
      trace: { jobs: [], uploads: [] },
    });
  });
});
