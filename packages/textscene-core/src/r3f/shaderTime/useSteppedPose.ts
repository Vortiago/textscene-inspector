import { useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { canvasShaderTime } from './canvasShaderTime';
import { useFrameState } from '../frameState/useFrameState';
import { withFrameStep } from '../frameProfile/frameProfile';

/** Written by the hook's frame callback before each timed advance. */
interface Stepping<Pose> {
  advance: ((delta: number) => Pose | null) | null;
  delta: number;
  pose: Pose | null;
}

/**
 * `advance` returns null for a frame that ran no step; a new `start` drops the stepped pose.
 *
 * @canonical the pose a simulation steps on from while shader TIME moves
 */
export function useSteppedPose<Pose>(start: Pose, advance: ((delta: number) => Pose | null) | null): Pose {
  const [stepped, writeStepped] = useFrameState<{ readonly start: Pose; readonly pose: Pose } | null>(null);
  const [stepping] = useState<Stepping<Pose>>(() => ({ advance: null, delta: 0, pose: null }));
  useFrame(({ gl }) => {
    const { step } = canvasShaderTime(gl);
    if (step <= 0 || !advance) return;
    stepping.advance = advance;
    stepping.delta = step;
    withFrameStep(gl, 'Particles', advanceStepping, stepping);
    if (stepping.pose !== null) writeStepped({ start, pose: stepping.pose });
  });
  return stepped?.start === start ? stepped.pose : start;
}

/** @perFrame */
function advanceStepping<Pose>(stepping: Stepping<Pose>): void {
  stepping.pose = stepping.advance!(stepping.delta);
}
