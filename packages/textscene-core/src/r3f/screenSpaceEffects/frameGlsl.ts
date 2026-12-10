/**
 * The GLSL every screen-space pass shares to read the frame three drew: three's rows run bottom-up
 * and its depth runs from 0 at the near plane, where Godot's rows run top-down and its depth is
 * reversed.
 */

/**
 * Godot's depth from a three depth texel: reversed, 1 at the near plane and 0 at the far plane and
 * the background. Godot's projection maps the same view depth to `1 - depth` (`Projection::set_depth_correction`).
 */
export const GODOT_DEPTH = /* glsl */ `
float godotDepth( float threeDepth ) {
	return 1.0 - threeDepth;
}
`;
