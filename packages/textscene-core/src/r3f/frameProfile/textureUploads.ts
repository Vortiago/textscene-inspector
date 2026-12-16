import type { JobUploads } from './jobUploads.js';

/** The WebGL2 calls that send texels to a texture. */
const UPLOAD_CALLS = [
  'texImage2D',
  'texSubImage2D',
  'texImage3D',
  'texSubImage3D',
  'compressedTexImage2D',
  'compressedTexSubImage2D',
  'compressedTexImage3D',
  'compressedTexSubImage3D',
] as const;

type UploadCall = (typeof UPLOAD_CALLS)[number];

/**
 * Calls `onUpload` at each texture upload on `gl`, until the returned stop puts the own calls back.
 * @notPerFrame the upload calls are wrapped once when timings start
 */
export function countTextureUploads(
  gl: WebGL2RenderingContext,
  onUpload: (texels: number) => void,
  jobUploads?: () => JobUploads | undefined
): () => void {
  const own = new Map<UploadCall, (...args: unknown[]) => unknown>();
  for (const call of UPLOAD_CALLS) {
    const upload = gl[call] as ((...args: unknown[]) => unknown) | undefined;
    if (!upload) continue;
    own.set(call, upload);
    Object.assign(gl, {
      [call]: (...args: unknown[]) => {
        const texels = uploadedTexels(call, args);
        onUpload(texels);
        const jobs = jobUploads?.();
        if (!jobs) return upload.apply(gl, args);
        const start = performance.now();
        const result = upload.apply(gl, args);
        const end = performance.now();
        const offset = call === 'texImage3D' ? 9 : call === 'texSubImage3D' ? 10 : 8;
        jobs.submit(args[offset], texels, start, end);
        return result;
      },
    });
  }
  return () => {
    for (const [call, upload] of own) Object.assign(gl, { [call]: upload });
  };
}

// The short 2D overloads use the source dimensions, independent of the element's CSS size.
function sourceTexels(source: TexImageSource | null): number {
  if (!source) return 0;
  if ('videoWidth' in source) return source.videoWidth * source.videoHeight;
  if ('naturalWidth' in source) return source.naturalWidth * source.naturalHeight;
  if ('displayWidth' in source) return source.displayWidth * source.displayHeight;
  return source.width * source.height;
}

function uploadedTexels(call: UploadCall, args: unknown[]): number {
  switch (call) {
    case 'texImage2D':
      if (args.length === 6) return sourceTexels(args[5] as TexImageSource);
      return args[8] === null ? 0 : Number(args[3]) * Number(args[4]);
    case 'texSubImage2D':
      if (args.length === 7) return sourceTexels(args[6] as TexImageSource);
      return args[8] === null ? 0 : Number(args[4]) * Number(args[5]);
    case 'compressedTexImage2D':
      return Number(args[3]) * Number(args[4]);
    case 'compressedTexSubImage2D':
      return Number(args[4]) * Number(args[5]);
    case 'texImage3D':
      return args[9] === null ? 0 : Number(args[3]) * Number(args[4]) * Number(args[5]);
    case 'texSubImage3D':
      return args[10] === null ? 0 : Number(args[5]) * Number(args[6]) * Number(args[7]);
    case 'compressedTexImage3D':
      return Number(args[3]) * Number(args[4]) * Number(args[5]);
    case 'compressedTexSubImage3D':
      return Number(args[5]) * Number(args[6]) * Number(args[7]);
  }
}
