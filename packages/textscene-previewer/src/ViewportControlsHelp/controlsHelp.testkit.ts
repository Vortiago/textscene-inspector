import type { CanvasView } from '@textscene/renderer';

type ControlsHelp = CanvasView['controlsHelp'];

/** A help table of the shape a view answers: each mode has a summary and groups of bindings by device. */
export const CONTROLS_HELP: ControlsHelp = {
  '3D': {
    summary: 'middle-drag = orbit · shift+wheel = pan · wheel = zoom',
    touchSummary: 'drag = orbit · two fingers = pan · pinch = zoom',
    groups: [
      {
        device: 'Mouse',
        bindings: [
          { input: 'Middle-drag', action: 'Orbit' },
          { input: 'Wheel', action: 'Zoom' },
        ],
      },
      { device: 'Trackpad', bindings: [{ input: 'Pinch', action: 'Zoom' }] },
      { device: 'Touch', bindings: [{ input: 'Pinch', action: 'Zoom' }] },
    ],
  },
  '2D': {
    summary: 'middle-drag = pan · wheel = zoom',
    touchSummary: 'one finger = pan · pinch = zoom',
    groups: [
      { device: 'Mouse', bindings: [{ input: 'Wheel', action: 'Zoom' }] },
      { device: 'Touch', bindings: [{ input: 'One-finger drag', action: 'Pan' }] },
    ],
  },
};
