import type { Vector2 } from '../../../godot/math/vector';
import { literalText } from '../../../godot/string/string';
import type { ResourceKind } from '../../reading';
import { VIDEO_STREAM_THEORA_TYPE } from './parse';

/** A stream's picture size, or that of the clip its `file` names. No Theora stream declines. */
export const VIDEO_STREAM_PICTURE_SIZE: ResourceKind<Vector2> = {
  name: 'VideoStream picture size',
  accepts: (type) => type === VIDEO_STREAM_THEORA_TYPE,
  decode: ({ properties: { picture_width: width, picture_height: height, file } }, follow) => {
    if (width !== undefined && height !== undefined) return { x: Number(width), y: Number(height) };
    // video_stream.cpp:168-181
    return file === undefined ? null : follow.read(VIDEO_STREAM_PICTURE_SIZE, literalText(file)).value;
  },
};
