import { describe, expect, it, vi } from 'vitest';
import { deletionOf } from './contextRestores.js';

function contextOf() {
  return { canvas: new EventTarget(), deleteBuffer: vi.fn() } as unknown as WebGL2RenderingContext & {
    deleteBuffer: ReturnType<typeof vi.fn>;
  };
}

describe('deletionOf', () => {
  it('deletes the object on its context', () => {
    const gl = contextOf();
    const buffer = {} as WebGLBuffer;

    deletionOf(gl, 'deleteBuffer', buffer)();

    expect(gl.deleteBuffer).toHaveBeenCalledWith(buffer);
  });

  it('deletes nothing once a restore replaced the context that made the object', () => {
    const gl = contextOf();
    const remove = deletionOf(gl, 'deleteBuffer', {} as WebGLBuffer);

    gl.canvas.dispatchEvent(new Event('webglcontextrestored'));
    remove();

    expect(gl.deleteBuffer).not.toHaveBeenCalled();
  });
});
