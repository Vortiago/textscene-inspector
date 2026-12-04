/** A project's globals of every type the buffer stores, in the order `[shader_globals]` declares them. */
export const PROJECT_GLOBALS = [
  { name: 'gtint', type: 'color', value: 'Color(0.2, 0.6, 0.9, 1)' },
  { name: 'gamount', type: 'float', value: '0.25' },
  { name: 'gvec', type: 'vec3', value: 'Vector3(0.2, 0.4, 0.6)' },
  { name: 'gflag', type: 'bool', value: 'true' },
  { name: 'gbits', type: 'bvec3', value: '5' },
  { name: 'gcount', type: 'int', value: '-2' },
  { name: 'gcells', type: 'ivec2', value: 'Vector2i(3, -1)' },
  { name: 'gmask', type: 'uint', value: '5' },
  { name: 'gsteps', type: 'uvec3', value: 'Vector3i(1, 2, 3)' },
  { name: 'gpair', type: 'vec2', value: 'Vector2(0.75, 0.125)' },
  { name: 'gquad', type: 'vec4', value: 'Vector4(0.1, 0.3, 0.5, 0.7)' },
  { name: 'gbox', type: 'rect2', value: 'Rect2(0.1, 0.2, 0.3, 0.4)' },
  { name: 'gcell', type: 'rect2i', value: 'Rect2i(1, 2, 3, 4)' },
  { name: 'gturn', type: 'mat2', value: 'PackedFloat32Array(0, 1, -1, 0)' },
  { name: 'gbasis', type: 'mat3', value: 'Basis(0, 1, 0, 0, 0, 1, 1, 0, 0)' },
  {
    name: 'gprojection',
    type: 'mat4',
    value: 'Projection(0.5, 0, 0, 0, 0, 0.25, 0, 0, 0, 0, 1, 0, 0.1, 0.2, 0.3, 1)',
  },
  { name: 'gplane', type: 'transform_2d', value: 'Transform2D(0, 1, -1, 0, 0.25, 0.5)' },
  { name: 'gspace', type: 'transform', value: 'Transform3D(0, 0, 1, 1, 0, 0, 0, 1, 0, 0.1, 0.2, 0.3)' },
  {
    name: 'gtex',
    type: 'sampler2D',
    texture: {
      width: 2,
      height: 2,
      texels: [
        [230, 40, 40, 255],
        [40, 230, 40, 255],
        [40, 40, 230, 255],
        [230, 230, 40, 255],
      ],
    },
  },
];

/** Overrides of a colour, a float, a matrix and the texture, as a `ShaderGlobalsOverride` sets them. */
export const PROJECT_OVERRIDES = [
  { name: 'gtint', value: 'Color(0.9, 0.1, 0.5, 1)' },
  { name: 'gamount', value: '0.75' },
  { name: 'gbasis', value: 'Basis(1, 0, 0, 0, 1, 0, 0, 0, 1)' },
  {
    name: 'gtex',
    texture: { width: 1, height: 1, texels: [[255, 255, 255, 255]] },
  },
];

/** The declarations of `PROJECT_GLOBALS` in a shader, a colour read with and without `source_color`. */
export const GLOBAL_DECLARATIONS = `global uniform vec4 gtint;
global uniform float gamount;
global uniform vec3 gvec;
global uniform bool gflag;
global uniform bvec3 gbits;
global uniform int gcount;
global uniform ivec2 gcells;
global uniform uint gmask;
global uniform uvec3 gsteps;
global uniform vec2 gpair;
global uniform vec4 gquad;
global uniform vec4 gbox;
global uniform ivec4 gcell;
global uniform mat2 gturn;
global uniform mat3 gbasis;
global uniform mat4 gprojection;
global uniform mat3 gplane;
global uniform mat4 gspace;
global uniform sampler2D gtex : filter_nearest;
global uniform float gmissing;`;

/** A function that shows one global in each of 16 cells, 4 by 4, of `uv`. */
export const GLOBAL_CELLS = `vec3 global_cell(vec2 uv) {
	int cell = int(uv.x * 4.0) + 4 * int(uv.y * 4.0);
	vec2 inner = fract(uv * 4.0);
	if (cell == 0) return gtint.rgb;
	if (cell == 1) return vec3(gamount);
	if (cell == 2) return gvec;
	if (cell == 3) return vec3(gflag ? 1.0 : 0.0, gbits.x ? 0.5 : 0.0, gbits.y ? 0.5 : 0.0) + (gbits.z ? 0.25 : 0.0);
	if (cell == 4) return vec3(float(gcount) * -0.25, float(gcells.x) * 0.25, float(gcells.y) * -0.5);
	if (cell == 5) return vec3(float(gmask) * 0.125, vec2(gsteps.yz) * 0.25);
	if (cell == 6) return vec3(gpair, gquad.w);
	if (cell == 7) return gquad.xyz;
	if (cell == 8) return gbox.xyz + gbox.w * 0.5;
	if (cell == 9) return vec3(gcell.xyz) * 0.25 + float(gcell.w) * 0.0625;
	if (cell == 10) return vec3(gturn * vec2(0.25, 0.75), 0.5);
	if (cell == 11) return gbasis * vec3(0.2, 0.5, 0.8);
	if (cell == 12) return (gprojection * vec4(0.4, 0.8, 0.6, 1.0)).xyz;
	if (cell == 13) return gplane * vec3(0.25, 0.25, 1.0);
	if (cell == 14) return (gspace * vec4(0.2, 0.3, 0.4, 1.0)).xyz;
	if (cell == 15) return texture(gtex, inner).rgb * 0.5 + vec3(gmissing) * 0.5;
	return vec3(0.0);
}`;

/** The rows a scene that reads globals proves. */
export const GLOBAL_ROWS = ['global'];
