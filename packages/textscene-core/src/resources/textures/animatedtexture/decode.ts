import { storedReal } from '../../../godot/math/real.js';
import {
  ANIMATED_TEXTURE_COUNT_KEY,
  ANIMATED_TEXTURE_FRAME_KEY,
  ANIMATED_TEXTURE_MAX_FRAMES,
  ANIMATED_TEXTURE_SPEED_LIMIT,
} from '../../../godot/scene/animatedTexture.js';
import { heldResource } from '../../../godot/scene/resourceLiteral.js';
import { boolSlotValue } from '../../../godot/variant/variantBool.js';
import { fileFloatArgument, fileInt32Argument } from '../../../godot/variant/variantParser.js';
import { propertyWrites } from '../../../parser/overridePropertyWrites.js';
import type { AnimatedTextureData } from './types.js';

export function decodeAnimatedTexture(properties: Readonly<Record<string, string>>): AnimatedTextureData {
  let frameCount = 1;
  let startFrame = 0;
  let pause = false;
  let oneShot = false;
  let speedScale = 1;
  const durations: number[] = [];
  const textures: (string | undefined)[] = [];
  for (const [key, raw] of propertyWrites(properties)) {
    switch (key) {
      case ANIMATED_TEXTURE_COUNT_KEY: {
        const count = fileInt32Argument(raw);
        if (count !== undefined && count >= 1 && count <= ANIMATED_TEXTURE_MAX_FRAMES) frameCount = count;
        break;
      }
      case 'current_frame': {
        const frame = fileInt32Argument(raw);
        if (frame !== undefined && frame >= 0 && frame < frameCount) startFrame = frame;
        break;
      }
      case 'pause':
        pause = boolSlotValue(raw) ?? pause;
        break;
      case 'one_shot':
        oneShot = boolSlotValue(raw) ?? oneShot;
        break;
      case 'speed_scale': {
        const speed = fileFloatArgument(raw);
        if (speed === undefined) break;
        const stored = storedReal(speed);
        if (!(stored < -ANIMATED_TEXTURE_SPEED_LIMIT || stored >= ANIMATED_TEXTURE_SPEED_LIMIT))
          speedScale = stored;
        break;
      }
      default: {
        const field = ANIMATED_TEXTURE_FRAME_KEY.exec(key);
        if (!field) break;
        const index = Number(field[1]);
        if (index < 0 || index >= ANIMATED_TEXTURE_MAX_FRAMES || String(index) !== field[1]) break;
        if (field[2] === 'texture') textures[index] = heldResource(raw);
        else {
          const duration = fileFloatArgument(raw);
          if (duration !== undefined) durations[index] = storedReal(duration);
        }
      }
    }
  }
  return { frameCount, startFrame, pause, oneShot, speedScale, durations, textures };
}
