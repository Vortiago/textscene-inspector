#if 0
#include "unused.gdshaderinc"
#endif
#include "palette.gdshaderinc"

vec3 ribbon(vec2 uv, float stripes) {
	float wave = fract(stripes * uv.x + uv.y);
	return wave < 0.5 ? INK : PAPER;
}
