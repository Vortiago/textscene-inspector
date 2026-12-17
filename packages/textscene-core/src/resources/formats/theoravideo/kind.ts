import type { Vector2 } from '../../../godot/math/vector';
import type { ResourceKind } from '../../reading';
import { VIDEO_STREAM_THEORA_TYPE } from './parse';

/** The picture size `parseTheoraVideo` read. A file with no Theora stream declines. */
export const VIDEO_STREAM_PICTURE_SIZE: ResourceKind<Vector2> = {
  name: 'VideoStream picture size',
  accepts: (type) => type === VIDEO_STREAM_THEORA_TYPE,
  decode: ({ properties: { picture_width: width, picture_height: height } }) =>
    width === undefined || height === undefined ? null : { x: Number(width), y: Number(height) },
};
