/**
 * The raw font container byte layer: extension recognition, mime type, and the wrap of
 * fetched bytes into a `FontFileResource`. The browser's `FontFace` is the parser, and
 * the slice's extension claim in `index.ts` shares this extension list.
 */

import type { FontFileResource } from '../../fonts/font/types';
import { fileExtension } from '../../fileExtension';
import { DYNAMIC_FONT_IMPORTER_EXTENSIONS } from '../../../godot/import/fontImport.js';

const FONT_MIME_TYPES: Record<string, string> = {
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/** A raw binary font file, the shape a `FontFile` `ExtResource` usually takes. */
export function isFontContainerPath(path: string): boolean {
  const extension = fileExtension(path);
  return extension !== null && (DYNAMIC_FONT_IMPORTER_EXTENSIONS as readonly string[]).includes(extension);
}

function fontContainerMimeType(path: string): string | undefined {
  const extension = fileExtension(path);
  return extension === null ? undefined : FONT_MIME_TYPES[extension];
}

/**
 * A raw font file's bytes need no parsing: they are the resource. `importParams` are the `[params]`
 * of its import sidecar, which Godot's importer sets as the `FontFile`'s properties.
 */
export function fontResourceFromBytes(
  path: string,
  bytes: ArrayBuffer,
  importParams: Record<string, string>
): FontFileResource {
  return {
    kind: 'file',
    bytes,
    mimeType: fontContainerMimeType(path),
    fallbacks: [],
    properties: importParams,
  };
}
