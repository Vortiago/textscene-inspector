import type * as THREE from 'three';
import type { ComputeDispatch, ComputeImage } from '../dispatchTypes.js';

const imagesOf = (dispatch: ComputeDispatch): ComputeImage[] =>
  dispatch.bindings.flatMap((binding) => [
    ...(binding.image ? [binding.image] : []),
    ...(binding.images ?? []),
  ]);

const readsLinear = (dispatch: ComputeDispatch): boolean =>
  dispatch.bindings.some((binding) => binding.sampler?.filter === 'linear') ||
  imagesOf(dispatch).some((image) => image.sampler?.filter === 'linear');

function sizeReason(renderer: THREE.WebGLRenderer, dispatch: ComputeDispatch): string | undefined {
  const limit = renderer.capabilities.maxTextureSize;
  const image = imagesOf(dispatch).find(({ width, height }) => width > limit || height > limit);
  if (!image) return undefined;
  return `a bound image of ${image.width} x ${image.height} texels passes this GPU texture size of ${limit}`;
}

/** Why `renderer`'s GPU cannot run `dispatch`, whose images it stages as float textures and targets. */
export function deviceReason(renderer: THREE.WebGLRenderer, dispatch: ComputeDispatch): string | undefined {
  if (!renderer.extensions.has('EXT_color_buffer_float'))
    return 'this GPU draws no float colour (EXT_color_buffer_float)';
  const tooLarge = sizeReason(renderer, dispatch);
  if (tooLarge) return tooLarge;
  if (readsLinear(dispatch) && !renderer.extensions.has('OES_texture_float_linear'))
    return 'this GPU filters no float texture (OES_texture_float_linear)';
  return undefined;
}
