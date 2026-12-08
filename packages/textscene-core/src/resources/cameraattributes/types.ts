import type { DofBlur } from '../../godot/rendering/environment/depthOfField';

export interface CameraFrustum {
  fov: number;
  near: number;
  far: number;
}

export interface CameraAttributes {
  frustum: CameraFrustum | null;
  /**
   * `exposure_multiplier`, the scale of the whole frame. The previewer supports no physical light
   * units, so it is the whole exposure factor for both classes (`camera_attributes.cpp:56-64`).
   */
  exposureMultiplier: number;
  /** Null while `auto_exposure_enabled` is false. */
  autoExposure: AutoExposure | null;
  /** The blur each class hands the renderer, which `usesDof` reads. */
  dofBlur: DofBlur;
}

/**
 * What an enabled auto exposure hands the renderer (`camera_attributes.cpp:247-255`, `:444-452`).
 * The frame's luminance moves towards its average at `speed`, held between the bounds, and the
 * tonemap divides the exposure by it over `scale`.
 */
export interface AutoExposure {
  /** `auto_exposure_scale`: the luminance that draws as the frame's own colours. */
  scale: number;
  minLuminance: number;
  maxLuminance: number;
  /** `auto_exposure_speed`: the share of the way to the frame's luminance a second moves. */
  speed: number;
}
