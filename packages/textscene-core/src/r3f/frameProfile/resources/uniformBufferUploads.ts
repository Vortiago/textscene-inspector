import { ProfileHooks } from './profileHooks.js';

type Upload = 'bufferData' | 'bufferSubData';

function uploadedBytes(method: Upload, args: readonly unknown[]): number {
  const data = args[method === 'bufferData' ? 1 : 2] as BufferSource | number | null;
  if (!data || typeof data !== 'object') return 0;
  const stride = 'BYTES_PER_ELEMENT' in data ? Number(data.BYTES_PER_ELEMENT) : 1;
  const offset = Number(args[3] ?? 0) * stride;
  const bytes = Number(args[4] ?? 0) * stride;
  // WebGL 2 takes a zero source length to mean the rest of the view.
  const available = data.byteLength - offset;
  return offset >= 0 && bytes <= available ? bytes || available : 0;
}

export function countUniformBufferUploads(
  gl: WebGL2RenderingContext,
  onUpload: (bytes: number) => void
): () => void {
  const hooks = new ProfileHooks();
  for (const method of ['bufferData', 'bufferSubData'] as const) {
    const upload = gl[method];
    hooks.wrap(gl, method, function (this: WebGL2RenderingContext, ...args: unknown[]) {
      const result = Reflect.apply(upload, this, args);
      if (args[0] === gl.UNIFORM_BUFFER) {
        const bytes = uploadedBytes(method, args);
        if (bytes > 0) onUpload(bytes);
      }
      return result;
    });
  }
  return () => hooks.stop();
}
