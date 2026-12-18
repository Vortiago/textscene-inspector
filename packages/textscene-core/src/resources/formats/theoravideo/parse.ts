/**
 * An Ogg Theora file as the **ParsedResource** Godot's `VideoStreamTheora` would be (ADR-0031):
 * a stream resource that states its picture size, which a `VideoStreamPlayer` takes as its texture
 * size. Nothing here decodes a frame.
 */

import type { ParsedResource } from '../../../parser/parsedResource';
import { readTheoraPictureSize } from './pictureSize';

export const VIDEO_STREAM_THEORA_TYPE = 'VideoStreamTheora';

/** A file Godot finds no Theora stream in leaves both keys unset. */
export function parseTheoraVideo(bytes: ArrayBuffer): ParsedResource {
  const size = readTheoraPictureSize(new Uint8Array(bytes));
  return {
    resourceType: VIDEO_STREAM_THEORA_TYPE,
    properties: size ? { picture_width: String(size.x), picture_height: String(size.y) } : {},
    extResources: [],
    subResources: [],
  };
}
