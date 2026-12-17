import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useViewFocus } from '../editorView/viewFocus.js';
import { useDeviceDpr } from '../viewShow/ViewShowContext.js';
import { answerStageRequest, forwardStageInput } from './forwardStageInput.js';
import { markBusyWhileDrawing } from './markBusyWhileDrawing.js';
import type { ViewportMode } from '../viewportMode.js';
import type { RenderThread } from './renderThread.js';
import type { StageSize, WorkerViewOptions } from './renderThreadMessages.js';

/** A canvas transfers once, so each stage and each worker gets an element of its own. */
export function TransferredCanvas({
  thread,
  mode,
  options,
}: {
  thread: RenderThread;
  mode: ViewportMode;
  options: WorkerViewOptions;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const isMounted = useRef(false);
  const latestOptions = useRef(options);
  useLayoutEffect(() => {
    const canvas = canvasRef.current!;
    // A StrictMode remount runs this again on the element it already transferred.
    if (!isMounted.current) thread.mountStage(canvas, mode, latestOptions.current, sizeOf(canvas));
    isMounted.current = true;
    const observer = new ResizeObserver(() => thread.resize(sizeOf(canvas)));
    observer.observe(canvas);
    const unmark = markBusyWhileDrawing(canvas, thread);
    return () => {
      observer.disconnect();
      unmark();
    };
  }, [thread, mode]);
  const devicePixelRatio = useDeviceDpr();
  const sentDevicePixelRatio = useRef(devicePixelRatio);
  // A zoom or a move to another display may leave the size as it was, so the observer says nothing.
  useEffect(() => {
    if (sentDevicePixelRatio.current === devicePixelRatio) return;
    sentDevicePixelRatio.current = devicePixelRatio;
    thread.resize(sizeOf(canvasRef.current!));
  }, [thread, devicePixelRatio]);
  useEffect(() => {
    if (latestOptions.current === options) return;
    latestOptions.current = options;
    thread.update(options);
  }, [thread, options]);
  useStageInput(thread, mode === '3D' ? canvas : null);
  return (
    // R3F's own frame around its canvas, whose clip hides the canvas's focus ring.
    <div style={CANVAS_FRAME_STYLE}>
      <canvas
        ref={(element) => {
          canvasRef.current = element;
          setCanvas(element);
        }}
        data-render-thread=""
        style={{ display: 'block', width: '100%', height: '100%' }}
      />
    </div>
  );
}

const CANVAS_FRAME_STYLE = {
  position: 'relative',
  width: '100%',
  height: '100%',
  overflow: 'hidden',
} as const;

/** The page takes the input's browser defaults, and the worker's stand-in gets the rest. */
function useStageInput(thread: RenderThread, canvas: HTMLCanvasElement | null): void {
  useViewFocus(canvas);
  useEffect(() => {
    if (!canvas) return undefined;
    const stopAnswering = thread.onStageRequest((request) => answerStageRequest(canvas, request));
    const stopForwarding = forwardStageInput(canvas, thread.input, {
      isFreelookAvailable: () => thread.status.status().freelook?.isAvailable ?? false,
    });
    return () => {
      stopAnswering();
      stopForwarding();
    };
  }, [thread, canvas]);
}

function sizeOf(canvas: HTMLCanvasElement): StageSize {
  const { width, height } = canvas.getBoundingClientRect();
  return { width, height, devicePixelRatio: globalThis.devicePixelRatio || 1 };
}
