/**
 * A uniform buffer of `bytes`, allocated once so an upload never reallocates the store a draw may read.
 * @canonical Allocate a uniform buffer's store once
 */
export function allocated(gl: WebGL2RenderingContext, bytes: number): WebGLBuffer {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
  gl.bufferData(gl.UNIFORM_BUFFER, bytes, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  return buffer;
}

/** WebGL 2's least `MAX_UNIFORM_BLOCK_SIZE`: a block this size fits on every device. */
export const LEAST_UNIFORM_BLOCK_BYTES = 16_384;
