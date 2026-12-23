import { PNG } from 'pngjs';

/** The size a fake view opens at, and another size to resize it to. */
export const START = { width: 4, height: 3 };
export const OTHER = { width: 2, height: 5 };

/** One pixel shows a second buffer: a healthy view clears it each frame, a stale one keeps old poses. */
export function fakeView({
  canvas = START,
  keepsPoses = false,
  keepsBufferSize = false,
  isBlank = false,
} = {}) {
  let pose = 0;
  let size = canvas;
  let bufferWidth = canvas.width;
  let heldPose = 0;
  const draw = () => {
    heldPose = keepsPoses ? Math.max(heldPose, pose) : pose;
    if (!keepsBufferSize) bufferWidth = size.width;
  };
  draw();
  return {
    async capture() {
      const png = new PNG({ ...size });
      png.data.fill(255);
      if (!isBlank) png.data.set([pose * 40, heldPose * 40, bufferWidth * 40], 0);
      return PNG.sync.write(png);
    },
    navigation: 'orbit',
    async navigate() {
      for (pose = 1; pose <= 3; pose++) draw();
    },
    async resetView() {
      pose = 0;
      draw();
    },
    async resize(next) {
      size = next;
      draw();
    },
  };
}

/** The frame a fresh view of `canvas` draws. */
export function freshAt(canvas) {
  return fakeView({ canvas }).capture();
}

/** The frame a fresh view draws after a reset. */
export async function freshAfterReset() {
  const view = fakeView();
  await view.resetView();
  return view.capture();
}
