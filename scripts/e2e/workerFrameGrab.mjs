/* global self, WebGL2RenderingContext, OffscreenCanvas, FileReaderSync, ImageData */

/** Grabs each render worker frame that draws a new 2D view, in that frame. It runs serialised. */
export function installWorkerFrameGrab() {
  const grab = { isOn: false, frames: [], drawn: null, context: null };
  self.__workerFrameGrab = grab;
  const { clear } = WebGL2RenderingContext.prototype;
  WebGL2RenderingContext.prototype.clear = function clearAndKeep(...args) {
    grab.context = this;
    return clear.apply(this, args);
  };
  const post = self.postMessage.bind(self);
  self.postMessage = (message, ...rest) => {
    if (message?.kind === 'event' && message.name === 'drawnView2D') {
      grab.drawn = message.payload;
    }
    return post(message, ...rest);
  };
  const request = self.requestAnimationFrame.bind(self);
  self.requestAnimationFrame = (callback) =>
    request((time) => {
      callback(time);
      if (!grab.isOn || !grab.drawn || !grab.context) return;
      const gl = grab.context;
      const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
      const pixels = new Uint8ClampedArray(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      grab.frames.push({ panX: grab.drawn.pan.x, width, height, pixels });
      grab.drawn = null;
    });
}

/** Starts or stops the grab in the render worker. */
export function setWorkerFrameGrab(isOn) {
  self.__workerFrameGrab.isOn = isOn;
  self.__workerFrameGrab.drawn = null;
}

/** Each grabbed frame as its pan and a PNG data URL, upside down as GL reads it. */
export async function grabbedWorkerFrames() {
  const reader = new FileReaderSync();
  const frames = [];
  for (const { panX, width, height, pixels } of self.__workerFrameGrab.frames) {
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0);
    frames.push({ panX, url: reader.readAsDataURL(await canvas.convertToBlob()) });
  }
  return frames;
}
