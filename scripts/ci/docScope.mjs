/** What no package ships and only the static job checks. A path left out runs every job. */
const DOCUMENT_PATHS = [
  // The packages ship the notices.
  /^(?!THIRD-PARTY-NOTICES\.md$)[A-Z_-]+\.md$/,
  // `.mode` is a sheet's comparison mode. Any other type could be code.
  /^docs\/.+\.(?:md|mode|png|jpg|gif|mp4|webm)$/,
  // `apps/` is left out: a published app ships its README, and the shader job generates its guide.
  /^(?:\.claude|\.github|githooks|packages|scripts)\/.+\.md$/,
];

export const isDocument = (path) => DOCUMENT_PATHS.some((pattern) => pattern.test(path));
