import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { addAfterEffect, addEffect, useThree } from '@react-three/fiber';
import { useViewQuality, useViewShow } from '../viewShow/ViewShowContext.js';
import { countSceneRender, startFrameCount, type FrameProfile } from './frameProfile.js';
import { useViewStatusStore } from '../viewStatus/ViewStatusContext.js';
import { timeSceneDraws } from './sceneDrawStep.js';
import { useCanvasWorkspace } from '../contexts/CanvasWorkspaceContext.js';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';

/** Mounted once in each top-level `<Canvas>`. Only `show.performance` times the steps: a GPU query each. */
export function FrameProfiler(): null {
  const { performance: isTimed, fog } = useViewShow();
  const quality = useViewQuality();
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const get = useThree((state) => state.get);
  const store = useViewStatusStore();
  const jobs = useOptionalHierarchy()?.jobs;
  const currentJobs = useRef(jobs);
  // Godot's monitor counts the 3D scene render only, so a 2D view counts no object.
  const countsSurfaces = useCanvasWorkspace() === '3d';
  const [profile, setProfile] = useState<FrameProfile | null>(null);

  useLayoutEffect(() => {
    profile?.setJobs(jobs);
    if (currentJobs.current === jobs) return;
    currentJobs.current = jobs;
    const frame = store?.status().frame;
    if (frame?.jobs) store?.frameMeasured({ ...frame, jobs: undefined });
  }, [profile, jobs, store]);

  useEffect(() => {
    if (!store) return undefined;
    const profile = startFrameCount(
      gl,
      store.frameMeasured,
      undefined,
      {
        canAdvance() {
          const state = get();
          return state.internal.active && state.frameloop === 'always' && !gl.xr.isPresenting;
        },
        // The root's own advance runs all its subscribers. Global effects would reopen every other view.
        advance: (timestamp) => get().advance(timestamp, false),
      },
      currentJobs.current
    );
    setProfile(profile);
    // Global effects bracket every root's subscribers and renders in R3F's loop.
    const stopBeginning = addEffect((timestamp) => profile.beginFrame(timestamp));
    const stopEnding = addAfterEffect(() => profile.endFrame());
    const stopDrawing = timeSceneDraws(gl, scene, () => get().camera, countsSurfaces);
    return () => {
      stopDrawing();
      stopBeginning();
      stopEnding();
      profile.stop();
      setProfile(null);
      store.frameMeasured(null);
    };
  }, [gl, scene, get, store, countsSurfaces]);

  useLayoutEffect(() => {
    profile?.setQuality({ ...quality, fog: quality.fog && fog });
  }, [profile, quality, fog]);

  // The count keeps running, so a switch of `show.performance` leaves `status().frame` in place.
  useEffect(() => {
    if (!profile || !isTimed) return undefined;
    profile.startTimings();
    return () => profile.stopTimings();
  }, [profile, isTimed]);

  return null;
}

/** Counts each commit of the caller, the root of a scene tree, as a scene render. */
export function useSceneRenderCount(): void {
  const gl = useThree((state) => state.gl);
  // No dependencies: the effect runs on every commit, which is what it counts.
  useLayoutEffect(() => countSceneRender(gl));
}
