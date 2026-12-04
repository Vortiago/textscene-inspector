import { atlasTextureSize } from '../atlastexture/decode';
import { savedImageSize } from '../image/decode';
import { NO_AREA, type Texture2DSize } from '../../texture2DSize';
import { TEXTURE_FILES } from '../../fileKinds';
import { imageSize } from '../../formats/image/imageSize';
import type { Follow } from '../../reading';
import type { Texture2D } from './types';

export function texture2DSizeAtLoad(texture: Texture2D, follow: Follow): Texture2DSize | null {
  switch (texture.form) {
    case 'canvas':
      return texture.diffuse.value && texture2DSizeAtLoad(texture.diffuse.value, follow);
    case 'atlas': {
      const ownSize = atlasTextureSize(texture.atlas, null);
      if (ownSize) return { x: ownSize.width, y: ownSize.height };
      const sheet = texture.sheet.value && texture2DSizeAtLoad(texture.sheet.value, follow);
      const reported = atlasTextureSize(texture.atlas, sheet && { width: sheet.x, height: sheet.y });
      return reported && { x: reported.width, y: reported.height };
    }
    // The viewport is still unset when setters run (viewport.cpp:156-160).
    case 'viewport':
      return NO_AREA;
    // The declared size: neither getter consults the texture's source
    // (`scene/resources/gradient_texture.cpp`, `modules/noise/noise_texture_2d.cpp:378-384`).
    case 'gradient':
    case 'noise':
      return { x: texture.texture.width, y: texture.texture.height };
    // An ImageTexture's size is its image's (`scene/resources/image_texture.cpp:74-75`, `:122-128`).
    case 'image': {
      const size = savedImageSize(texture.image);
      return size && { x: size.width, y: size.height };
    }
    case 'file': {
      const size = imageSize(follow.loaded(TEXTURE_FILES, texture.path).value?.image);
      return size ? { x: size.width, y: size.height } : null;
    }
  }
}
