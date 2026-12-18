import { useFrame } from '@react-three/fiber';
import { canvasShaderTime } from './canvasShaderTime';
import { useFrameState } from '../frameState/useFrameState';

/**
 * `advance` returns null for a frame that ran no step; a new `start` drops the stepped pose.
 *
 * @canonical the pose a simulation steps on from while shader TIME moves
 */
export function useSteppedPose<Pose>(start: Pose, advance: ((delta: number) => Pose | null) | null): Pose {
  const [stepped, writeStepped] = useFrameState<{ readonly start: Pose; readonly pose: Pose } | null>(null);
  useFrame(({ gl }) => {
    const { step } = canvasShaderTime(gl);
    if (step <= 0 || !advance) return;
    const pose = advance(step);
    if (pose !== null) writeStepped({ start, pose });
  });
  return stepped?.start === start ? stepped.pose : start;
}
