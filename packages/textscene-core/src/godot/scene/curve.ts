/** Godot 4.6.3's 1D Curve facts a scene's properties carry. */

/**
 * `Curve::TangentMode` (`scene/resources/curve.h:44-48`), each member without `TANGENT_`.
 * `TANGENT_MODE_COUNT` is a size marker and is left out.
 */
export const CurveTangentMode = {
  FREE: 0,
  LINEAR: 1,
} as const;

/** Curve3D default distance between baked samples (curve.h:298). */
export const CURVE_3D_BAKE_INTERVAL = 0.2;

/** Maximum subdivision depth in Curve3D::_bake (curve.cpp:1708). */
export const CURVE_3D_MAX_BAKE_DEPTH = 10;

/** `Curve::_bake_resolution` (`curve.h:163`). */
export const CURVE_DEFAULT_BAKE_RESOLUTION = 100;
