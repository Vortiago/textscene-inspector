import type { ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import { DEFAULT_TIME_ROLLOVER_SECONDS } from '../../godot/rendering/rendering';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime';
import { CanvasFrameStepsProvider, createCanvasFrameSteps } from '../world2D/canvasFrameSequence';

export function tilePlayback() {
  const steps = createCanvasFrameSteps();
  let clock: ReturnType<typeof canvasShaderTime>;
  function Playback({ children }: { children: ReactNode }) {
    clock = canvasShaderTime(useThree((state) => state.gl));
    return <CanvasFrameStepsProvider steps={steps}>{children}</CanvasFrameStepsProvider>;
  }
  function writeAt(seconds: number) {
    clock.set(clock.frame + 1, seconds, DEFAULT_TIME_ROLLOVER_SECONDS);
    for (const write of steps.recordWriters) write();
  }
  return { Playback, steps, writeAt };
}
