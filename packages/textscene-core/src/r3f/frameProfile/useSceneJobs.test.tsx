import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setJobRecorder } from '../../scene/jobStore';
import { JobRecorder } from './jobRecorder';
import { jobScene } from './jobRecorder.testkit';
import { useSceneJobs } from './useSceneJobs';

describe('useSceneJobs', () => {
  it('answers a view of the recorder the scene holds', () => {
    const { scene } = jobScene();
    const recorder = new JobRecorder(() => 0);
    setJobRecorder(scene, recorder);

    const { result } = renderHook(() => useSceneJobs(scene));

    expect(result.current?.recorder).toBe(recorder);
  });

  it('answers undefined while the scene records no jobs', () => {
    const { scene } = jobScene();

    const { result } = renderHook(() => useSceneJobs(scene));

    expect(result.current).toBeUndefined();
  });

  it('follows the scene when it starts and stops recording', () => {
    const { scene } = jobScene();
    const recorder = new JobRecorder(() => 0);
    const { result } = renderHook(() => useSceneJobs(scene));

    act(() => setJobRecorder(scene, recorder));
    expect(result.current?.recorder).toBe(recorder);

    act(() => setJobRecorder(scene));
    expect(result.current).toBeUndefined();
  });

  it('keeps one view while the recorder is unchanged', () => {
    const { scene } = jobScene();
    setJobRecorder(scene, new JobRecorder(() => 0));
    const { result, rerender } = renderHook(() => useSceneJobs(scene));
    const first = result.current;

    rerender();

    expect(result.current).toBe(first);
  });
});
