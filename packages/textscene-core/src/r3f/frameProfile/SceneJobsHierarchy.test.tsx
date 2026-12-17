import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setJobRecorder } from '../../scene/jobStore';
import { useOptionalHierarchy, type HierarchyContextValue } from '../contexts/HierarchyContext';
import { JobRecorder } from './jobRecorder';
import { jobScene } from './jobRecorder.testkit';
import { SceneJobsHierarchy } from './SceneJobsHierarchy';

function renderReading(scene: Parameters<typeof SceneJobsHierarchy>[0]['scene']) {
  const read: { value: HierarchyContextValue | null } = { value: null };
  function Reader() {
    read.value = useOptionalHierarchy();
    return null;
  }
  render(
    <SceneJobsHierarchy scene={scene}>
      <Reader />
    </SceneJobsHierarchy>
  );
  return read;
}

describe('SceneJobsHierarchy', () => {
  it('gives its children the scene with no scene graph', () => {
    const { scene } = jobScene();

    const read = renderReading(scene);

    expect(read.value).toMatchObject({ scene, sceneGraph: null });
  });

  it('gives its children no jobs while the scene records none', () => {
    const { scene } = jobScene();

    expect(renderReading(scene).value?.jobs).toBeUndefined();
  });

  it('gives its children the jobs once the scene records', () => {
    const { scene } = jobScene();
    const recorder = new JobRecorder(() => 0);
    const read = renderReading(scene);

    act(() => setJobRecorder(scene, recorder));

    expect(read.value?.jobs?.recorder).toBe(recorder);
  });
});
