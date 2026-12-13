shader_type canvas_item;
render_mode unshaded;

#include "patterns/bands.gdshaderinc"

uniform float stripes = 2.0;

void fragment() {
	COLOR = vec4(ribbon(UV, stripes), 1.0);
}
