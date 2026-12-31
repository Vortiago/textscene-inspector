import { useCallback } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Vector2 } from 'three';
import { useRootViewportDescription } from '../viewportRender/useRootViewportDescription.js';
import { createCanvasFrame } from './canvasFrame.js';
import { useMultisampledTarget } from '../offscreen/multisampledTarget.js';
import { viewportTransfer } from '../texelCopy.js';
import { useRootCanvasColorSpace } from '../viewportRender/viewportCanvasColorSpace.js';
import { runCanvasFrame, type CanvasFrameSteps } from './canvasFrameSequence.js';
import { frameOnScreen } from '../canvasShader/sceneScreen.js';
import { isFirstLoadHeld } from '../firstLoad/firstLoadGate.js';

/**
 * A positive priority stops R3F's own render, and runs after every pass at priority 0 or below, so
 * the canvas frame sees the poses of the frame it draws.
 */
const OWNS_THE_RENDER = 1;

/** Written by each frame, and read back at once. */
const drawingBufferSize = new Vector2();

/** Draws the canvas through `steps`, the frame steps of the canvas it draws. */
export function CanvasFrameRender({ steps }: { steps: CanvasFrameSteps }) {
  const root = useRootViewportDescription();
  const space = useRootCanvasColorSpace();
  const createRootCanvasFrame = useCallback(() => createCanvasFrame(space), [space]);
  const frame = useMultisampledTarget(root.msaa2D, createRootCanvasFrame);
  const isTransparent = root.transparentBackground;
  // The drawing buffer takes sRGB numbers: the blit converts an HDR root's linear frame (`blit.glsl:136`).
  const colour = space.isLinear ? 'encode' : 'none';
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const drawItems = useCallback(
    () => frame.render(gl, scene, camera, viewportTransfer(colour, isTransparent)),
    [frame, gl, scene, camera, colour, isTransparent]
  );
  useFrame(() => {
    if (isFirstLoadHeld(gl)) return;
    frameOnScreen(scene, camera, gl.getDrawingBufferSize(drawingBufferSize));
    runCanvasFrame(gl, steps, scene, drawItems);
  }, OWNS_THE_RENDER);
  return null;
}
