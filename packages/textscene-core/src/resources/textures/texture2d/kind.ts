/**
 * The `TEXTURE_2D` kind: what a Texture2D resource draws, from any origin. A CanvasTexture follows
 * its `diffuse_texture` and an AtlasTexture its `atlas`, each with this same kind, so a resource
 * file is legal at every position of the chain. No THREE: the hook builds the GPU texture.
 */

import { resolveViewportTexturePath } from '../../../r3f/viewportTexturePath';
import { isTexturePath } from '../../formats/image/textureProcessing';
import {
  IMPORTED_FILE,
  optionalReference,
  type Follow,
  type HeldResource,
  type ResourceKind,
} from '../../reading';
import { decodeAnimatedTexture } from '../animatedtexture/decode';
import { ANIMATED_TEXTURE_TYPE } from '../animatedtexture/types';
import { decodeAtlasTexture } from '../atlastexture/decode';
import { decodeCanvasTexture } from '../canvastexture/decode';
import { CANVAS_TEXTURE_TYPE } from '../canvastexture/types';
import { CURVE } from '../../curves/curve/decode';
import { curveTextureWidth, decodeCurveTexture } from '../curvetexture/decode';
import { decodeGradientTexture1D } from '../gradienttexture1d/decode';
import { decodeGradientTexture2D, GRADIENT } from '../gradienttexture2d/decode';
import { IMAGE } from '../image/kind';
import { readNoiseTexture } from '../noiseSources';
import { decodeNoiseTexture2D } from '../noisetexture2d/decode';
import { isSetUp } from '../viewporttexture/localToScene';
import { VIEWPORT_TEXTURE_TYPE } from '../viewporttexture/types';
import { authoredTexture2DSize } from './additionalSizeAtLoad';
import type { Texture2D } from './types';
import { ATLAS_TEXTURE_TYPE } from '../../../godot/scene/atlasTexture.js';

type LayerDecode = (held: HeldResource, follow: Follow) => Texture2D | null;

export const TEXTURE_2D: ResourceKind<Texture2D> = {
  name: 'Texture2D',
  accepts: (type) => Object.hasOwn(LAYERS, type),
  decode: (held, follow) => LAYERS[held.type]!(held, follow),
};

const LAYERS: Readonly<Record<string, LayerDecode>> = {
  [ANIMATED_TEXTURE_TYPE]: ({ properties, isLocalToScene, isHeldLocally }, follow) => {
    const playback = decodeAnimatedTexture(properties);
    const length = Math.max(playback.frameCount, playback.startFrame + 1);
    const references = Array.from({ length }, (_, i) => follow.reference(playback.textures[i]));
    const frames = references.map(({ ref }) => follow.read(TEXTURE_2D, ref));
    return {
      form: 'animated',
      identity: properties,
      isLocal: isLocalToScene && isHeldLocally,
      playback,
      references,
      frames,
    };
  },
  [CANVAS_TEXTURE_TYPE]: ({ properties, isLocalToScene }, follow) => ({
    form: 'canvas',
    input: {
      ref: properties.diffuse_texture,
      address: follow.address(properties.diffuse_texture),
      local: isLocalToScene,
    },
    canvasTexture: {
      texture: decodeCanvasTexture(properties),
      // A map is null with no property, as `CanvasTexture` shades no normal map it was not given.
      normalTexture: optionalReference(follow, properties.normal_texture),
      specularTexture: optionalReference(follow, properties.specular_texture),
    },
    diffuse: follow.read(TEXTURE_2D, properties.diffuse_texture),
  }),
  [ATLAS_TEXTURE_TYPE]: ({ properties, isLocalToScene }, follow) => ({
    form: 'atlas',
    input: { ref: properties.atlas, address: follow.address(properties.atlas), local: isLocalToScene },
    atlas: decodeAtlasTexture(properties),
    sheet: follow.read(TEXTURE_2D, properties.atlas),
  }),
  // A Gradient that names a missing resource draws nothing. Only no `gradient` at all gives the placeholder.
  GradientTexture2D: ({ properties }, follow) => {
    const gradient = follow.read(GRADIENT, properties.gradient);
    if (gradient.status === 'unavailable') return null;
    return { form: 'gradient', texture: decodeGradientTexture2D(properties), gradient: gradient.value };
  },
  GradientTexture1D: ({ properties }, follow) => {
    const gradient = follow.read(GRADIENT, properties.gradient);
    if (gradient.status === 'unavailable') return null;
    return { form: 'gradient1D', texture: decodeGradientTexture1D(properties), gradient: gradient.value };
  },
  // A curve that names a missing resource reads as none: the texture holds zero there.
  CurveTexture: ({ properties }, follow) => ({
    form: 'curve',
    texture: decodeCurveTexture(properties),
    curve: follow.read(CURVE, properties.curve).value,
  }),
  CurveXYZTexture: ({ properties }, follow) => {
    const curveAt = (reference: string | undefined) => follow.read(CURVE, reference).value;
    return {
      form: 'curveXYZ',
      width: curveTextureWidth(properties, 'CurveXYZTexture'),
      curves: [curveAt(properties.curve_x), curveAt(properties.curve_y), curveAt(properties.curve_z)],
    };
  },
  NoiseTexture2D: ({ properties }, follow) => readNoiseTexture(decodeNoiseTexture2D(properties), follow),
  PlaceholderTexture2D: ({ properties }) => {
    const size = authoredTexture2DSize('PlaceholderTexture2D', properties);
    return size && { form: 'placeholder', texture: { width: size.x, height: size.y } };
  },
  ImageTexture: ({ properties }, follow) => {
    const image = follow.read(IMAGE, properties.image).value;
    return image && { form: 'image', image };
  },
  [VIEWPORT_TEXTURE_TYPE]: (held) => ({
    form: 'viewport',
    viewportPath: resolveViewportTexturePath(held.properties.viewport_path),
    isSetUp: isSetUp(held),
  }),
  // Another imported file, a scene or a mesh, draws nothing here.
  [IMPORTED_FILE]: ({ address }) =>
    address && isTexturePath(address) ? { form: 'file', path: address } : null,
};
