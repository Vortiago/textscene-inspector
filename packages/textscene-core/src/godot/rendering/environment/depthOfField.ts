/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

/** `bokeh_dof.glsl`'s groups are 8 by 8 (`BLOCK_SIZE`). */
export const BOKEH_DOF_BLOCK_SIZE = 8;

/** `RS::DOFBokehShape` (`rendering_server.h:1410-1414`). */
export const DofBokehShape = {
  BOX: 0,
  HEXAGON: 1,
  CIRCLE: 2,
} as const;

/** `RS::DOFBlurQuality` (`rendering_server.h:1401-1406`). */
export const DofBlurQuality = {
  VERY_LOW: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
} as const;

/** The project's depth of field bokeh, shared by every view (`renderer_scene_render_rd.cpp:1711`). */
export interface DofBokeh {
  readonly shape: number;
  readonly quality: number;
  readonly usesJitter: boolean;
}

/** `rendering/camera/depth_of_field/*` when a project sets none (`rendering_server.cpp:3752-3754`). */
export const DOF_PROJECT_DEFAULTS: DofBokeh = {
  shape: DofBokehShape.HEXAGON,
  quality: DofBlurQuality.LOW,
  usesJitter: false,
};

/** A negative transition asks for the physically based blur (`bokeh_dof.cpp:73-82`). */
export interface DofBlur {
  readonly farEnabled: boolean;
  readonly farDistance: number;
  readonly farTransition: number;
  readonly nearEnabled: boolean;
  readonly nearDistance: number;
  readonly nearTransition: number;
  readonly amount: number;
}

/** `CameraAttributesPractical`'s blur defaults (`camera_attributes.h:82-90`). */
export const PRACTICAL_DOF_DEFAULTS: DofBlur = {
  farEnabled: false,
  farDistance: 10,
  farTransition: 5,
  nearEnabled: false,
  nearDistance: 2,
  nearTransition: 1,
  amount: 0.1,
};

/** `CameraAttributesPhysical`'s focal length, focus distance, f-stop and frustum planes. */
export interface PhysicalLens {
  readonly focalLength: number;
  readonly focusDistance: number;
  readonly aperture: number;
  readonly near: number;
  readonly far: number;
}

/** A 36 by 24 mm sensor's confusion limit: its diagonal over 1500 (`camera_attributes.cpp:384-385`). */
const CIRCLE_OF_CONFUSION = Math.hypot(36, 24) / 1500;

/** The blur `CameraAttributesPhysical::_update_frustum` sets for `lens` (`camera_attributes.cpp:382-418`). */
export function physicalDofBlur({ focalLength, focusDistance, aperture, near, far }: PhysicalLens): DofBlur {
  const u = Math.max(focusDistance * 1000, focalLength + 1);
  const hyperfocal = focalLength + (focalLength * focalLength) / (aperture * CIRCLE_OF_CONFUSION);
  const depthNear = (hyperfocal * u) / (hyperfocal + (u - focalLength)) / 1000;
  const depthFar = (hyperfocal * u) / (hyperfocal - (u - focalLength)) / 1000;
  const scale = (focalLength / (u - focalLength)) * (focalLength / aperture);
  return {
    farEnabled: depthFar < far && depthFar > 0,
    farDistance: u / 1000,
    farTransition: -1,
    nearEnabled: depthNear > near,
    nearDistance: u / 1000,
    nearTransition: -1,
    amount: scale / 5,
  };
}

/** Whether the frame draws a depth of field (`camera_attributes_storage.h:93-96`). */
export const usesDof = (blur: DofBlur) => (blur.nearEnabled || blur.farEnabled) && blur.amount > 0;

/** The box and hexagon samples a side at each quality (`bokeh_dof.cpp:182`). */
export const DOF_BOKEH_QUALITY_STEPS = [6, 12, 12, 24];

/** The circle's radius step at each quality (`bokeh_dof.cpp:253`). */
export const DOF_BOKEH_QUALITY_SCALE = [8, 4, 1, 0.5];
