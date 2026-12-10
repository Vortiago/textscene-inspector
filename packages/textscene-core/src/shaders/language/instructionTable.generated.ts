/**
 * The instruction table of Godot 4.6.3's shading language, read from Godot's source.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm godot:shader-language
 */

/** The Godot version whose source the table is read from, and whose rules the transpiler follows. */
export const GODOT_VERSION = '4.6.3';

/** A transpiled row's state on a target: `native`, or `lowered: ` and the name of the lowering. */
export type TargetState = string;

/** One instruction: a type, a keyword, an operator signature, a function overload or a built-in. */
export interface InstructionRow {
  readonly id: string;
  readonly family: string;
  /** Godot's `file:line` that defines it. */
  readonly source: string;
  /** The issue that transpiles it, which an error for an open row names. */
  readonly owner: string;
  /** The template a built-in, a stage function or a mode of a shader type links into. */
  readonly template?: string;
  /** Godot's token for a keyword. */
  readonly token?: string;
  readonly returns?: string;
  readonly args?: readonly string[];
  /** The state on WebGL 2 through three's handler. Only a transpiled row has one. */
  readonly webgl2?: TargetState;
  /** The state on WebGPURenderer. Only a transpiled row has one. */
  readonly webgpu?: TargetState;
}

/**
 * One row per line: id, family, source, owner, template, token, returns, args, webgl2, webgpu, tab-separated. An empty field is absent, and the
 * args are a bracketed list, so a function of no arguments has `()`.
 */
const ROWS = `
void	data type	servers/rendering/shader_language.h:210	#1825		TK_TYPE_VOID			native	native
bool	data type	servers/rendering/shader_language.h:211	#1823		TK_TYPE_BOOL			native	native
bvec2	data type	servers/rendering/shader_language.h:212	#1823		TK_TYPE_BVEC2			native	native
bvec3	data type	servers/rendering/shader_language.h:213	#1823		TK_TYPE_BVEC3			native	native
bvec4	data type	servers/rendering/shader_language.h:214	#1823		TK_TYPE_BVEC4			native	native
int	data type	servers/rendering/shader_language.h:215	#1823		TK_TYPE_INT			native	native
ivec2	data type	servers/rendering/shader_language.h:216	#1823		TK_TYPE_IVEC2			native	native
ivec3	data type	servers/rendering/shader_language.h:217	#1823		TK_TYPE_IVEC3			native	native
ivec4	data type	servers/rendering/shader_language.h:218	#1823		TK_TYPE_IVEC4			native	native
uint	data type	servers/rendering/shader_language.h:219	#1823		TK_TYPE_UINT			native	native
uvec2	data type	servers/rendering/shader_language.h:220	#1823		TK_TYPE_UVEC2			native	native
uvec3	data type	servers/rendering/shader_language.h:221	#1823		TK_TYPE_UVEC3			native	native
uvec4	data type	servers/rendering/shader_language.h:222	#1823		TK_TYPE_UVEC4			native	native
float	data type	servers/rendering/shader_language.h:223	#1823		TK_TYPE_FLOAT			native	native
vec2	data type	servers/rendering/shader_language.h:224	#1823		TK_TYPE_VEC2			native	native
vec3	data type	servers/rendering/shader_language.h:225	#1823		TK_TYPE_VEC3			native	native
vec4	data type	servers/rendering/shader_language.h:226	#1823		TK_TYPE_VEC4			native	native
mat2	data type	servers/rendering/shader_language.h:227	#1823		TK_TYPE_MAT2			native	native
mat3	data type	servers/rendering/shader_language.h:228	#1823		TK_TYPE_MAT3			native	native
mat4	data type	servers/rendering/shader_language.h:229	#1823		TK_TYPE_MAT4			native	native
sampler2D	data type	servers/rendering/shader_language.h:230	#1829		TK_TYPE_SAMPLER2D			native	native
isampler2D	data type	servers/rendering/shader_language.h:231	#1829		TK_TYPE_ISAMPLER2D			native	native
usampler2D	data type	servers/rendering/shader_language.h:232	#1829		TK_TYPE_USAMPLER2D			native	native
sampler2DArray	data type	servers/rendering/shader_language.h:233	#1829		TK_TYPE_SAMPLER2DARRAY			native	native
isampler2DArray	data type	servers/rendering/shader_language.h:234	#1829		TK_TYPE_ISAMPLER2DARRAY			native	native
usampler2DArray	data type	servers/rendering/shader_language.h:235	#1829		TK_TYPE_USAMPLER2DARRAY			native	native
sampler3D	data type	servers/rendering/shader_language.h:236	#1829		TK_TYPE_SAMPLER3D			native	native
isampler3D	data type	servers/rendering/shader_language.h:237	#1829		TK_TYPE_ISAMPLER3D			native	native
usampler3D	data type	servers/rendering/shader_language.h:238	#1829		TK_TYPE_USAMPLER3D			native	native
samplerCube	data type	servers/rendering/shader_language.h:239	#1829		TK_TYPE_SAMPLERCUBE			native	native
samplerCubeArray	data type	servers/rendering/shader_language.h:240	#1829		TK_TYPE_SAMPLERCUBEARRAY			native	native
samplerExternalOES	data type	servers/rendering/shader_language.h:241	#1829		TK_TYPE_SAMPLEREXT			native	native
struct type	data type	servers/rendering/shader_language.h:242	#1824					native	native
float literal	literal	servers/rendering/shader_language.h:59	#1823					native	native
int literal	literal	servers/rendering/shader_language.h:60	#1823					native	native
uint literal	literal	servers/rendering/shader_language.h:61	#1823					native	native
true	literal	servers/rendering/shader_language.cpp:284	#1823		TK_TRUE			native	native
false	literal	servers/rendering/shader_language.cpp:285	#1823		TK_FALSE			native	native
flat	qualifier	servers/rendering/shader_language.cpp:324	#1831		TK_INTERPOLATION_FLAT			native	native
smooth	qualifier	servers/rendering/shader_language.cpp:325	#1831		TK_INTERPOLATION_SMOOTH			native	native
lowp	qualifier	servers/rendering/shader_language.cpp:329	#1823		TK_PRECISION_LOW			lowered: dropped: every float is 32-bit	lowered: dropped: every float is 32-bit
mediump	qualifier	servers/rendering/shader_language.cpp:330	#1823		TK_PRECISION_MID			lowered: dropped: every float is 32-bit	lowered: dropped: every float is 32-bit
highp	qualifier	servers/rendering/shader_language.cpp:331	#1823		TK_PRECISION_HIGH			lowered: dropped: every float is 32-bit	lowered: dropped: every float is 32-bit
uniform	shader head	servers/rendering/shader_language.cpp:335	#1829		TK_UNIFORM			native	native
group_uniforms	shader head	servers/rendering/shader_language.cpp:336	#1829		TK_UNIFORM_GROUP			native	native
varying	shader head	servers/rendering/shader_language.cpp:337	#1831		TK_VARYING			native	native
const	shader head	servers/rendering/shader_language.cpp:338	#1794		TK_CONST			native	native
struct	shader head	servers/rendering/shader_language.cpp:339	#1794		TK_STRUCT			native	native
shader_type	shader head	servers/rendering/shader_language.cpp:340	#1794		TK_SHADER_TYPE			native	native
render_mode	shader head	servers/rendering/shader_language.cpp:341	#1794		TK_RENDER_MODE			native	native
stencil_mode	shader head	servers/rendering/shader_language.cpp:342	#1794		TK_STENCIL_MODE			native	native
instance	uniform	servers/rendering/shader_language.cpp:346	#1792		TK_INSTANCE			native	native
global	uniform	servers/rendering/shader_language.cpp:347	#1183		TK_GLOBAL			native	native
if	statement keyword	servers/rendering/shader_language.cpp:351	#1824		TK_CF_IF			native	native
else	statement keyword	servers/rendering/shader_language.cpp:352	#1824		TK_CF_ELSE			native	native
for	statement keyword	servers/rendering/shader_language.cpp:353	#1824		TK_CF_FOR			native	native
while	statement keyword	servers/rendering/shader_language.cpp:354	#1824		TK_CF_WHILE			native	native
do	statement keyword	servers/rendering/shader_language.cpp:355	#1824		TK_CF_DO			native	native
switch	statement keyword	servers/rendering/shader_language.cpp:356	#1824		TK_CF_SWITCH			native	native
case	statement keyword	servers/rendering/shader_language.cpp:357	#1824		TK_CF_CASE			native	native
default	statement keyword	servers/rendering/shader_language.cpp:358	#1824		TK_CF_DEFAULT			native	native
break	statement keyword	servers/rendering/shader_language.cpp:359	#1824		TK_CF_BREAK			native	native
continue	statement keyword	servers/rendering/shader_language.cpp:360	#1824		TK_CF_CONTINUE			native	native
return	statement keyword	servers/rendering/shader_language.cpp:361	#1823		TK_CF_RETURN			native	native
discard	statement keyword	servers/rendering/shader_language.cpp:362	#1824		TK_CF_DISCARD			native	native
in	qualifier	servers/rendering/shader_language.cpp:366	#1825		TK_ARG_IN			native	native
out	qualifier	servers/rendering/shader_language.cpp:367	#1825		TK_ARG_OUT			native	native
inout	qualifier	servers/rendering/shader_language.cpp:368	#1825		TK_ARG_INOUT			native	native
source_color	uniform hint	servers/rendering/shader_language.cpp:372	#1829		TK_HINT_SOURCE_COLOR			native	native
color_conversion_disabled	uniform hint	servers/rendering/shader_language.cpp:373	#1829		TK_HINT_COLOR_CONVERSION_DISABLED			native	native
hint_range	uniform hint	servers/rendering/shader_language.cpp:374	#1829		TK_HINT_RANGE			native	native
hint_enum	uniform hint	servers/rendering/shader_language.cpp:375	#1829		TK_HINT_ENUM			native	native
instance_index	uniform hint	servers/rendering/shader_language.cpp:376	#1792		TK_HINT_INSTANCE_INDEX			native	native
hint_normal	uniform hint	servers/rendering/shader_language.cpp:380	#1829		TK_HINT_NORMAL_TEXTURE			native	native
hint_default_white	uniform hint	servers/rendering/shader_language.cpp:381	#1829		TK_HINT_DEFAULT_WHITE_TEXTURE			native	native
hint_default_black	uniform hint	servers/rendering/shader_language.cpp:382	#1829		TK_HINT_DEFAULT_BLACK_TEXTURE			native	native
hint_default_transparent	uniform hint	servers/rendering/shader_language.cpp:383	#1829		TK_HINT_DEFAULT_TRANSPARENT_TEXTURE			native	native
hint_anisotropy	uniform hint	servers/rendering/shader_language.cpp:384	#1829		TK_HINT_ANISOTROPY_TEXTURE			native	native
hint_roughness_r	uniform hint	servers/rendering/shader_language.cpp:385	#1829		TK_HINT_ROUGHNESS_R			native	native
hint_roughness_g	uniform hint	servers/rendering/shader_language.cpp:386	#1829		TK_HINT_ROUGHNESS_G			native	native
hint_roughness_b	uniform hint	servers/rendering/shader_language.cpp:387	#1829		TK_HINT_ROUGHNESS_B			native	native
hint_roughness_a	uniform hint	servers/rendering/shader_language.cpp:388	#1829		TK_HINT_ROUGHNESS_A			native	native
hint_roughness_normal	uniform hint	servers/rendering/shader_language.cpp:389	#1829		TK_HINT_ROUGHNESS_NORMAL_TEXTURE			native	native
hint_roughness_gray	uniform hint	servers/rendering/shader_language.cpp:390	#1829		TK_HINT_ROUGHNESS_GRAY			native	native
hint_screen_texture	uniform hint	servers/rendering/shader_language.cpp:391	#1524		TK_HINT_SCREEN_TEXTURE			native	native
hint_normal_roughness_texture	uniform hint	servers/rendering/shader_language.cpp:392	#1610		TK_HINT_NORMAL_ROUGHNESS_TEXTURE			native	native
hint_depth_texture	uniform hint	servers/rendering/shader_language.cpp:393	#1610		TK_HINT_DEPTH_TEXTURE			native	native
filter_nearest	sampler setting	servers/rendering/shader_language.cpp:395	#1829		TK_FILTER_NEAREST			native	native
filter_linear	sampler setting	servers/rendering/shader_language.cpp:396	#1829		TK_FILTER_LINEAR			native	native
filter_nearest_mipmap	sampler setting	servers/rendering/shader_language.cpp:397	#1829		TK_FILTER_NEAREST_MIPMAP			native	native
filter_linear_mipmap	sampler setting	servers/rendering/shader_language.cpp:398	#1829		TK_FILTER_LINEAR_MIPMAP			native	native
filter_nearest_mipmap_anisotropic	sampler setting	servers/rendering/shader_language.cpp:399	#1829		TK_FILTER_NEAREST_MIPMAP_ANISOTROPIC			native	native
filter_linear_mipmap_anisotropic	sampler setting	servers/rendering/shader_language.cpp:400	#1829		TK_FILTER_LINEAR_MIPMAP_ANISOTROPIC			native	native
repeat_enable	sampler setting	servers/rendering/shader_language.cpp:401	#1829		TK_REPEAT_ENABLE			native	native
repeat_disable	sampler setting	servers/rendering/shader_language.cpp:402	#1829		TK_REPEAT_DISABLE			native	native
OP_EQUAL(bool,bool)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(bool,bool)	native	native
OP_EQUAL(bvec2,bvec2)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(bvec2,bvec2)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(bvec3,bvec3)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(bvec3,bvec3)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(bvec4,bvec4)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(bvec4,bvec4)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(int,int)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(int,int)	native	native
OP_EQUAL(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(ivec2,ivec2)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(ivec3,ivec3)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(ivec4,ivec4)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(uint,uint)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(uint,uint)	native	native
OP_EQUAL(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(uvec2,uvec2)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(uvec3,uvec3)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(uvec4,uvec4)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(float,float)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(float,float)	native	native
OP_EQUAL(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(vec2,vec2)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(vec3,vec3)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(vec4,vec4)	lowered: all(equal(a, b))	lowered: all(equal(a, b))
OP_EQUAL(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(mat2,mat2)	lowered: column by column	lowered: column by column
OP_EQUAL(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(mat3,mat3)	lowered: column by column	lowered: column by column
OP_EQUAL(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(mat4,mat4)	lowered: column by column	lowered: column by column
OP_NOT_EQUAL(bool,bool)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(bool,bool)	native	native
OP_NOT_EQUAL(bvec2,bvec2)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(bvec2,bvec2)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(bvec3,bvec3)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(bvec3,bvec3)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(bvec4,bvec4)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(bvec4,bvec4)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(int,int)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(int,int)	native	native
OP_NOT_EQUAL(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(ivec2,ivec2)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(ivec3,ivec3)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(ivec4,ivec4)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(uint,uint)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(uint,uint)	native	native
OP_NOT_EQUAL(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(uvec2,uvec2)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(uvec3,uvec3)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(uvec4,uvec4)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(float,float)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(float,float)	native	native
OP_NOT_EQUAL(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(vec2,vec2)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(vec3,vec3)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(vec4,vec4)	lowered: any(notEqual(a, b))	lowered: any(notEqual(a, b))
OP_NOT_EQUAL(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(mat2,mat2)	lowered: column by column	lowered: column by column
OP_NOT_EQUAL(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(mat3,mat3)	lowered: column by column	lowered: column by column
OP_NOT_EQUAL(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1565	#1823			bool	(mat4,mat4)	lowered: column by column	lowered: column by column
OP_LESS(int,int)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(int,int)	native	native
OP_LESS(uint,uint)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(uint,uint)	native	native
OP_LESS(float,float)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(float,float)	native	native
OP_LESS_EQUAL(int,int)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(int,int)	native	native
OP_LESS_EQUAL(uint,uint)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(uint,uint)	native	native
OP_LESS_EQUAL(float,float)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(float,float)	native	native
OP_GREATER(int,int)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(int,int)	native	native
OP_GREATER(uint,uint)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(uint,uint)	native	native
OP_GREATER(float,float)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(float,float)	native	native
OP_GREATER_EQUAL(int,int)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(int,int)	native	native
OP_GREATER_EQUAL(uint,uint)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(uint,uint)	native	native
OP_GREATER_EQUAL(float,float)	operator	servers/rendering/shader_language.cpp:1576	#1823			bool	(float,float)	native	native
OP_AND(bool,bool)	operator	servers/rendering/shader_language.cpp:1591	#1823			bool	(bool,bool)	lowered: select	lowered: select
OP_OR(bool,bool)	operator	servers/rendering/shader_language.cpp:1591	#1823			bool	(bool,bool)	lowered: select	lowered: select
OP_NOT(bool)	operator	servers/rendering/shader_language.cpp:1604	#1823			bool	(bool)	native	native
OP_NEGATE(int)	operator	servers/rendering/shader_language.cpp:1614	#1823			int	(int)	native	native
OP_NEGATE(ivec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec2	(ivec2)	native	native
OP_NEGATE(ivec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec3	(ivec3)	native	native
OP_NEGATE(ivec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec4	(ivec4)	native	native
OP_NEGATE(uint)	operator	servers/rendering/shader_language.cpp:1614	#1823			uint	(uint)	native	native
OP_NEGATE(uvec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec2	(uvec2)	native	native
OP_NEGATE(uvec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec3	(uvec3)	native	native
OP_NEGATE(uvec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec4	(uvec4)	native	native
OP_NEGATE(float)	operator	servers/rendering/shader_language.cpp:1614	#1823			float	(float)	native	native
OP_NEGATE(vec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec2	(vec2)	native	native
OP_NEGATE(vec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec3	(vec3)	native	native
OP_NEGATE(vec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec4	(vec4)	native	native
OP_ADD(int,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			int	(int,int)	native	native
OP_ADD(int,ivec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(int,ivec2)	native	native
OP_ADD(int,ivec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(int,ivec3)	native	native
OP_ADD(int,ivec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(int,ivec4)	native	native
OP_ADD(ivec2,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(ivec2,int)	native	native
OP_ADD(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(ivec2,ivec2)	native	native
OP_ADD(ivec3,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(ivec3,int)	native	native
OP_ADD(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(ivec3,ivec3)	native	native
OP_ADD(ivec4,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(ivec4,int)	native	native
OP_ADD(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(ivec4,ivec4)	native	native
OP_ADD(uint,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uint	(uint,uint)	native	native
OP_ADD(uint,uvec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uint,uvec2)	native	native
OP_ADD(uint,uvec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uint,uvec3)	native	native
OP_ADD(uint,uvec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uint,uvec4)	native	native
OP_ADD(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uvec2,uint)	native	native
OP_ADD(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uvec2,uvec2)	native	native
OP_ADD(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uvec3,uint)	native	native
OP_ADD(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uvec3,uvec3)	native	native
OP_ADD(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uvec4,uint)	native	native
OP_ADD(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uvec4,uvec4)	native	native
OP_ADD(float,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			float	(float,float)	native	native
OP_ADD(float,vec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(float,vec2)	native	native
OP_ADD(float,vec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(float,vec3)	native	native
OP_ADD(float,vec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(float,vec4)	native	native
OP_ADD(float,mat2)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(float,mat2)	lowered: column by column	lowered: column by column
OP_ADD(float,mat3)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(float,mat3)	lowered: column by column	lowered: column by column
OP_ADD(float,mat4)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(float,mat4)	lowered: column by column	lowered: column by column
OP_ADD(vec2,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(vec2,float)	native	native
OP_ADD(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(vec2,vec2)	native	native
OP_ADD(vec3,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(vec3,float)	native	native
OP_ADD(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(vec3,vec3)	native	native
OP_ADD(vec4,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(vec4,float)	native	native
OP_ADD(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(vec4,vec4)	native	native
OP_ADD(mat2,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(mat2,float)	lowered: column by column	lowered: column by column
OP_ADD(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(mat2,mat2)	native	native
OP_ADD(mat3,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(mat3,float)	lowered: column by column	lowered: column by column
OP_ADD(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(mat3,mat3)	native	native
OP_ADD(mat4,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(mat4,float)	lowered: column by column	lowered: column by column
OP_ADD(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(mat4,mat4)	native	native
OP_SUB(int,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			int	(int,int)	native	native
OP_SUB(int,ivec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(int,ivec2)	native	native
OP_SUB(int,ivec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(int,ivec3)	native	native
OP_SUB(int,ivec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(int,ivec4)	native	native
OP_SUB(ivec2,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(ivec2,int)	native	native
OP_SUB(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(ivec2,ivec2)	native	native
OP_SUB(ivec3,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(ivec3,int)	native	native
OP_SUB(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(ivec3,ivec3)	native	native
OP_SUB(ivec4,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(ivec4,int)	native	native
OP_SUB(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(ivec4,ivec4)	native	native
OP_SUB(uint,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uint	(uint,uint)	native	native
OP_SUB(uint,uvec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uint,uvec2)	native	native
OP_SUB(uint,uvec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uint,uvec3)	native	native
OP_SUB(uint,uvec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uint,uvec4)	native	native
OP_SUB(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uvec2,uint)	native	native
OP_SUB(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uvec2,uvec2)	native	native
OP_SUB(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uvec3,uint)	native	native
OP_SUB(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uvec3,uvec3)	native	native
OP_SUB(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uvec4,uint)	native	native
OP_SUB(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uvec4,uvec4)	native	native
OP_SUB(float,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			float	(float,float)	native	native
OP_SUB(float,vec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(float,vec2)	native	native
OP_SUB(float,vec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(float,vec3)	native	native
OP_SUB(float,vec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(float,vec4)	native	native
OP_SUB(float,mat2)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(float,mat2)	lowered: column by column	lowered: column by column
OP_SUB(float,mat3)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(float,mat3)	lowered: column by column	lowered: column by column
OP_SUB(float,mat4)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(float,mat4)	lowered: column by column	lowered: column by column
OP_SUB(vec2,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(vec2,float)	native	native
OP_SUB(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(vec2,vec2)	native	native
OP_SUB(vec3,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(vec3,float)	native	native
OP_SUB(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(vec3,vec3)	native	native
OP_SUB(vec4,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(vec4,float)	native	native
OP_SUB(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(vec4,vec4)	native	native
OP_SUB(mat2,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(mat2,float)	lowered: column by column	lowered: column by column
OP_SUB(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(mat2,mat2)	native	native
OP_SUB(mat3,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(mat3,float)	lowered: column by column	lowered: column by column
OP_SUB(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(mat3,mat3)	native	native
OP_SUB(mat4,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(mat4,float)	lowered: column by column	lowered: column by column
OP_SUB(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(mat4,mat4)	native	native
OP_MUL(int,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			int	(int,int)	native	native
OP_MUL(int,ivec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(int,ivec2)	native	native
OP_MUL(int,ivec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(int,ivec3)	native	native
OP_MUL(int,ivec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(int,ivec4)	native	native
OP_MUL(ivec2,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(ivec2,int)	native	native
OP_MUL(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(ivec2,ivec2)	native	native
OP_MUL(ivec3,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(ivec3,int)	native	native
OP_MUL(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(ivec3,ivec3)	native	native
OP_MUL(ivec4,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(ivec4,int)	native	native
OP_MUL(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(ivec4,ivec4)	native	native
OP_MUL(uint,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uint	(uint,uint)	native	native
OP_MUL(uint,uvec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uint,uvec2)	native	native
OP_MUL(uint,uvec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uint,uvec3)	native	native
OP_MUL(uint,uvec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uint,uvec4)	native	native
OP_MUL(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uvec2,uint)	native	native
OP_MUL(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uvec2,uvec2)	native	native
OP_MUL(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uvec3,uint)	native	native
OP_MUL(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uvec3,uvec3)	native	native
OP_MUL(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uvec4,uint)	native	native
OP_MUL(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uvec4,uvec4)	native	native
OP_MUL(float,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			float	(float,float)	native	native
OP_MUL(float,vec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(float,vec2)	native	native
OP_MUL(float,vec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(float,vec3)	native	native
OP_MUL(float,vec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(float,vec4)	native	native
OP_MUL(float,mat2)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(float,mat2)	lowered: column by column	lowered: column by column
OP_MUL(float,mat3)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(float,mat3)	lowered: column by column	lowered: column by column
OP_MUL(float,mat4)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(float,mat4)	lowered: column by column	lowered: column by column
OP_MUL(vec2,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(vec2,float)	native	native
OP_MUL(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(vec2,vec2)	native	native
OP_MUL(vec2,mat2)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(vec2,mat2)	native	native
OP_MUL(vec3,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(vec3,float)	native	native
OP_MUL(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(vec3,vec3)	native	native
OP_MUL(vec3,mat3)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(vec3,mat3)	native	native
OP_MUL(vec4,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(vec4,float)	native	native
OP_MUL(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(vec4,vec4)	native	native
OP_MUL(vec4,mat4)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(vec4,mat4)	native	native
OP_MUL(mat2,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(mat2,float)	lowered: column by column	lowered: column by column
OP_MUL(mat2,vec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(mat2,vec2)	native	native
OP_MUL(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(mat2,mat2)	native	native
OP_MUL(mat3,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(mat3,float)	lowered: column by column	lowered: column by column
OP_MUL(mat3,vec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(mat3,vec3)	native	native
OP_MUL(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(mat3,mat3)	native	native
OP_MUL(mat4,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(mat4,float)	lowered: column by column	lowered: column by column
OP_MUL(mat4,vec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(mat4,vec4)	native	native
OP_MUL(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(mat4,mat4)	native	native
OP_DIV(int,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			int	(int,int)	native	native
OP_DIV(int,ivec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(int,ivec2)	native	native
OP_DIV(int,ivec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(int,ivec3)	native	native
OP_DIV(int,ivec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(int,ivec4)	native	native
OP_DIV(ivec2,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(ivec2,int)	native	native
OP_DIV(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec2	(ivec2,ivec2)	native	native
OP_DIV(ivec3,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(ivec3,int)	native	native
OP_DIV(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec3	(ivec3,ivec3)	native	native
OP_DIV(ivec4,int)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(ivec4,int)	native	native
OP_DIV(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			ivec4	(ivec4,ivec4)	native	native
OP_DIV(uint,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uint	(uint,uint)	native	native
OP_DIV(uint,uvec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uint,uvec2)	native	native
OP_DIV(uint,uvec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uint,uvec3)	native	native
OP_DIV(uint,uvec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uint,uvec4)	native	native
OP_DIV(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uvec2,uint)	native	native
OP_DIV(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec2	(uvec2,uvec2)	native	native
OP_DIV(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uvec3,uint)	native	native
OP_DIV(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec3	(uvec3,uvec3)	native	native
OP_DIV(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uvec4,uint)	native	native
OP_DIV(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			uvec4	(uvec4,uvec4)	native	native
OP_DIV(float,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			float	(float,float)	native	native
OP_DIV(float,vec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(float,vec2)	native	native
OP_DIV(float,vec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(float,vec3)	native	native
OP_DIV(float,vec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(float,vec4)	native	native
OP_DIV(float,mat2)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(float,mat2)	lowered: column by column	lowered: column by column
OP_DIV(float,mat3)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(float,mat3)	lowered: column by column	lowered: column by column
OP_DIV(float,mat4)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(float,mat4)	lowered: column by column	lowered: column by column
OP_DIV(vec2,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(vec2,float)	native	native
OP_DIV(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec2	(vec2,vec2)	native	native
OP_DIV(vec3,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(vec3,float)	native	native
OP_DIV(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec3	(vec3,vec3)	native	native
OP_DIV(vec4,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(vec4,float)	native	native
OP_DIV(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1627	#1823			vec4	(vec4,vec4)	native	native
OP_DIV(mat2,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(mat2,float)	lowered: product with the reciprocal	lowered: product with the reciprocal
OP_DIV(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat2	(mat2,mat2)	native	native
OP_DIV(mat3,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(mat3,float)	lowered: product with the reciprocal	lowered: product with the reciprocal
OP_DIV(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat3	(mat3,mat3)	native	native
OP_DIV(mat4,float)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(mat4,float)	lowered: product with the reciprocal	lowered: product with the reciprocal
OP_DIV(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1627	#1823			mat4	(mat4,mat4)	native	native
OP_MOD(int,int)	operator	servers/rendering/shader_language.cpp:1693	#1823			int	(int,int)	native	native
OP_MOD(ivec2,int)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec2	(ivec2,int)	native	native
OP_MOD(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec2	(ivec2,ivec2)	native	native
OP_MOD(ivec3,int)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec3	(ivec3,int)	native	native
OP_MOD(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec3	(ivec3,ivec3)	native	native
OP_MOD(ivec4,int)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec4	(ivec4,int)	native	native
OP_MOD(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec4	(ivec4,ivec4)	native	native
OP_MOD(uint,uint)	operator	servers/rendering/shader_language.cpp:1693	#1823			uint	(uint,uint)	native	native
OP_MOD(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec2	(uvec2,uint)	native	native
OP_MOD(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec2	(uvec2,uvec2)	native	native
OP_MOD(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec3	(uvec3,uint)	native	native
OP_MOD(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec3	(uvec3,uvec3)	native	native
OP_MOD(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec4	(uvec4,uint)	native	native
OP_MOD(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec4	(uvec4,uvec4)	native	native
OP_SHIFT_LEFT(int,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			int	(int,int)	native	native
OP_SHIFT_LEFT(ivec2,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec2	(ivec2,int)	native	native
OP_SHIFT_LEFT(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec2	(ivec2,ivec2)	native	native
OP_SHIFT_LEFT(ivec3,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec3	(ivec3,int)	native	native
OP_SHIFT_LEFT(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec3	(ivec3,ivec3)	native	native
OP_SHIFT_LEFT(ivec4,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec4	(ivec4,int)	native	native
OP_SHIFT_LEFT(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec4	(ivec4,ivec4)	native	native
OP_SHIFT_LEFT(uint,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uint	(uint,uint)	native	native
OP_SHIFT_LEFT(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec2	(uvec2,uint)	native	native
OP_SHIFT_LEFT(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec2	(uvec2,uvec2)	native	native
OP_SHIFT_LEFT(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec3	(uvec3,uint)	native	native
OP_SHIFT_LEFT(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec3	(uvec3,uvec3)	native	native
OP_SHIFT_LEFT(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec4	(uvec4,uint)	native	native
OP_SHIFT_LEFT(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec4	(uvec4,uvec4)	native	native
OP_SHIFT_RIGHT(int,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			int	(int,int)	native	native
OP_SHIFT_RIGHT(ivec2,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec2	(ivec2,int)	native	native
OP_SHIFT_RIGHT(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec2	(ivec2,ivec2)	native	native
OP_SHIFT_RIGHT(ivec3,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec3	(ivec3,int)	native	native
OP_SHIFT_RIGHT(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec3	(ivec3,ivec3)	native	native
OP_SHIFT_RIGHT(ivec4,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec4	(ivec4,int)	native	native
OP_SHIFT_RIGHT(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec4	(ivec4,ivec4)	native	native
OP_SHIFT_RIGHT(uint,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uint	(uint,uint)	native	native
OP_SHIFT_RIGHT(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec2	(uvec2,uint)	native	native
OP_SHIFT_RIGHT(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec2	(uvec2,uvec2)	native	native
OP_SHIFT_RIGHT(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec3	(uvec3,uint)	native	native
OP_SHIFT_RIGHT(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec3	(uvec3,uvec3)	native	native
OP_SHIFT_RIGHT(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec4	(uvec4,uint)	native	native
OP_SHIFT_RIGHT(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec4	(uvec4,uvec4)	native	native
OP_ASSIGN(bool,bool)	operator	servers/rendering/shader_language.cpp:1810	#1823			bool	(bool,bool)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(bvec2,bvec2)	operator	servers/rendering/shader_language.cpp:1810	#1823			bvec2	(bvec2,bvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(bvec3,bvec3)	operator	servers/rendering/shader_language.cpp:1810	#1823			bvec3	(bvec3,bvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(bvec4,bvec4)	operator	servers/rendering/shader_language.cpp:1810	#1823			bvec4	(bvec4,bvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(int,int)	operator	servers/rendering/shader_language.cpp:1810	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1810	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1810	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1810	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(uint,uint)	operator	servers/rendering/shader_language.cpp:1810	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1810	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1810	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1810	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(float,float)	operator	servers/rendering/shader_language.cpp:1810	#1823			float	(float,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1810	#1823			vec2	(vec2,vec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1810	#1823			vec3	(vec3,vec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1810	#1823			vec4	(vec4,vec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1810	#1823			mat2	(mat2,mat2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1810	#1823			mat3	(mat3,mat3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1810	#1823			mat4	(mat4,mat4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(int,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(ivec2,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec2	(ivec2,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(ivec3,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec3	(ivec3,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(ivec4,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec4	(ivec4,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(uint,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec2	(uvec2,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec3	(uvec3,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec4	(uvec4,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(float,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			float	(float,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(vec2,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec2	(vec2,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec2	(vec2,vec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(vec3,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec3	(vec3,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec3	(vec3,vec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(vec4,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec4	(vec4,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec4	(vec4,vec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(mat2,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat2	(mat2,float)	lowered: written to the argument value, column by column	lowered: written to the argument value, column by column
OP_ASSIGN_ADD(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat2	(mat2,mat2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(mat3,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat3	(mat3,float)	lowered: written to the argument value, column by column	lowered: written to the argument value, column by column
OP_ASSIGN_ADD(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat3	(mat3,mat3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_ADD(mat4,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat4	(mat4,float)	lowered: written to the argument value, column by column	lowered: written to the argument value, column by column
OP_ASSIGN_ADD(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat4	(mat4,mat4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(int,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(ivec2,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec2	(ivec2,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(ivec3,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec3	(ivec3,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(ivec4,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec4	(ivec4,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(uint,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec2	(uvec2,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec3	(uvec3,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec4	(uvec4,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(float,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			float	(float,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(vec2,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec2	(vec2,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec2	(vec2,vec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(vec3,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec3	(vec3,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec3	(vec3,vec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(vec4,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec4	(vec4,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec4	(vec4,vec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(mat2,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat2	(mat2,float)	lowered: written to the argument value, column by column	lowered: written to the argument value, column by column
OP_ASSIGN_SUB(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat2	(mat2,mat2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(mat3,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat3	(mat3,float)	lowered: written to the argument value, column by column	lowered: written to the argument value, column by column
OP_ASSIGN_SUB(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat3	(mat3,mat3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SUB(mat4,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat4	(mat4,float)	lowered: written to the argument value, column by column	lowered: written to the argument value, column by column
OP_ASSIGN_SUB(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat4	(mat4,mat4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(int,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(ivec2,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec2	(ivec2,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(ivec3,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec3	(ivec3,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(ivec4,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec4	(ivec4,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(uint,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec2	(uvec2,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec3	(uvec3,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec4	(uvec4,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(float,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			float	(float,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(vec2,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec2	(vec2,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec2	(vec2,vec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(vec2,mat2)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec2	(vec2,mat2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(vec3,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec3	(vec3,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec3	(vec3,vec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(vec3,mat3)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec3	(vec3,mat3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(vec4,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec4	(vec4,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec4	(vec4,vec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(vec4,mat4)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec4	(vec4,mat4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(mat2,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat2	(mat2,float)	lowered: written to the argument value, column by column	lowered: written to the argument value, column by column
OP_ASSIGN_MUL(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat2	(mat2,mat2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(mat3,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat3	(mat3,float)	lowered: written to the argument value, column by column	lowered: written to the argument value, column by column
OP_ASSIGN_MUL(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat3	(mat3,mat3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MUL(mat4,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat4	(mat4,float)	lowered: written to the argument value, column by column	lowered: written to the argument value, column by column
OP_ASSIGN_MUL(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat4	(mat4,mat4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(int,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(ivec2,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec2	(ivec2,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(ivec3,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec3	(ivec3,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(ivec4,int)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec4	(ivec4,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(uint,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec2	(uvec2,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec3	(uvec3,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec4	(uvec4,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(float,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			float	(float,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(vec2,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec2	(vec2,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(vec2,vec2)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec2	(vec2,vec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(vec3,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec3	(vec3,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(vec3,vec3)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec3	(vec3,vec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(vec4,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec4	(vec4,float)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(vec4,vec4)	operator	servers/rendering/shader_language.cpp:1833	#1823			vec4	(vec4,vec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(mat2,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat2	(mat2,float)	lowered: written to the argument value, product with the reciprocal	lowered: written to the argument value, product with the reciprocal
OP_ASSIGN_DIV(mat2,mat2)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat2	(mat2,mat2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(mat3,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat3	(mat3,float)	lowered: written to the argument value, product with the reciprocal	lowered: written to the argument value, product with the reciprocal
OP_ASSIGN_DIV(mat3,mat3)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat3	(mat3,mat3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_DIV(mat4,float)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat4	(mat4,float)	lowered: written to the argument value, product with the reciprocal	lowered: written to the argument value, product with the reciprocal
OP_ASSIGN_DIV(mat4,mat4)	operator	servers/rendering/shader_language.cpp:1833	#1823			mat4	(mat4,mat4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(int,int)	operator	servers/rendering/shader_language.cpp:1693	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(ivec2,int)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec2	(ivec2,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(ivec3,int)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec3	(ivec3,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(ivec4,int)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec4	(ivec4,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1693	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(uint,uint)	operator	servers/rendering/shader_language.cpp:1693	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec2	(uvec2,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec3	(uvec3,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec4	(uvec4,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_MOD(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1693	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(int,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(ivec2,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec2	(ivec2,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(ivec3,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec3	(ivec3,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(ivec4,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec4	(ivec4,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(uint,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec2	(uvec2,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec3	(uvec3,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec4	(uvec4,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_LEFT(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(int,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(ivec2,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec2	(ivec2,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(ivec3,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec3	(ivec3,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(ivec4,int)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec4	(ivec4,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1755	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(uint,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec2	(uvec2,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec3	(uvec3,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec4	(uvec4,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_SHIFT_RIGHT(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1755	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(int,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(ivec2,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec2	(ivec2,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(ivec3,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec3	(ivec3,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(ivec4,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec4	(ivec4,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(uint,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec2	(uvec2,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec3	(uvec3,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec4	(uvec4,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_AND(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(int,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(ivec2,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec2	(ivec2,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(ivec3,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec3	(ivec3,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(ivec4,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec4	(ivec4,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(uint,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec2	(uvec2,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec3	(uvec3,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec4	(uvec4,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_OR(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(int,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			int	(int,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(ivec2,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec2	(ivec2,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec2	(ivec2,ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(ivec3,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec3	(ivec3,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec3	(ivec3,ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(ivec4,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec4	(ivec4,int)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec4	(ivec4,ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(uint,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uint	(uint,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(uvec2,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec2	(uvec2,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec2	(uvec2,uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(uvec3,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec3	(uvec3,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec3	(uvec3,uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(uvec4,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec4	(uvec4,uint)	lowered: written to the argument value	lowered: written to the argument value
OP_ASSIGN_BIT_XOR(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec4	(uvec4,uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_BIT_AND(int,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			int	(int,int)	native	native
OP_BIT_AND(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec2	(ivec2,ivec2)	native	native
OP_BIT_AND(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec3	(ivec3,ivec3)	native	native
OP_BIT_AND(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec4	(ivec4,ivec4)	native	native
OP_BIT_AND(uint,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uint	(uint,uint)	native	native
OP_BIT_AND(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec2	(uvec2,uvec2)	native	native
OP_BIT_AND(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec3	(uvec3,uvec3)	native	native
OP_BIT_AND(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec4	(uvec4,uvec4)	native	native
OP_BIT_OR(int,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			int	(int,int)	native	native
OP_BIT_OR(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec2	(ivec2,ivec2)	native	native
OP_BIT_OR(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec3	(ivec3,ivec3)	native	native
OP_BIT_OR(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec4	(ivec4,ivec4)	native	native
OP_BIT_OR(uint,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uint	(uint,uint)	native	native
OP_BIT_OR(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec2	(uvec2,uvec2)	native	native
OP_BIT_OR(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec3	(uvec3,uvec3)	native	native
OP_BIT_OR(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec4	(uvec4,uvec4)	native	native
OP_BIT_XOR(int,int)	operator	servers/rendering/shader_language.cpp:1902	#1823			int	(int,int)	native	native
OP_BIT_XOR(ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec2	(ivec2,ivec2)	native	native
OP_BIT_XOR(ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec3	(ivec3,ivec3)	native	native
OP_BIT_XOR(ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			ivec4	(ivec4,ivec4)	native	native
OP_BIT_XOR(uint,uint)	operator	servers/rendering/shader_language.cpp:1902	#1823			uint	(uint,uint)	native	native
OP_BIT_XOR(uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec2	(uvec2,uvec2)	native	native
OP_BIT_XOR(uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec3	(uvec3,uvec3)	native	native
OP_BIT_XOR(uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1902	#1823			uvec4	(uvec4,uvec4)	native	native
OP_BIT_INVERT(int)	operator	servers/rendering/shader_language.cpp:1981	#1823			int	(int)	native	native
OP_BIT_INVERT(ivec2)	operator	servers/rendering/shader_language.cpp:1981	#1823			ivec2	(ivec2)	native	native
OP_BIT_INVERT(ivec3)	operator	servers/rendering/shader_language.cpp:1981	#1823			ivec3	(ivec3)	native	native
OP_BIT_INVERT(ivec4)	operator	servers/rendering/shader_language.cpp:1981	#1823			ivec4	(ivec4)	native	native
OP_BIT_INVERT(uint)	operator	servers/rendering/shader_language.cpp:1981	#1823			uint	(uint)	native	native
OP_BIT_INVERT(uvec2)	operator	servers/rendering/shader_language.cpp:1981	#1823			uvec2	(uvec2)	native	native
OP_BIT_INVERT(uvec3)	operator	servers/rendering/shader_language.cpp:1981	#1823			uvec3	(uvec3)	native	native
OP_BIT_INVERT(uvec4)	operator	servers/rendering/shader_language.cpp:1981	#1823			uvec4	(uvec4)	native	native
OP_INCREMENT(int)	operator	servers/rendering/shader_language.cpp:1614	#1823			int	(int)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(ivec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec2	(ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(ivec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec3	(ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(ivec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec4	(ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(uint)	operator	servers/rendering/shader_language.cpp:1614	#1823			uint	(uint)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(uvec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec2	(uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(uvec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec3	(uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(uvec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec4	(uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(float)	operator	servers/rendering/shader_language.cpp:1614	#1823			float	(float)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(vec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec2	(vec2)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(vec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec3	(vec3)	lowered: written to the argument value	lowered: written to the argument value
OP_INCREMENT(vec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec4	(vec4)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(int)	operator	servers/rendering/shader_language.cpp:1614	#1823			int	(int)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(ivec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec2	(ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(ivec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec3	(ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(ivec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec4	(ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(uint)	operator	servers/rendering/shader_language.cpp:1614	#1823			uint	(uint)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(uvec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec2	(uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(uvec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec3	(uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(uvec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec4	(uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(float)	operator	servers/rendering/shader_language.cpp:1614	#1823			float	(float)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(vec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec2	(vec2)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(vec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec3	(vec3)	lowered: written to the argument value	lowered: written to the argument value
OP_DECREMENT(vec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec4	(vec4)	lowered: written to the argument value	lowered: written to the argument value
OP_SELECT_IF(bool,bool,bool)	operator	servers/rendering/shader_language.cpp:1990	#1823			bool	(bool,bool,bool)	native	native
OP_SELECT_IF(bool,bvec2,bvec2)	operator	servers/rendering/shader_language.cpp:1990	#1823			bvec2	(bool,bvec2,bvec2)	native	native
OP_SELECT_IF(bool,bvec3,bvec3)	operator	servers/rendering/shader_language.cpp:1990	#1823			bvec3	(bool,bvec3,bvec3)	native	native
OP_SELECT_IF(bool,bvec4,bvec4)	operator	servers/rendering/shader_language.cpp:1990	#1823			bvec4	(bool,bvec4,bvec4)	native	native
OP_SELECT_IF(bool,int,int)	operator	servers/rendering/shader_language.cpp:1990	#1823			int	(bool,int,int)	native	native
OP_SELECT_IF(bool,ivec2,ivec2)	operator	servers/rendering/shader_language.cpp:1990	#1823			ivec2	(bool,ivec2,ivec2)	native	native
OP_SELECT_IF(bool,ivec3,ivec3)	operator	servers/rendering/shader_language.cpp:1990	#1823			ivec3	(bool,ivec3,ivec3)	native	native
OP_SELECT_IF(bool,ivec4,ivec4)	operator	servers/rendering/shader_language.cpp:1990	#1823			ivec4	(bool,ivec4,ivec4)	native	native
OP_SELECT_IF(bool,uint,uint)	operator	servers/rendering/shader_language.cpp:1990	#1823			uint	(bool,uint,uint)	native	native
OP_SELECT_IF(bool,uvec2,uvec2)	operator	servers/rendering/shader_language.cpp:1990	#1823			uvec2	(bool,uvec2,uvec2)	native	native
OP_SELECT_IF(bool,uvec3,uvec3)	operator	servers/rendering/shader_language.cpp:1990	#1823			uvec3	(bool,uvec3,uvec3)	native	native
OP_SELECT_IF(bool,uvec4,uvec4)	operator	servers/rendering/shader_language.cpp:1990	#1823			uvec4	(bool,uvec4,uvec4)	native	native
OP_SELECT_IF(bool,float,float)	operator	servers/rendering/shader_language.cpp:1990	#1823			float	(bool,float,float)	native	native
OP_SELECT_IF(bool,vec2,vec2)	operator	servers/rendering/shader_language.cpp:1990	#1823			vec2	(bool,vec2,vec2)	native	native
OP_SELECT_IF(bool,vec3,vec3)	operator	servers/rendering/shader_language.cpp:1990	#1823			vec3	(bool,vec3,vec3)	native	native
OP_SELECT_IF(bool,vec4,vec4)	operator	servers/rendering/shader_language.cpp:1990	#1823			vec4	(bool,vec4,vec4)	native	native
OP_SELECT_IF(bool,mat2,mat2)	operator	servers/rendering/shader_language.cpp:1990	#1823			mat2	(bool,mat2,mat2)	native	native
OP_SELECT_IF(bool,mat3,mat3)	operator	servers/rendering/shader_language.cpp:1990	#1823			mat3	(bool,mat3,mat3)	native	native
OP_SELECT_IF(bool,mat4,mat4)	operator	servers/rendering/shader_language.cpp:1990	#1823			mat4	(bool,mat4,mat4)	native	native
OP_SELECT_ELSE	operator	servers/rendering/shader_language.cpp:1558	#1823					native	native
OP_POST_INCREMENT(int)	operator	servers/rendering/shader_language.cpp:1614	#1823			int	(int)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(ivec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec2	(ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(ivec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec3	(ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(ivec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec4	(ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(uint)	operator	servers/rendering/shader_language.cpp:1614	#1823			uint	(uint)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(uvec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec2	(uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(uvec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec3	(uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(uvec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec4	(uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(float)	operator	servers/rendering/shader_language.cpp:1614	#1823			float	(float)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(vec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec2	(vec2)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(vec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec3	(vec3)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_INCREMENT(vec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec4	(vec4)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(int)	operator	servers/rendering/shader_language.cpp:1614	#1823			int	(int)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(ivec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec2	(ivec2)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(ivec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec3	(ivec3)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(ivec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			ivec4	(ivec4)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(uint)	operator	servers/rendering/shader_language.cpp:1614	#1823			uint	(uint)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(uvec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec2	(uvec2)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(uvec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec3	(uvec3)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(uvec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			uvec4	(uvec4)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(float)	operator	servers/rendering/shader_language.cpp:1614	#1823			float	(float)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(vec2)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec2	(vec2)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(vec3)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec3	(vec3)	lowered: written to the argument value	lowered: written to the argument value
OP_POST_DECREMENT(vec4)	operator	servers/rendering/shader_language.cpp:1614	#1823			vec4	(vec4)	lowered: written to the argument value	lowered: written to the argument value
OP_CALL	operator	servers/rendering/shader_language.cpp:1558	#1825					native	native
OP_CONSTRUCT	operator	servers/rendering/shader_language.cpp:1558	#1823					native	native
OP_STRUCT	operator	servers/rendering/shader_language.cpp:1558	#1824					native	native
OP_INDEX	operator	servers/rendering/shader_language.cpp:1558	#1823					native	native
OP_EMPTY	operator	servers/rendering/shader_language.cpp:1558	#1823					native	native
FLOW_OP_IF	statement	servers/rendering/shader_language.h:307	#1824					native	native
FLOW_OP_RETURN	statement	servers/rendering/shader_language.h:308	#1823					native	native
FLOW_OP_FOR	statement	servers/rendering/shader_language.h:309	#1824					native	native
FLOW_OP_WHILE	statement	servers/rendering/shader_language.h:310	#1824					native	native
FLOW_OP_DO	statement	servers/rendering/shader_language.h:311	#1824					native	native
FLOW_OP_BREAK	statement	servers/rendering/shader_language.h:312	#1824					native	native
FLOW_OP_SWITCH	statement	servers/rendering/shader_language.h:313	#1824					native	native
FLOW_OP_CASE	statement	servers/rendering/shader_language.h:314	#1824					native	native
FLOW_OP_DEFAULT	statement	servers/rendering/shader_language.h:315	#1824					native	native
FLOW_OP_CONTINUE	statement	servers/rendering/shader_language.h:316	#1824					native	native
FLOW_OP_DISCARD	statement	servers/rendering/shader_language.h:317	#1824					native	native
NODE_TYPE_SHADER	tree node	servers/rendering/shader_language.h:373	#1794					native	native
NODE_TYPE_FUNCTION	tree node	servers/rendering/shader_language.h:374	#1794					native	native
NODE_TYPE_BLOCK	tree node	servers/rendering/shader_language.h:375	#1824					native	native
NODE_TYPE_VARIABLE	tree node	servers/rendering/shader_language.h:376	#1823					native	native
NODE_TYPE_VARIABLE_DECLARATION	tree node	servers/rendering/shader_language.h:377	#1824					native	native
NODE_TYPE_CONSTANT	tree node	servers/rendering/shader_language.h:378	#1823					native	native
NODE_TYPE_OPERATOR	tree node	servers/rendering/shader_language.h:379	#1823					native	native
NODE_TYPE_CONTROL_FLOW	tree node	servers/rendering/shader_language.h:380	#1824					native	native
NODE_TYPE_MEMBER	tree node	servers/rendering/shader_language.h:381	#1823					native	native
NODE_TYPE_ARRAY	tree node	servers/rendering/shader_language.h:382	#1824					native	native
NODE_TYPE_ARRAY_CONSTRUCT	tree node	servers/rendering/shader_language.h:383	#1824					native	native
NODE_TYPE_STRUCT	tree node	servers/rendering/shader_language.h:384	#1824					native	native
bvec2(bool)	constructor	servers/rendering/shader_language.cpp:2422	#1823			bvec2	(bool)	native	native
bvec2(bool,bool)	constructor	servers/rendering/shader_language.cpp:2423	#1823			bvec2	(bool,bool)	native	native
bvec3(bool)	constructor	servers/rendering/shader_language.cpp:2424	#1823			bvec3	(bool)	native	native
bvec3(bool,bool,bool)	constructor	servers/rendering/shader_language.cpp:2425	#1823			bvec3	(bool,bool,bool)	native	native
bvec3(bvec2,bool)	constructor	servers/rendering/shader_language.cpp:2426	#1823			bvec3	(bvec2,bool)	native	native
bvec3(bool,bvec2)	constructor	servers/rendering/shader_language.cpp:2427	#1823			bvec3	(bool,bvec2)	native	native
bvec4(bool)	constructor	servers/rendering/shader_language.cpp:2428	#1823			bvec4	(bool)	native	native
bvec4(bool,bool,bool,bool)	constructor	servers/rendering/shader_language.cpp:2429	#1823			bvec4	(bool,bool,bool,bool)	native	native
bvec4(bool,bvec2,bool)	constructor	servers/rendering/shader_language.cpp:2430	#1823			bvec4	(bool,bvec2,bool)	native	native
bvec4(bvec2,bool,bool)	constructor	servers/rendering/shader_language.cpp:2431	#1823			bvec4	(bvec2,bool,bool)	native	native
bvec4(bool,bool,bvec2)	constructor	servers/rendering/shader_language.cpp:2432	#1823			bvec4	(bool,bool,bvec2)	native	native
bvec4(bool,bvec3)	constructor	servers/rendering/shader_language.cpp:2433	#1823			bvec4	(bool,bvec3)	native	native
bvec4(bvec3,bool)	constructor	servers/rendering/shader_language.cpp:2434	#1823			bvec4	(bvec3,bool)	native	native
bvec4(bvec2,bvec2)	constructor	servers/rendering/shader_language.cpp:2435	#1823			bvec4	(bvec2,bvec2)	native	native
vec2(float)	constructor	servers/rendering/shader_language.cpp:2437	#1823			vec2	(float)	native	native
vec2(float,float)	constructor	servers/rendering/shader_language.cpp:2438	#1823			vec2	(float,float)	native	native
vec3(float)	constructor	servers/rendering/shader_language.cpp:2439	#1823			vec3	(float)	native	native
vec3(float,float,float)	constructor	servers/rendering/shader_language.cpp:2440	#1823			vec3	(float,float,float)	native	native
vec3(vec2,float)	constructor	servers/rendering/shader_language.cpp:2441	#1823			vec3	(vec2,float)	native	native
vec3(float,vec2)	constructor	servers/rendering/shader_language.cpp:2442	#1823			vec3	(float,vec2)	native	native
vec4(float)	constructor	servers/rendering/shader_language.cpp:2443	#1823			vec4	(float)	native	native
vec4(float,float,float,float)	constructor	servers/rendering/shader_language.cpp:2444	#1823			vec4	(float,float,float,float)	native	native
vec4(float,vec2,float)	constructor	servers/rendering/shader_language.cpp:2445	#1823			vec4	(float,vec2,float)	native	native
vec4(vec2,float,float)	constructor	servers/rendering/shader_language.cpp:2446	#1823			vec4	(vec2,float,float)	native	native
vec4(float,float,vec2)	constructor	servers/rendering/shader_language.cpp:2447	#1823			vec4	(float,float,vec2)	native	native
vec4(float,vec3)	constructor	servers/rendering/shader_language.cpp:2448	#1823			vec4	(float,vec3)	native	native
vec4(vec3,float)	constructor	servers/rendering/shader_language.cpp:2449	#1823			vec4	(vec3,float)	native	native
vec4(vec2,vec2)	constructor	servers/rendering/shader_language.cpp:2450	#1823			vec4	(vec2,vec2)	native	native
ivec2(int)	constructor	servers/rendering/shader_language.cpp:2452	#1823			ivec2	(int)	native	native
ivec2(int,int)	constructor	servers/rendering/shader_language.cpp:2453	#1823			ivec2	(int,int)	native	native
ivec3(int)	constructor	servers/rendering/shader_language.cpp:2454	#1823			ivec3	(int)	native	native
ivec3(int,int,int)	constructor	servers/rendering/shader_language.cpp:2455	#1823			ivec3	(int,int,int)	native	native
ivec3(ivec2,int)	constructor	servers/rendering/shader_language.cpp:2456	#1823			ivec3	(ivec2,int)	native	native
ivec3(int,ivec2)	constructor	servers/rendering/shader_language.cpp:2457	#1823			ivec3	(int,ivec2)	native	native
ivec4(int)	constructor	servers/rendering/shader_language.cpp:2458	#1823			ivec4	(int)	native	native
ivec4(int,int,int,int)	constructor	servers/rendering/shader_language.cpp:2459	#1823			ivec4	(int,int,int,int)	native	native
ivec4(int,ivec2,int)	constructor	servers/rendering/shader_language.cpp:2460	#1823			ivec4	(int,ivec2,int)	native	native
ivec4(ivec2,int,int)	constructor	servers/rendering/shader_language.cpp:2461	#1823			ivec4	(ivec2,int,int)	native	native
ivec4(int,int,ivec2)	constructor	servers/rendering/shader_language.cpp:2462	#1823			ivec4	(int,int,ivec2)	native	native
ivec4(int,ivec3)	constructor	servers/rendering/shader_language.cpp:2463	#1823			ivec4	(int,ivec3)	native	native
ivec4(ivec3,int)	constructor	servers/rendering/shader_language.cpp:2464	#1823			ivec4	(ivec3,int)	native	native
ivec4(ivec2,ivec2)	constructor	servers/rendering/shader_language.cpp:2465	#1823			ivec4	(ivec2,ivec2)	native	native
uvec2(uint)	constructor	servers/rendering/shader_language.cpp:2467	#1823			uvec2	(uint)	native	native
uvec2(uint,uint)	constructor	servers/rendering/shader_language.cpp:2468	#1823			uvec2	(uint,uint)	native	native
uvec3(uint)	constructor	servers/rendering/shader_language.cpp:2469	#1823			uvec3	(uint)	native	native
uvec3(uint,uint,uint)	constructor	servers/rendering/shader_language.cpp:2470	#1823			uvec3	(uint,uint,uint)	native	native
uvec3(uvec2,uint)	constructor	servers/rendering/shader_language.cpp:2471	#1823			uvec3	(uvec2,uint)	native	native
uvec3(uint,uvec2)	constructor	servers/rendering/shader_language.cpp:2472	#1823			uvec3	(uint,uvec2)	native	native
uvec4(uint)	constructor	servers/rendering/shader_language.cpp:2473	#1823			uvec4	(uint)	native	native
uvec4(uint,uint,uint,uint)	constructor	servers/rendering/shader_language.cpp:2474	#1823			uvec4	(uint,uint,uint,uint)	native	native
uvec4(uint,uvec2,uint)	constructor	servers/rendering/shader_language.cpp:2475	#1823			uvec4	(uint,uvec2,uint)	native	native
uvec4(uvec2,uint,uint)	constructor	servers/rendering/shader_language.cpp:2476	#1823			uvec4	(uvec2,uint,uint)	native	native
uvec4(uint,uint,uvec2)	constructor	servers/rendering/shader_language.cpp:2477	#1823			uvec4	(uint,uint,uvec2)	native	native
uvec4(uint,uvec3)	constructor	servers/rendering/shader_language.cpp:2478	#1823			uvec4	(uint,uvec3)	native	native
uvec4(uvec3,uint)	constructor	servers/rendering/shader_language.cpp:2479	#1823			uvec4	(uvec3,uint)	native	native
uvec4(uvec2,uvec2)	constructor	servers/rendering/shader_language.cpp:2480	#1823			uvec4	(uvec2,uvec2)	native	native
mat2(vec2,vec2)	constructor	servers/rendering/shader_language.cpp:2482	#1823			mat2	(vec2,vec2)	native	native
mat3(vec3,vec3,vec3)	constructor	servers/rendering/shader_language.cpp:2483	#1823			mat3	(vec3,vec3,vec3)	native	native
mat4(vec4,vec4,vec4,vec4)	constructor	servers/rendering/shader_language.cpp:2484	#1823			mat4	(vec4,vec4,vec4,vec4)	native	native
mat2(float)	constructor	servers/rendering/shader_language.cpp:2486	#1823			mat2	(float)	lowered: diagonal of columns	lowered: diagonal of columns
mat3(float)	constructor	servers/rendering/shader_language.cpp:2487	#1823			mat3	(float)	lowered: diagonal of columns	lowered: diagonal of columns
mat4(float)	constructor	servers/rendering/shader_language.cpp:2488	#1823			mat4	(float)	lowered: diagonal of columns	lowered: diagonal of columns
int(bool)	function	servers/rendering/shader_language.cpp:2492	#1823			int	(bool)	native	native
int(int)	function	servers/rendering/shader_language.cpp:2493	#1823			int	(int)	native	native
int(uint)	function	servers/rendering/shader_language.cpp:2494	#1823			int	(uint)	native	native
int(float)	function	servers/rendering/shader_language.cpp:2495	#1823			int	(float)	native	native
float(bool)	function	servers/rendering/shader_language.cpp:2497	#1823			float	(bool)	native	native
float(int)	function	servers/rendering/shader_language.cpp:2498	#1823			float	(int)	native	native
float(uint)	function	servers/rendering/shader_language.cpp:2499	#1823			float	(uint)	native	native
float(float)	function	servers/rendering/shader_language.cpp:2500	#1823			float	(float)	native	native
uint(bool)	function	servers/rendering/shader_language.cpp:2502	#1823			uint	(bool)	native	native
uint(int)	function	servers/rendering/shader_language.cpp:2503	#1823			uint	(int)	native	native
uint(uint)	function	servers/rendering/shader_language.cpp:2504	#1823			uint	(uint)	native	native
uint(float)	function	servers/rendering/shader_language.cpp:2505	#1823			uint	(float)	native	native
bool(bool)	function	servers/rendering/shader_language.cpp:2507	#1823			bool	(bool)	native	native
bool(int)	function	servers/rendering/shader_language.cpp:2508	#1823			bool	(int)	native	native
bool(uint)	function	servers/rendering/shader_language.cpp:2509	#1823			bool	(uint)	native	native
bool(float)	function	servers/rendering/shader_language.cpp:2510	#1823			bool	(float)	native	native
ivec2(bvec2)	function	servers/rendering/shader_language.cpp:2514	#1826			ivec2	(bvec2)	native	native
ivec2(ivec2)	function	servers/rendering/shader_language.cpp:2515	#1826			ivec2	(ivec2)	native	native
ivec2(uvec2)	function	servers/rendering/shader_language.cpp:2516	#1826			ivec2	(uvec2)	native	native
ivec2(vec2)	function	servers/rendering/shader_language.cpp:2517	#1826			ivec2	(vec2)	native	native
vec2(bvec2)	function	servers/rendering/shader_language.cpp:2519	#1826			vec2	(bvec2)	native	native
vec2(ivec2)	function	servers/rendering/shader_language.cpp:2520	#1826			vec2	(ivec2)	native	native
vec2(uvec2)	function	servers/rendering/shader_language.cpp:2521	#1826			vec2	(uvec2)	native	native
vec2(vec2)	function	servers/rendering/shader_language.cpp:2522	#1826			vec2	(vec2)	native	native
uvec2(bvec2)	function	servers/rendering/shader_language.cpp:2524	#1826			uvec2	(bvec2)	native	native
uvec2(ivec2)	function	servers/rendering/shader_language.cpp:2525	#1826			uvec2	(ivec2)	native	native
uvec2(uvec2)	function	servers/rendering/shader_language.cpp:2526	#1826			uvec2	(uvec2)	native	native
uvec2(vec2)	function	servers/rendering/shader_language.cpp:2527	#1826			uvec2	(vec2)	native	native
bvec2(bvec2)	function	servers/rendering/shader_language.cpp:2529	#1826			bvec2	(bvec2)	native	native
bvec2(ivec2)	function	servers/rendering/shader_language.cpp:2530	#1826			bvec2	(ivec2)	native	native
bvec2(uvec2)	function	servers/rendering/shader_language.cpp:2531	#1826			bvec2	(uvec2)	native	native
bvec2(vec2)	function	servers/rendering/shader_language.cpp:2532	#1826			bvec2	(vec2)	native	native
ivec3(bvec3)	function	servers/rendering/shader_language.cpp:2534	#1826			ivec3	(bvec3)	native	native
ivec3(ivec3)	function	servers/rendering/shader_language.cpp:2535	#1826			ivec3	(ivec3)	native	native
ivec3(uvec3)	function	servers/rendering/shader_language.cpp:2536	#1826			ivec3	(uvec3)	native	native
ivec3(vec3)	function	servers/rendering/shader_language.cpp:2537	#1826			ivec3	(vec3)	native	native
vec3(bvec3)	function	servers/rendering/shader_language.cpp:2539	#1826			vec3	(bvec3)	native	native
vec3(ivec3)	function	servers/rendering/shader_language.cpp:2540	#1826			vec3	(ivec3)	native	native
vec3(uvec3)	function	servers/rendering/shader_language.cpp:2541	#1826			vec3	(uvec3)	native	native
vec3(vec3)	function	servers/rendering/shader_language.cpp:2542	#1826			vec3	(vec3)	native	native
uvec3(bvec3)	function	servers/rendering/shader_language.cpp:2544	#1826			uvec3	(bvec3)	native	native
uvec3(ivec3)	function	servers/rendering/shader_language.cpp:2545	#1826			uvec3	(ivec3)	native	native
uvec3(uvec3)	function	servers/rendering/shader_language.cpp:2546	#1826			uvec3	(uvec3)	native	native
uvec3(vec3)	function	servers/rendering/shader_language.cpp:2547	#1826			uvec3	(vec3)	native	native
bvec3(bvec3)	function	servers/rendering/shader_language.cpp:2549	#1826			bvec3	(bvec3)	native	native
bvec3(ivec3)	function	servers/rendering/shader_language.cpp:2550	#1826			bvec3	(ivec3)	native	native
bvec3(uvec3)	function	servers/rendering/shader_language.cpp:2551	#1826			bvec3	(uvec3)	native	native
bvec3(vec3)	function	servers/rendering/shader_language.cpp:2552	#1826			bvec3	(vec3)	native	native
ivec4(bvec4)	function	servers/rendering/shader_language.cpp:2554	#1826			ivec4	(bvec4)	native	native
ivec4(ivec4)	function	servers/rendering/shader_language.cpp:2555	#1826			ivec4	(ivec4)	native	native
ivec4(uvec4)	function	servers/rendering/shader_language.cpp:2556	#1826			ivec4	(uvec4)	native	native
ivec4(vec4)	function	servers/rendering/shader_language.cpp:2557	#1826			ivec4	(vec4)	native	native
vec4(bvec4)	function	servers/rendering/shader_language.cpp:2559	#1826			vec4	(bvec4)	native	native
vec4(ivec4)	function	servers/rendering/shader_language.cpp:2560	#1826			vec4	(ivec4)	native	native
vec4(uvec4)	function	servers/rendering/shader_language.cpp:2561	#1826			vec4	(uvec4)	native	native
vec4(vec4)	function	servers/rendering/shader_language.cpp:2562	#1826			vec4	(vec4)	native	native
uvec4(bvec4)	function	servers/rendering/shader_language.cpp:2564	#1826			uvec4	(bvec4)	native	native
uvec4(ivec4)	function	servers/rendering/shader_language.cpp:2565	#1826			uvec4	(ivec4)	native	native
uvec4(uvec4)	function	servers/rendering/shader_language.cpp:2566	#1826			uvec4	(uvec4)	native	native
uvec4(vec4)	function	servers/rendering/shader_language.cpp:2567	#1826			uvec4	(vec4)	native	native
bvec4(bvec4)	function	servers/rendering/shader_language.cpp:2569	#1826			bvec4	(bvec4)	native	native
bvec4(ivec4)	function	servers/rendering/shader_language.cpp:2570	#1826			bvec4	(ivec4)	native	native
bvec4(uvec4)	function	servers/rendering/shader_language.cpp:2571	#1826			bvec4	(uvec4)	native	native
bvec4(vec4)	function	servers/rendering/shader_language.cpp:2572	#1826			bvec4	(vec4)	native	native
mat2(mat3)	function	servers/rendering/shader_language.cpp:2576	#1826			mat2	(mat3)	native	native
mat2(mat4)	function	servers/rendering/shader_language.cpp:2577	#1826			mat2	(mat4)	native	native
mat3(mat2)	function	servers/rendering/shader_language.cpp:2578	#1826			mat3	(mat2)	native	native
mat3(mat4)	function	servers/rendering/shader_language.cpp:2579	#1826			mat3	(mat4)	native	native
mat4(mat2)	function	servers/rendering/shader_language.cpp:2580	#1826			mat4	(mat2)	native	native
mat4(mat3)	function	servers/rendering/shader_language.cpp:2581	#1826			mat4	(mat3)	native	native
radians(float)	function	servers/rendering/shader_language.cpp:2586	#1826			float	(float)	native	native
radians(vec2)	function	servers/rendering/shader_language.cpp:2587	#1826			vec2	(vec2)	native	native
radians(vec3)	function	servers/rendering/shader_language.cpp:2588	#1826			vec3	(vec3)	native	native
radians(vec4)	function	servers/rendering/shader_language.cpp:2589	#1826			vec4	(vec4)	native	native
degrees(float)	function	servers/rendering/shader_language.cpp:2593	#1826			float	(float)	native	native
degrees(vec2)	function	servers/rendering/shader_language.cpp:2594	#1826			vec2	(vec2)	native	native
degrees(vec3)	function	servers/rendering/shader_language.cpp:2595	#1826			vec3	(vec3)	native	native
degrees(vec4)	function	servers/rendering/shader_language.cpp:2596	#1826			vec4	(vec4)	native	native
sin(float)	function	servers/rendering/shader_language.cpp:2600	#1826			float	(float)	native	native
sin(vec2)	function	servers/rendering/shader_language.cpp:2601	#1826			vec2	(vec2)	native	native
sin(vec3)	function	servers/rendering/shader_language.cpp:2602	#1826			vec3	(vec3)	native	native
sin(vec4)	function	servers/rendering/shader_language.cpp:2603	#1826			vec4	(vec4)	native	native
cos(float)	function	servers/rendering/shader_language.cpp:2607	#1826			float	(float)	native	native
cos(vec2)	function	servers/rendering/shader_language.cpp:2608	#1826			vec2	(vec2)	native	native
cos(vec3)	function	servers/rendering/shader_language.cpp:2609	#1826			vec3	(vec3)	native	native
cos(vec4)	function	servers/rendering/shader_language.cpp:2610	#1826			vec4	(vec4)	native	native
tan(float)	function	servers/rendering/shader_language.cpp:2614	#1826			float	(float)	native	native
tan(vec2)	function	servers/rendering/shader_language.cpp:2615	#1826			vec2	(vec2)	native	native
tan(vec3)	function	servers/rendering/shader_language.cpp:2616	#1826			vec3	(vec3)	native	native
tan(vec4)	function	servers/rendering/shader_language.cpp:2617	#1826			vec4	(vec4)	native	native
asin(float)	function	servers/rendering/shader_language.cpp:2621	#1826			float	(float)	native	native
asin(vec2)	function	servers/rendering/shader_language.cpp:2622	#1826			vec2	(vec2)	native	native
asin(vec3)	function	servers/rendering/shader_language.cpp:2623	#1826			vec3	(vec3)	native	native
asin(vec4)	function	servers/rendering/shader_language.cpp:2624	#1826			vec4	(vec4)	native	native
acos(float)	function	servers/rendering/shader_language.cpp:2628	#1826			float	(float)	native	native
acos(vec2)	function	servers/rendering/shader_language.cpp:2629	#1826			vec2	(vec2)	native	native
acos(vec3)	function	servers/rendering/shader_language.cpp:2630	#1826			vec3	(vec3)	native	native
acos(vec4)	function	servers/rendering/shader_language.cpp:2631	#1826			vec4	(vec4)	native	native
atan(float)	function	servers/rendering/shader_language.cpp:2635	#1826			float	(float)	native	native
atan(vec2)	function	servers/rendering/shader_language.cpp:2636	#1826			vec2	(vec2)	native	native
atan(vec3)	function	servers/rendering/shader_language.cpp:2637	#1826			vec3	(vec3)	native	native
atan(vec4)	function	servers/rendering/shader_language.cpp:2638	#1826			vec4	(vec4)	native	native
atan(float,float)	function	servers/rendering/shader_language.cpp:2639	#1826			float	(float,float)	native	native
atan(vec2,vec2)	function	servers/rendering/shader_language.cpp:2640	#1826			vec2	(vec2,vec2)	native	native
atan(vec3,vec3)	function	servers/rendering/shader_language.cpp:2641	#1826			vec3	(vec3,vec3)	native	native
atan(vec4,vec4)	function	servers/rendering/shader_language.cpp:2642	#1826			vec4	(vec4,vec4)	native	native
sinh(float)	function	servers/rendering/shader_language.cpp:2646	#1826			float	(float)	native	native
sinh(vec2)	function	servers/rendering/shader_language.cpp:2647	#1826			vec2	(vec2)	native	native
sinh(vec3)	function	servers/rendering/shader_language.cpp:2648	#1826			vec3	(vec3)	native	native
sinh(vec4)	function	servers/rendering/shader_language.cpp:2649	#1826			vec4	(vec4)	native	native
cosh(float)	function	servers/rendering/shader_language.cpp:2653	#1826			float	(float)	native	native
cosh(vec2)	function	servers/rendering/shader_language.cpp:2654	#1826			vec2	(vec2)	native	native
cosh(vec3)	function	servers/rendering/shader_language.cpp:2655	#1826			vec3	(vec3)	native	native
cosh(vec4)	function	servers/rendering/shader_language.cpp:2656	#1826			vec4	(vec4)	native	native
tanh(float)	function	servers/rendering/shader_language.cpp:2660	#1826			float	(float)	native	native
tanh(vec2)	function	servers/rendering/shader_language.cpp:2661	#1826			vec2	(vec2)	native	native
tanh(vec3)	function	servers/rendering/shader_language.cpp:2662	#1826			vec3	(vec3)	native	native
tanh(vec4)	function	servers/rendering/shader_language.cpp:2663	#1826			vec4	(vec4)	native	native
asinh(float)	function	servers/rendering/shader_language.cpp:2667	#1826			float	(float)	native	native
asinh(vec2)	function	servers/rendering/shader_language.cpp:2668	#1826			vec2	(vec2)	native	native
asinh(vec3)	function	servers/rendering/shader_language.cpp:2669	#1826			vec3	(vec3)	native	native
asinh(vec4)	function	servers/rendering/shader_language.cpp:2670	#1826			vec4	(vec4)	native	native
acosh(float)	function	servers/rendering/shader_language.cpp:2674	#1826			float	(float)	native	native
acosh(vec2)	function	servers/rendering/shader_language.cpp:2675	#1826			vec2	(vec2)	native	native
acosh(vec3)	function	servers/rendering/shader_language.cpp:2676	#1826			vec3	(vec3)	native	native
acosh(vec4)	function	servers/rendering/shader_language.cpp:2677	#1826			vec4	(vec4)	native	native
atanh(float)	function	servers/rendering/shader_language.cpp:2681	#1826			float	(float)	native	native
atanh(vec2)	function	servers/rendering/shader_language.cpp:2682	#1826			vec2	(vec2)	native	native
atanh(vec3)	function	servers/rendering/shader_language.cpp:2683	#1826			vec3	(vec3)	native	native
atanh(vec4)	function	servers/rendering/shader_language.cpp:2684	#1826			vec4	(vec4)	native	native
pow(float,float)	function	servers/rendering/shader_language.cpp:2689	#1826			float	(float,float)	native	native
pow(vec2,vec2)	function	servers/rendering/shader_language.cpp:2690	#1826			vec2	(vec2,vec2)	native	native
pow(vec3,vec3)	function	servers/rendering/shader_language.cpp:2691	#1826			vec3	(vec3,vec3)	native	native
pow(vec4,vec4)	function	servers/rendering/shader_language.cpp:2692	#1826			vec4	(vec4,vec4)	native	native
exp(float)	function	servers/rendering/shader_language.cpp:2696	#1826			float	(float)	native	native
exp(vec2)	function	servers/rendering/shader_language.cpp:2697	#1826			vec2	(vec2)	native	native
exp(vec3)	function	servers/rendering/shader_language.cpp:2698	#1826			vec3	(vec3)	native	native
exp(vec4)	function	servers/rendering/shader_language.cpp:2699	#1826			vec4	(vec4)	native	native
log(float)	function	servers/rendering/shader_language.cpp:2703	#1826			float	(float)	native	native
log(vec2)	function	servers/rendering/shader_language.cpp:2704	#1826			vec2	(vec2)	native	native
log(vec3)	function	servers/rendering/shader_language.cpp:2705	#1826			vec3	(vec3)	native	native
log(vec4)	function	servers/rendering/shader_language.cpp:2706	#1826			vec4	(vec4)	native	native
exp2(float)	function	servers/rendering/shader_language.cpp:2710	#1826			float	(float)	native	native
exp2(vec2)	function	servers/rendering/shader_language.cpp:2711	#1826			vec2	(vec2)	native	native
exp2(vec3)	function	servers/rendering/shader_language.cpp:2712	#1826			vec3	(vec3)	native	native
exp2(vec4)	function	servers/rendering/shader_language.cpp:2713	#1826			vec4	(vec4)	native	native
log2(float)	function	servers/rendering/shader_language.cpp:2717	#1826			float	(float)	native	native
log2(vec2)	function	servers/rendering/shader_language.cpp:2718	#1826			vec2	(vec2)	native	native
log2(vec3)	function	servers/rendering/shader_language.cpp:2719	#1826			vec3	(vec3)	native	native
log2(vec4)	function	servers/rendering/shader_language.cpp:2720	#1826			vec4	(vec4)	native	native
sqrt(float)	function	servers/rendering/shader_language.cpp:2724	#1826			float	(float)	native	native
sqrt(vec2)	function	servers/rendering/shader_language.cpp:2725	#1826			vec2	(vec2)	native	native
sqrt(vec3)	function	servers/rendering/shader_language.cpp:2726	#1826			vec3	(vec3)	native	native
sqrt(vec4)	function	servers/rendering/shader_language.cpp:2727	#1826			vec4	(vec4)	native	native
inversesqrt(float)	function	servers/rendering/shader_language.cpp:2731	#1826			float	(float)	native	native
inversesqrt(vec2)	function	servers/rendering/shader_language.cpp:2732	#1826			vec2	(vec2)	native	native
inversesqrt(vec3)	function	servers/rendering/shader_language.cpp:2733	#1826			vec3	(vec3)	native	native
inversesqrt(vec4)	function	servers/rendering/shader_language.cpp:2734	#1826			vec4	(vec4)	native	native
abs(float)	function	servers/rendering/shader_language.cpp:2739	#1826			float	(float)	native	native
abs(vec2)	function	servers/rendering/shader_language.cpp:2740	#1826			vec2	(vec2)	native	native
abs(vec3)	function	servers/rendering/shader_language.cpp:2741	#1826			vec3	(vec3)	native	native
abs(vec4)	function	servers/rendering/shader_language.cpp:2742	#1826			vec4	(vec4)	native	native
abs(int)	function	servers/rendering/shader_language.cpp:2744	#1826			int	(int)	native	native
abs(ivec2)	function	servers/rendering/shader_language.cpp:2745	#1826			ivec2	(ivec2)	native	native
abs(ivec3)	function	servers/rendering/shader_language.cpp:2746	#1826			ivec3	(ivec3)	native	native
abs(ivec4)	function	servers/rendering/shader_language.cpp:2747	#1826			ivec4	(ivec4)	native	native
sign(float)	function	servers/rendering/shader_language.cpp:2751	#1826			float	(float)	native	native
sign(vec2)	function	servers/rendering/shader_language.cpp:2752	#1826			vec2	(vec2)	native	native
sign(vec3)	function	servers/rendering/shader_language.cpp:2753	#1826			vec3	(vec3)	native	native
sign(vec4)	function	servers/rendering/shader_language.cpp:2754	#1826			vec4	(vec4)	native	native
sign(int)	function	servers/rendering/shader_language.cpp:2756	#1826			int	(int)	native	native
sign(ivec2)	function	servers/rendering/shader_language.cpp:2757	#1826			ivec2	(ivec2)	native	native
sign(ivec3)	function	servers/rendering/shader_language.cpp:2758	#1826			ivec3	(ivec3)	native	native
sign(ivec4)	function	servers/rendering/shader_language.cpp:2759	#1826			ivec4	(ivec4)	native	native
floor(float)	function	servers/rendering/shader_language.cpp:2763	#1826			float	(float)	native	native
floor(vec2)	function	servers/rendering/shader_language.cpp:2764	#1826			vec2	(vec2)	native	native
floor(vec3)	function	servers/rendering/shader_language.cpp:2765	#1826			vec3	(vec3)	native	native
floor(vec4)	function	servers/rendering/shader_language.cpp:2766	#1826			vec4	(vec4)	native	native
trunc(float)	function	servers/rendering/shader_language.cpp:2770	#1826			float	(float)	native	native
trunc(vec2)	function	servers/rendering/shader_language.cpp:2771	#1826			vec2	(vec2)	native	native
trunc(vec3)	function	servers/rendering/shader_language.cpp:2772	#1826			vec3	(vec3)	native	native
trunc(vec4)	function	servers/rendering/shader_language.cpp:2773	#1826			vec4	(vec4)	native	native
round(float)	function	servers/rendering/shader_language.cpp:2777	#1826			float	(float)	native	native
round(vec2)	function	servers/rendering/shader_language.cpp:2778	#1826			vec2	(vec2)	native	native
round(vec3)	function	servers/rendering/shader_language.cpp:2779	#1826			vec3	(vec3)	native	native
round(vec4)	function	servers/rendering/shader_language.cpp:2780	#1826			vec4	(vec4)	native	native
roundEven(float)	function	servers/rendering/shader_language.cpp:2784	#1826			float	(float)	lowered: floor(x) + mod(floor(x), 2) at a half	lowered: floor(x) + mod(floor(x), 2) at a half
roundEven(vec2)	function	servers/rendering/shader_language.cpp:2785	#1826			vec2	(vec2)	lowered: floor(x) + mod(floor(x), 2) at a half	lowered: floor(x) + mod(floor(x), 2) at a half
roundEven(vec3)	function	servers/rendering/shader_language.cpp:2786	#1826			vec3	(vec3)	lowered: floor(x) + mod(floor(x), 2) at a half	lowered: floor(x) + mod(floor(x), 2) at a half
roundEven(vec4)	function	servers/rendering/shader_language.cpp:2787	#1826			vec4	(vec4)	lowered: floor(x) + mod(floor(x), 2) at a half	lowered: floor(x) + mod(floor(x), 2) at a half
ceil(float)	function	servers/rendering/shader_language.cpp:2791	#1826			float	(float)	native	native
ceil(vec2)	function	servers/rendering/shader_language.cpp:2792	#1826			vec2	(vec2)	native	native
ceil(vec3)	function	servers/rendering/shader_language.cpp:2793	#1826			vec3	(vec3)	native	native
ceil(vec4)	function	servers/rendering/shader_language.cpp:2794	#1826			vec4	(vec4)	native	native
fract(float)	function	servers/rendering/shader_language.cpp:2798	#1826			float	(float)	native	native
fract(vec2)	function	servers/rendering/shader_language.cpp:2799	#1826			vec2	(vec2)	native	native
fract(vec3)	function	servers/rendering/shader_language.cpp:2800	#1826			vec3	(vec3)	native	native
fract(vec4)	function	servers/rendering/shader_language.cpp:2801	#1826			vec4	(vec4)	native	native
mod(float,float)	function	servers/rendering/shader_language.cpp:2805	#1826			float	(float,float)	native	native
mod(vec2,vec2)	function	servers/rendering/shader_language.cpp:2806	#1826			vec2	(vec2,vec2)	native	native
mod(vec2,float)	function	servers/rendering/shader_language.cpp:2807	#1826			vec2	(vec2,float)	native	native
mod(vec3,vec3)	function	servers/rendering/shader_language.cpp:2808	#1826			vec3	(vec3,vec3)	native	native
mod(vec3,float)	function	servers/rendering/shader_language.cpp:2809	#1826			vec3	(vec3,float)	native	native
mod(vec4,vec4)	function	servers/rendering/shader_language.cpp:2810	#1826			vec4	(vec4,vec4)	native	native
mod(vec4,float)	function	servers/rendering/shader_language.cpp:2811	#1826			vec4	(vec4,float)	native	native
modf(float,float)	function	servers/rendering/shader_language.cpp:2815	#1826			float	(float,float)	lowered: trunc(x) and x - trunc(x)	lowered: trunc(x) and x - trunc(x)
modf(vec2,vec2)	function	servers/rendering/shader_language.cpp:2816	#1826			vec2	(vec2,vec2)	lowered: trunc(x) and x - trunc(x)	lowered: trunc(x) and x - trunc(x)
modf(vec3,vec3)	function	servers/rendering/shader_language.cpp:2817	#1826			vec3	(vec3,vec3)	lowered: trunc(x) and x - trunc(x)	lowered: trunc(x) and x - trunc(x)
modf(vec4,vec4)	function	servers/rendering/shader_language.cpp:2818	#1826			vec4	(vec4,vec4)	lowered: trunc(x) and x - trunc(x)	lowered: trunc(x) and x - trunc(x)
min(float,float)	function	servers/rendering/shader_language.cpp:2822	#1826			float	(float,float)	native	native
min(vec2,vec2)	function	servers/rendering/shader_language.cpp:2823	#1826			vec2	(vec2,vec2)	native	native
min(vec2,float)	function	servers/rendering/shader_language.cpp:2824	#1826			vec2	(vec2,float)	native	native
min(vec3,vec3)	function	servers/rendering/shader_language.cpp:2825	#1826			vec3	(vec3,vec3)	native	native
min(vec3,float)	function	servers/rendering/shader_language.cpp:2826	#1826			vec3	(vec3,float)	native	native
min(vec4,vec4)	function	servers/rendering/shader_language.cpp:2827	#1826			vec4	(vec4,vec4)	native	native
min(vec4,float)	function	servers/rendering/shader_language.cpp:2828	#1826			vec4	(vec4,float)	native	native
min(int,int)	function	servers/rendering/shader_language.cpp:2830	#1826			int	(int,int)	native	native
min(ivec2,ivec2)	function	servers/rendering/shader_language.cpp:2831	#1826			ivec2	(ivec2,ivec2)	native	native
min(ivec2,int)	function	servers/rendering/shader_language.cpp:2832	#1826			ivec2	(ivec2,int)	native	native
min(ivec3,ivec3)	function	servers/rendering/shader_language.cpp:2833	#1826			ivec3	(ivec3,ivec3)	native	native
min(ivec3,int)	function	servers/rendering/shader_language.cpp:2834	#1826			ivec3	(ivec3,int)	native	native
min(ivec4,ivec4)	function	servers/rendering/shader_language.cpp:2835	#1826			ivec4	(ivec4,ivec4)	native	native
min(ivec4,int)	function	servers/rendering/shader_language.cpp:2836	#1826			ivec4	(ivec4,int)	native	native
min(uint,uint)	function	servers/rendering/shader_language.cpp:2838	#1826			uint	(uint,uint)	native	native
min(uvec2,uvec2)	function	servers/rendering/shader_language.cpp:2839	#1826			uvec2	(uvec2,uvec2)	native	native
min(uvec2,uint)	function	servers/rendering/shader_language.cpp:2840	#1826			uvec2	(uvec2,uint)	native	native
min(uvec3,uvec3)	function	servers/rendering/shader_language.cpp:2841	#1826			uvec3	(uvec3,uvec3)	native	native
min(uvec3,uint)	function	servers/rendering/shader_language.cpp:2842	#1826			uvec3	(uvec3,uint)	native	native
min(uvec4,uvec4)	function	servers/rendering/shader_language.cpp:2843	#1826			uvec4	(uvec4,uvec4)	native	native
min(uvec4,uint)	function	servers/rendering/shader_language.cpp:2844	#1826			uvec4	(uvec4,uint)	native	native
max(float,float)	function	servers/rendering/shader_language.cpp:2848	#1826			float	(float,float)	native	native
max(vec2,vec2)	function	servers/rendering/shader_language.cpp:2849	#1826			vec2	(vec2,vec2)	native	native
max(vec2,float)	function	servers/rendering/shader_language.cpp:2850	#1826			vec2	(vec2,float)	native	native
max(vec3,vec3)	function	servers/rendering/shader_language.cpp:2851	#1826			vec3	(vec3,vec3)	native	native
max(vec3,float)	function	servers/rendering/shader_language.cpp:2852	#1826			vec3	(vec3,float)	native	native
max(vec4,vec4)	function	servers/rendering/shader_language.cpp:2853	#1826			vec4	(vec4,vec4)	native	native
max(vec4,float)	function	servers/rendering/shader_language.cpp:2854	#1826			vec4	(vec4,float)	native	native
max(int,int)	function	servers/rendering/shader_language.cpp:2856	#1826			int	(int,int)	native	native
max(ivec2,ivec2)	function	servers/rendering/shader_language.cpp:2857	#1826			ivec2	(ivec2,ivec2)	native	native
max(ivec2,int)	function	servers/rendering/shader_language.cpp:2858	#1826			ivec2	(ivec2,int)	native	native
max(ivec3,ivec3)	function	servers/rendering/shader_language.cpp:2859	#1826			ivec3	(ivec3,ivec3)	native	native
max(ivec3,int)	function	servers/rendering/shader_language.cpp:2860	#1826			ivec3	(ivec3,int)	native	native
max(ivec4,ivec4)	function	servers/rendering/shader_language.cpp:2861	#1826			ivec4	(ivec4,ivec4)	native	native
max(ivec4,int)	function	servers/rendering/shader_language.cpp:2862	#1826			ivec4	(ivec4,int)	native	native
max(uint,uint)	function	servers/rendering/shader_language.cpp:2864	#1826			uint	(uint,uint)	native	native
max(uvec2,uvec2)	function	servers/rendering/shader_language.cpp:2865	#1826			uvec2	(uvec2,uvec2)	native	native
max(uvec2,uint)	function	servers/rendering/shader_language.cpp:2866	#1826			uvec2	(uvec2,uint)	native	native
max(uvec3,uvec3)	function	servers/rendering/shader_language.cpp:2867	#1826			uvec3	(uvec3,uvec3)	native	native
max(uvec3,uint)	function	servers/rendering/shader_language.cpp:2868	#1826			uvec3	(uvec3,uint)	native	native
max(uvec4,uvec4)	function	servers/rendering/shader_language.cpp:2869	#1826			uvec4	(uvec4,uvec4)	native	native
max(uvec4,uint)	function	servers/rendering/shader_language.cpp:2870	#1826			uvec4	(uvec4,uint)	native	native
clamp(float,float,float)	function	servers/rendering/shader_language.cpp:2874	#1826			float	(float,float,float)	native	native
clamp(vec2,vec2,vec2)	function	servers/rendering/shader_language.cpp:2875	#1826			vec2	(vec2,vec2,vec2)	native	native
clamp(vec3,vec3,vec3)	function	servers/rendering/shader_language.cpp:2876	#1826			vec3	(vec3,vec3,vec3)	native	native
clamp(vec4,vec4,vec4)	function	servers/rendering/shader_language.cpp:2877	#1826			vec4	(vec4,vec4,vec4)	native	native
clamp(vec2,float,float)	function	servers/rendering/shader_language.cpp:2878	#1826			vec2	(vec2,float,float)	native	native
clamp(vec3,float,float)	function	servers/rendering/shader_language.cpp:2879	#1826			vec3	(vec3,float,float)	native	native
clamp(vec4,float,float)	function	servers/rendering/shader_language.cpp:2880	#1826			vec4	(vec4,float,float)	native	native
clamp(int,int,int)	function	servers/rendering/shader_language.cpp:2882	#1826			int	(int,int,int)	native	native
clamp(ivec2,ivec2,ivec2)	function	servers/rendering/shader_language.cpp:2883	#1826			ivec2	(ivec2,ivec2,ivec2)	native	native
clamp(ivec3,ivec3,ivec3)	function	servers/rendering/shader_language.cpp:2884	#1826			ivec3	(ivec3,ivec3,ivec3)	native	native
clamp(ivec4,ivec4,ivec4)	function	servers/rendering/shader_language.cpp:2885	#1826			ivec4	(ivec4,ivec4,ivec4)	native	native
clamp(ivec2,int,int)	function	servers/rendering/shader_language.cpp:2886	#1826			ivec2	(ivec2,int,int)	native	native
clamp(ivec3,int,int)	function	servers/rendering/shader_language.cpp:2887	#1826			ivec3	(ivec3,int,int)	native	native
clamp(ivec4,int,int)	function	servers/rendering/shader_language.cpp:2888	#1826			ivec4	(ivec4,int,int)	native	native
clamp(uint,uint,uint)	function	servers/rendering/shader_language.cpp:2890	#1826			uint	(uint,uint,uint)	native	native
clamp(uvec2,uvec2,uvec2)	function	servers/rendering/shader_language.cpp:2891	#1826			uvec2	(uvec2,uvec2,uvec2)	native	native
clamp(uvec3,uvec3,uvec3)	function	servers/rendering/shader_language.cpp:2892	#1826			uvec3	(uvec3,uvec3,uvec3)	native	native
clamp(uvec4,uvec4,uvec4)	function	servers/rendering/shader_language.cpp:2893	#1826			uvec4	(uvec4,uvec4,uvec4)	native	native
clamp(uvec2,uint,uint)	function	servers/rendering/shader_language.cpp:2894	#1826			uvec2	(uvec2,uint,uint)	native	native
clamp(uvec3,uint,uint)	function	servers/rendering/shader_language.cpp:2895	#1826			uvec3	(uvec3,uint,uint)	native	native
clamp(uvec4,uint,uint)	function	servers/rendering/shader_language.cpp:2896	#1826			uvec4	(uvec4,uint,uint)	native	native
mix(float,float,float)	function	servers/rendering/shader_language.cpp:2900	#1826			float	(float,float,float)	native	native
mix(vec2,vec2,float)	function	servers/rendering/shader_language.cpp:2901	#1826			vec2	(vec2,vec2,float)	native	native
mix(vec2,vec2,bvec2)	function	servers/rendering/shader_language.cpp:2902	#1826			vec2	(vec2,vec2,bvec2)	lowered: select by lane	lowered: select by lane
mix(vec2,vec2,vec2)	function	servers/rendering/shader_language.cpp:2903	#1826			vec2	(vec2,vec2,vec2)	native	native
mix(vec3,vec3,float)	function	servers/rendering/shader_language.cpp:2904	#1826			vec3	(vec3,vec3,float)	native	native
mix(vec3,vec3,bvec3)	function	servers/rendering/shader_language.cpp:2905	#1826			vec3	(vec3,vec3,bvec3)	lowered: select by lane	lowered: select by lane
mix(vec3,vec3,vec3)	function	servers/rendering/shader_language.cpp:2906	#1826			vec3	(vec3,vec3,vec3)	native	native
mix(vec4,vec4,float)	function	servers/rendering/shader_language.cpp:2907	#1826			vec4	(vec4,vec4,float)	native	native
mix(vec4,vec4,bvec4)	function	servers/rendering/shader_language.cpp:2908	#1826			vec4	(vec4,vec4,bvec4)	lowered: select by lane	lowered: select by lane
mix(vec4,vec4,vec4)	function	servers/rendering/shader_language.cpp:2909	#1826			vec4	(vec4,vec4,vec4)	native	native
step(float,float)	function	servers/rendering/shader_language.cpp:2913	#1826			float	(float,float)	native	native
step(vec2,vec2)	function	servers/rendering/shader_language.cpp:2914	#1826			vec2	(vec2,vec2)	native	native
step(vec3,vec3)	function	servers/rendering/shader_language.cpp:2915	#1826			vec3	(vec3,vec3)	native	native
step(vec4,vec4)	function	servers/rendering/shader_language.cpp:2916	#1826			vec4	(vec4,vec4)	native	native
step(float,vec2)	function	servers/rendering/shader_language.cpp:2917	#1826			vec2	(float,vec2)	native	native
step(float,vec3)	function	servers/rendering/shader_language.cpp:2918	#1826			vec3	(float,vec3)	native	native
step(float,vec4)	function	servers/rendering/shader_language.cpp:2919	#1826			vec4	(float,vec4)	native	native
smoothstep(float,float,float)	function	servers/rendering/shader_language.cpp:2923	#1826			float	(float,float,float)	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1
smoothstep(vec2,vec2,vec2)	function	servers/rendering/shader_language.cpp:2924	#1826			vec2	(vec2,vec2,vec2)	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1
smoothstep(vec3,vec3,vec3)	function	servers/rendering/shader_language.cpp:2925	#1826			vec3	(vec3,vec3,vec3)	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1
smoothstep(vec4,vec4,vec4)	function	servers/rendering/shader_language.cpp:2926	#1826			vec4	(vec4,vec4,vec4)	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1
smoothstep(float,float,vec2)	function	servers/rendering/shader_language.cpp:2927	#1826			vec2	(float,float,vec2)	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1
smoothstep(float,float,vec3)	function	servers/rendering/shader_language.cpp:2928	#1826			vec3	(float,float,vec3)	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1
smoothstep(float,float,vec4)	function	servers/rendering/shader_language.cpp:2929	#1826			vec4	(float,float,vec4)	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1	lowered: native call where the step is in (0, 1), else saturated as Vulkan does: NaN to 0, infinity to 1
isnan(float)	function	servers/rendering/shader_language.cpp:2933	#1826			bool	(float)	lowered: x != x	lowered: x != x
isnan(vec2)	function	servers/rendering/shader_language.cpp:2934	#1826			bvec2	(vec2)	lowered: x != x	lowered: x != x
isnan(vec3)	function	servers/rendering/shader_language.cpp:2935	#1826			bvec3	(vec3)	lowered: x != x	lowered: x != x
isnan(vec4)	function	servers/rendering/shader_language.cpp:2936	#1826			bvec4	(vec4)	lowered: x != x	lowered: x != x
isinf(float)	function	servers/rendering/shader_language.cpp:2940	#1826			bool	(float)	lowered: abs(x) == infinity	lowered: abs(x) == infinity
isinf(vec2)	function	servers/rendering/shader_language.cpp:2941	#1826			bvec2	(vec2)	lowered: abs(x) == infinity	lowered: abs(x) == infinity
isinf(vec3)	function	servers/rendering/shader_language.cpp:2942	#1826			bvec3	(vec3)	lowered: abs(x) == infinity	lowered: abs(x) == infinity
isinf(vec4)	function	servers/rendering/shader_language.cpp:2943	#1826			bvec4	(vec4)	lowered: abs(x) == infinity	lowered: abs(x) == infinity
floatBitsToInt(float)	function	servers/rendering/shader_language.cpp:2947	#1827			int	(float)	native	native
floatBitsToInt(vec2)	function	servers/rendering/shader_language.cpp:2948	#1827			ivec2	(vec2)	native	native
floatBitsToInt(vec3)	function	servers/rendering/shader_language.cpp:2949	#1827			ivec3	(vec3)	native	native
floatBitsToInt(vec4)	function	servers/rendering/shader_language.cpp:2950	#1827			ivec4	(vec4)	native	native
floatBitsToUint(float)	function	servers/rendering/shader_language.cpp:2954	#1827			uint	(float)	native	native
floatBitsToUint(vec2)	function	servers/rendering/shader_language.cpp:2955	#1827			uvec2	(vec2)	native	native
floatBitsToUint(vec3)	function	servers/rendering/shader_language.cpp:2956	#1827			uvec3	(vec3)	native	native
floatBitsToUint(vec4)	function	servers/rendering/shader_language.cpp:2957	#1827			uvec4	(vec4)	native	native
intBitsToFloat(int)	function	servers/rendering/shader_language.cpp:2961	#1827			float	(int)	native	native
intBitsToFloat(ivec2)	function	servers/rendering/shader_language.cpp:2962	#1827			vec2	(ivec2)	native	native
intBitsToFloat(ivec3)	function	servers/rendering/shader_language.cpp:2963	#1827			vec3	(ivec3)	native	native
intBitsToFloat(ivec4)	function	servers/rendering/shader_language.cpp:2964	#1827			vec4	(ivec4)	native	native
uintBitsToFloat(uint)	function	servers/rendering/shader_language.cpp:2968	#1827			float	(uint)	native	native
uintBitsToFloat(uvec2)	function	servers/rendering/shader_language.cpp:2969	#1827			vec2	(uvec2)	native	native
uintBitsToFloat(uvec3)	function	servers/rendering/shader_language.cpp:2970	#1827			vec3	(uvec3)	native	native
uintBitsToFloat(uvec4)	function	servers/rendering/shader_language.cpp:2971	#1827			vec4	(uvec4)	native	native
length(float)	function	servers/rendering/shader_language.cpp:2976	#1826			float	(float)	native	native
length(vec2)	function	servers/rendering/shader_language.cpp:2977	#1826			float	(vec2)	native	native
length(vec3)	function	servers/rendering/shader_language.cpp:2978	#1826			float	(vec3)	native	native
length(vec4)	function	servers/rendering/shader_language.cpp:2979	#1826			float	(vec4)	native	native
distance(float,float)	function	servers/rendering/shader_language.cpp:2983	#1826			float	(float,float)	native	native
distance(vec2,vec2)	function	servers/rendering/shader_language.cpp:2984	#1826			float	(vec2,vec2)	native	native
distance(vec3,vec3)	function	servers/rendering/shader_language.cpp:2985	#1826			float	(vec3,vec3)	native	native
distance(vec4,vec4)	function	servers/rendering/shader_language.cpp:2986	#1826			float	(vec4,vec4)	native	native
dot(float,float)	function	servers/rendering/shader_language.cpp:2990	#1826			float	(float,float)	native	native
dot(vec2,vec2)	function	servers/rendering/shader_language.cpp:2991	#1826			float	(vec2,vec2)	native	native
dot(vec3,vec3)	function	servers/rendering/shader_language.cpp:2992	#1826			float	(vec3,vec3)	native	native
dot(vec4,vec4)	function	servers/rendering/shader_language.cpp:2993	#1826			float	(vec4,vec4)	native	native
cross(vec3,vec3)	function	servers/rendering/shader_language.cpp:2997	#1826			vec3	(vec3,vec3)	native	native
normalize(float)	function	servers/rendering/shader_language.cpp:3001	#1826			float	(float)	native	native
normalize(vec2)	function	servers/rendering/shader_language.cpp:3002	#1826			vec2	(vec2)	native	native
normalize(vec3)	function	servers/rendering/shader_language.cpp:3003	#1826			vec3	(vec3)	native	native
normalize(vec4)	function	servers/rendering/shader_language.cpp:3004	#1826			vec4	(vec4)	native	native
reflect(vec2,vec2)	function	servers/rendering/shader_language.cpp:3008	#1826			vec2	(vec2,vec2)	native	native
reflect(vec3,vec3)	function	servers/rendering/shader_language.cpp:3009	#1826			vec3	(vec3,vec3)	native	native
reflect(vec4,vec4)	function	servers/rendering/shader_language.cpp:3010	#1826			vec4	(vec4,vec4)	native	native
refract(vec2,vec2,float)	function	servers/rendering/shader_language.cpp:3014	#1826			vec2	(vec2,vec2,float)	native	native
refract(vec3,vec3,float)	function	servers/rendering/shader_language.cpp:3015	#1826			vec3	(vec3,vec3,float)	native	native
refract(vec4,vec4,float)	function	servers/rendering/shader_language.cpp:3016	#1826			vec4	(vec4,vec4,float)	native	native
faceforward(vec2,vec2,vec2)	function	servers/rendering/shader_language.cpp:3020	#1826			vec2	(vec2,vec2,vec2)	native	native
faceforward(vec3,vec3,vec3)	function	servers/rendering/shader_language.cpp:3021	#1826			vec3	(vec3,vec3,vec3)	native	native
faceforward(vec4,vec4,vec4)	function	servers/rendering/shader_language.cpp:3022	#1826			vec4	(vec4,vec4,vec4)	native	native
matrixCompMult(mat2,mat2)	function	servers/rendering/shader_language.cpp:3026	#1826			mat2	(mat2,mat2)	lowered: column by column	lowered: column by column
matrixCompMult(mat3,mat3)	function	servers/rendering/shader_language.cpp:3027	#1826			mat3	(mat3,mat3)	lowered: column by column	lowered: column by column
matrixCompMult(mat4,mat4)	function	servers/rendering/shader_language.cpp:3028	#1826			mat4	(mat4,mat4)	lowered: column by column	lowered: column by column
outerProduct(vec2,vec2)	function	servers/rendering/shader_language.cpp:3032	#1826			mat2	(vec2,vec2)	lowered: column by column	lowered: column by column
outerProduct(vec3,vec3)	function	servers/rendering/shader_language.cpp:3033	#1826			mat3	(vec3,vec3)	lowered: column by column	lowered: column by column
outerProduct(vec4,vec4)	function	servers/rendering/shader_language.cpp:3034	#1826			mat4	(vec4,vec4)	lowered: column by column	lowered: column by column
transpose(mat2)	function	servers/rendering/shader_language.cpp:3038	#1826			mat2	(mat2)	native	native
transpose(mat3)	function	servers/rendering/shader_language.cpp:3039	#1826			mat3	(mat3)	native	native
transpose(mat4)	function	servers/rendering/shader_language.cpp:3040	#1826			mat4	(mat4)	native	native
determinant(mat2)	function	servers/rendering/shader_language.cpp:3044	#1826			float	(mat2)	native	native
determinant(mat3)	function	servers/rendering/shader_language.cpp:3045	#1826			float	(mat3)	native	native
determinant(mat4)	function	servers/rendering/shader_language.cpp:3046	#1826			float	(mat4)	native	native
inverse(mat2)	function	servers/rendering/shader_language.cpp:3050	#1826			mat2	(mat2)	native	native
inverse(mat3)	function	servers/rendering/shader_language.cpp:3051	#1826			mat3	(mat3)	native	native
inverse(mat4)	function	servers/rendering/shader_language.cpp:3052	#1826			mat4	(mat4)	native	native
lessThan(vec2,vec2)	function	servers/rendering/shader_language.cpp:3056	#1826			bvec2	(vec2,vec2)	native	native
lessThan(vec3,vec3)	function	servers/rendering/shader_language.cpp:3057	#1826			bvec3	(vec3,vec3)	native	native
lessThan(vec4,vec4)	function	servers/rendering/shader_language.cpp:3058	#1826			bvec4	(vec4,vec4)	native	native
lessThan(ivec2,ivec2)	function	servers/rendering/shader_language.cpp:3060	#1826			bvec2	(ivec2,ivec2)	native	native
lessThan(ivec3,ivec3)	function	servers/rendering/shader_language.cpp:3061	#1826			bvec3	(ivec3,ivec3)	native	native
lessThan(ivec4,ivec4)	function	servers/rendering/shader_language.cpp:3062	#1826			bvec4	(ivec4,ivec4)	native	native
lessThan(uvec3,uvec3)	function	servers/rendering/shader_language.cpp:3064	#1826			bvec3	(uvec3,uvec3)	native	native
lessThan(uvec4,uvec4)	function	servers/rendering/shader_language.cpp:3065	#1826			bvec4	(uvec4,uvec4)	native	native
lessThan(uvec2,uvec2)	function	servers/rendering/shader_language.cpp:3066	#1826			bvec2	(uvec2,uvec2)	native	native
greaterThan(vec2,vec2)	function	servers/rendering/shader_language.cpp:3070	#1826			bvec2	(vec2,vec2)	native	native
greaterThan(vec3,vec3)	function	servers/rendering/shader_language.cpp:3071	#1826			bvec3	(vec3,vec3)	native	native
greaterThan(vec4,vec4)	function	servers/rendering/shader_language.cpp:3072	#1826			bvec4	(vec4,vec4)	native	native
greaterThan(ivec2,ivec2)	function	servers/rendering/shader_language.cpp:3074	#1826			bvec2	(ivec2,ivec2)	native	native
greaterThan(ivec3,ivec3)	function	servers/rendering/shader_language.cpp:3075	#1826			bvec3	(ivec3,ivec3)	native	native
greaterThan(ivec4,ivec4)	function	servers/rendering/shader_language.cpp:3076	#1826			bvec4	(ivec4,ivec4)	native	native
greaterThan(uvec2,uvec2)	function	servers/rendering/shader_language.cpp:3078	#1826			bvec2	(uvec2,uvec2)	native	native
greaterThan(uvec3,uvec3)	function	servers/rendering/shader_language.cpp:3079	#1826			bvec3	(uvec3,uvec3)	native	native
greaterThan(uvec4,uvec4)	function	servers/rendering/shader_language.cpp:3080	#1826			bvec4	(uvec4,uvec4)	native	native
lessThanEqual(vec2,vec2)	function	servers/rendering/shader_language.cpp:3084	#1826			bvec2	(vec2,vec2)	native	native
lessThanEqual(vec3,vec3)	function	servers/rendering/shader_language.cpp:3085	#1826			bvec3	(vec3,vec3)	native	native
lessThanEqual(vec4,vec4)	function	servers/rendering/shader_language.cpp:3086	#1826			bvec4	(vec4,vec4)	native	native
lessThanEqual(ivec2,ivec2)	function	servers/rendering/shader_language.cpp:3088	#1826			bvec2	(ivec2,ivec2)	native	native
lessThanEqual(ivec3,ivec3)	function	servers/rendering/shader_language.cpp:3089	#1826			bvec3	(ivec3,ivec3)	native	native
lessThanEqual(ivec4,ivec4)	function	servers/rendering/shader_language.cpp:3090	#1826			bvec4	(ivec4,ivec4)	native	native
lessThanEqual(uvec2,uvec2)	function	servers/rendering/shader_language.cpp:3092	#1826			bvec2	(uvec2,uvec2)	native	native
lessThanEqual(uvec3,uvec3)	function	servers/rendering/shader_language.cpp:3093	#1826			bvec3	(uvec3,uvec3)	native	native
lessThanEqual(uvec4,uvec4)	function	servers/rendering/shader_language.cpp:3094	#1826			bvec4	(uvec4,uvec4)	native	native
greaterThanEqual(vec2,vec2)	function	servers/rendering/shader_language.cpp:3098	#1826			bvec2	(vec2,vec2)	native	native
greaterThanEqual(vec3,vec3)	function	servers/rendering/shader_language.cpp:3099	#1826			bvec3	(vec3,vec3)	native	native
greaterThanEqual(vec4,vec4)	function	servers/rendering/shader_language.cpp:3100	#1826			bvec4	(vec4,vec4)	native	native
greaterThanEqual(ivec2,ivec2)	function	servers/rendering/shader_language.cpp:3102	#1826			bvec2	(ivec2,ivec2)	native	native
greaterThanEqual(ivec3,ivec3)	function	servers/rendering/shader_language.cpp:3103	#1826			bvec3	(ivec3,ivec3)	native	native
greaterThanEqual(ivec4,ivec4)	function	servers/rendering/shader_language.cpp:3104	#1826			bvec4	(ivec4,ivec4)	native	native
greaterThanEqual(uvec2,uvec2)	function	servers/rendering/shader_language.cpp:3106	#1826			bvec2	(uvec2,uvec2)	native	native
greaterThanEqual(uvec3,uvec3)	function	servers/rendering/shader_language.cpp:3107	#1826			bvec3	(uvec3,uvec3)	native	native
greaterThanEqual(uvec4,uvec4)	function	servers/rendering/shader_language.cpp:3108	#1826			bvec4	(uvec4,uvec4)	native	native
equal(vec2,vec2)	function	servers/rendering/shader_language.cpp:3112	#1826			bvec2	(vec2,vec2)	native	native
equal(vec3,vec3)	function	servers/rendering/shader_language.cpp:3113	#1826			bvec3	(vec3,vec3)	native	native
equal(vec4,vec4)	function	servers/rendering/shader_language.cpp:3114	#1826			bvec4	(vec4,vec4)	native	native
equal(ivec2,ivec2)	function	servers/rendering/shader_language.cpp:3116	#1826			bvec2	(ivec2,ivec2)	native	native
equal(ivec3,ivec3)	function	servers/rendering/shader_language.cpp:3117	#1826			bvec3	(ivec3,ivec3)	native	native
equal(ivec4,ivec4)	function	servers/rendering/shader_language.cpp:3118	#1826			bvec4	(ivec4,ivec4)	native	native
equal(uvec2,uvec2)	function	servers/rendering/shader_language.cpp:3120	#1826			bvec2	(uvec2,uvec2)	native	native
equal(uvec3,uvec3)	function	servers/rendering/shader_language.cpp:3121	#1826			bvec3	(uvec3,uvec3)	native	native
equal(uvec4,uvec4)	function	servers/rendering/shader_language.cpp:3122	#1826			bvec4	(uvec4,uvec4)	native	native
equal(bvec2,bvec2)	function	servers/rendering/shader_language.cpp:3124	#1826			bvec2	(bvec2,bvec2)	native	native
equal(bvec3,bvec3)	function	servers/rendering/shader_language.cpp:3125	#1826			bvec3	(bvec3,bvec3)	native	native
equal(bvec4,bvec4)	function	servers/rendering/shader_language.cpp:3126	#1826			bvec4	(bvec4,bvec4)	native	native
notEqual(vec2,vec2)	function	servers/rendering/shader_language.cpp:3130	#1826			bvec2	(vec2,vec2)	native	native
notEqual(vec3,vec3)	function	servers/rendering/shader_language.cpp:3131	#1826			bvec3	(vec3,vec3)	native	native
notEqual(vec4,vec4)	function	servers/rendering/shader_language.cpp:3132	#1826			bvec4	(vec4,vec4)	native	native
notEqual(ivec2,ivec2)	function	servers/rendering/shader_language.cpp:3134	#1826			bvec2	(ivec2,ivec2)	native	native
notEqual(ivec3,ivec3)	function	servers/rendering/shader_language.cpp:3135	#1826			bvec3	(ivec3,ivec3)	native	native
notEqual(ivec4,ivec4)	function	servers/rendering/shader_language.cpp:3136	#1826			bvec4	(ivec4,ivec4)	native	native
notEqual(uvec2,uvec2)	function	servers/rendering/shader_language.cpp:3138	#1826			bvec2	(uvec2,uvec2)	native	native
notEqual(uvec3,uvec3)	function	servers/rendering/shader_language.cpp:3139	#1826			bvec3	(uvec3,uvec3)	native	native
notEqual(uvec4,uvec4)	function	servers/rendering/shader_language.cpp:3140	#1826			bvec4	(uvec4,uvec4)	native	native
notEqual(bvec2,bvec2)	function	servers/rendering/shader_language.cpp:3142	#1826			bvec2	(bvec2,bvec2)	native	native
notEqual(bvec3,bvec3)	function	servers/rendering/shader_language.cpp:3143	#1826			bvec3	(bvec3,bvec3)	native	native
notEqual(bvec4,bvec4)	function	servers/rendering/shader_language.cpp:3144	#1826			bvec4	(bvec4,bvec4)	native	native
any(bvec2)	function	servers/rendering/shader_language.cpp:3148	#1826			bool	(bvec2)	native	native
any(bvec3)	function	servers/rendering/shader_language.cpp:3149	#1826			bool	(bvec3)	native	native
any(bvec4)	function	servers/rendering/shader_language.cpp:3150	#1826			bool	(bvec4)	native	native
all(bvec2)	function	servers/rendering/shader_language.cpp:3154	#1826			bool	(bvec2)	native	native
all(bvec3)	function	servers/rendering/shader_language.cpp:3155	#1826			bool	(bvec3)	native	native
all(bvec4)	function	servers/rendering/shader_language.cpp:3156	#1826			bool	(bvec4)	native	native
not(bvec2)	function	servers/rendering/shader_language.cpp:3160	#1826			bvec2	(bvec2)	native	native
not(bvec3)	function	servers/rendering/shader_language.cpp:3161	#1826			bvec3	(bvec3)	native	native
not(bvec4)	function	servers/rendering/shader_language.cpp:3162	#1826			bvec4	(bvec4)	native	native
textureSize(sampler2D,int)	function	servers/rendering/shader_language.cpp:3167	#1829			ivec2	(sampler2D,int)	native	native
textureSize(isampler2D,int)	function	servers/rendering/shader_language.cpp:3168	#1829			ivec2	(isampler2D,int)	native	native
textureSize(usampler2D,int)	function	servers/rendering/shader_language.cpp:3169	#1829			ivec2	(usampler2D,int)	native	native
textureSize(sampler2DArray,int)	function	servers/rendering/shader_language.cpp:3170	#1829			ivec3	(sampler2DArray,int)	native	native
textureSize(isampler2DArray,int)	function	servers/rendering/shader_language.cpp:3171	#1829			ivec3	(isampler2DArray,int)	native	native
textureSize(usampler2DArray,int)	function	servers/rendering/shader_language.cpp:3172	#1829			ivec3	(usampler2DArray,int)	native	native
textureSize(sampler3D,int)	function	servers/rendering/shader_language.cpp:3173	#1829			ivec3	(sampler3D,int)	native	native
textureSize(isampler3D,int)	function	servers/rendering/shader_language.cpp:3174	#1829			ivec3	(isampler3D,int)	native	native
textureSize(usampler3D,int)	function	servers/rendering/shader_language.cpp:3175	#1829			ivec3	(usampler3D,int)	native	native
textureSize(samplerCube,int)	function	servers/rendering/shader_language.cpp:3176	#1829			ivec2	(samplerCube,int)	native	native
textureSize(samplerCubeArray,int)	function	servers/rendering/shader_language.cpp:3177	#1829			ivec2	(samplerCubeArray,int)	native	native
texture(sampler2D,vec2)	function	servers/rendering/shader_language.cpp:3181	#1829			vec4	(sampler2D,vec2)	native	native
texture(sampler2D,vec2,float)	function	servers/rendering/shader_language.cpp:3182	#1829			vec4	(sampler2D,vec2,float)	native	native
texture(usampler2D,vec2)	function	servers/rendering/shader_language.cpp:3183	#1829			uvec4	(usampler2D,vec2)	native	native
texture(usampler2D,vec2,float)	function	servers/rendering/shader_language.cpp:3184	#1829			uvec4	(usampler2D,vec2,float)	native	native
texture(isampler2D,vec2)	function	servers/rendering/shader_language.cpp:3185	#1829			ivec4	(isampler2D,vec2)	native	native
texture(isampler2D,vec2,float)	function	servers/rendering/shader_language.cpp:3186	#1829			ivec4	(isampler2D,vec2,float)	native	native
texture(sampler2DArray,vec3)	function	servers/rendering/shader_language.cpp:3187	#1829			vec4	(sampler2DArray,vec3)	native	native
texture(sampler2DArray,vec3,float)	function	servers/rendering/shader_language.cpp:3188	#1829			vec4	(sampler2DArray,vec3,float)	native	native
texture(usampler2DArray,vec3)	function	servers/rendering/shader_language.cpp:3189	#1829			uvec4	(usampler2DArray,vec3)	native	native
texture(usampler2DArray,vec3,float)	function	servers/rendering/shader_language.cpp:3190	#1829			uvec4	(usampler2DArray,vec3,float)	native	native
texture(isampler2DArray,vec3)	function	servers/rendering/shader_language.cpp:3191	#1829			ivec4	(isampler2DArray,vec3)	native	native
texture(isampler2DArray,vec3,float)	function	servers/rendering/shader_language.cpp:3192	#1829			ivec4	(isampler2DArray,vec3,float)	native	native
texture(sampler3D,vec3)	function	servers/rendering/shader_language.cpp:3193	#1829			vec4	(sampler3D,vec3)	native	native
texture(sampler3D,vec3,float)	function	servers/rendering/shader_language.cpp:3194	#1829			vec4	(sampler3D,vec3,float)	native	native
texture(usampler3D,vec3)	function	servers/rendering/shader_language.cpp:3195	#1829			uvec4	(usampler3D,vec3)	native	native
texture(usampler3D,vec3,float)	function	servers/rendering/shader_language.cpp:3196	#1829			uvec4	(usampler3D,vec3,float)	native	native
texture(isampler3D,vec3)	function	servers/rendering/shader_language.cpp:3197	#1829			ivec4	(isampler3D,vec3)	native	native
texture(isampler3D,vec3,float)	function	servers/rendering/shader_language.cpp:3198	#1829			ivec4	(isampler3D,vec3,float)	native	native
texture(samplerCube,vec3)	function	servers/rendering/shader_language.cpp:3199	#1829			vec4	(samplerCube,vec3)	native	native
texture(samplerCube,vec3,float)	function	servers/rendering/shader_language.cpp:3200	#1829			vec4	(samplerCube,vec3,float)	native	native
texture(samplerCubeArray,vec4)	function	servers/rendering/shader_language.cpp:3201	#1829			vec4	(samplerCubeArray,vec4)	native	native
texture(samplerCubeArray,vec4,float)	function	servers/rendering/shader_language.cpp:3202	#1829			vec4	(samplerCubeArray,vec4,float)	native	native
texture(samplerExternalOES,vec2)	function	servers/rendering/shader_language.cpp:3203	#1829			vec4	(samplerExternalOES,vec2)	native	native
texture(samplerExternalOES,vec2,float)	function	servers/rendering/shader_language.cpp:3204	#1829			vec4	(samplerExternalOES,vec2,float)	native	native
textureProj(sampler2D,vec3)	function	servers/rendering/shader_language.cpp:3208	#1829			vec4	(sampler2D,vec3)	native	native
textureProj(sampler2D,vec4)	function	servers/rendering/shader_language.cpp:3209	#1829			vec4	(sampler2D,vec4)	native	native
textureProj(sampler2D,vec3,float)	function	servers/rendering/shader_language.cpp:3210	#1829			vec4	(sampler2D,vec3,float)	native	native
textureProj(sampler2D,vec4,float)	function	servers/rendering/shader_language.cpp:3211	#1829			vec4	(sampler2D,vec4,float)	native	native
textureProj(isampler2D,vec3)	function	servers/rendering/shader_language.cpp:3212	#1829			ivec4	(isampler2D,vec3)	native	native
textureProj(isampler2D,vec4)	function	servers/rendering/shader_language.cpp:3213	#1829			ivec4	(isampler2D,vec4)	native	native
textureProj(isampler2D,vec3,float)	function	servers/rendering/shader_language.cpp:3214	#1829			ivec4	(isampler2D,vec3,float)	native	native
textureProj(isampler2D,vec4,float)	function	servers/rendering/shader_language.cpp:3215	#1829			ivec4	(isampler2D,vec4,float)	native	native
textureProj(usampler2D,vec3)	function	servers/rendering/shader_language.cpp:3216	#1829			uvec4	(usampler2D,vec3)	native	native
textureProj(usampler2D,vec4)	function	servers/rendering/shader_language.cpp:3217	#1829			uvec4	(usampler2D,vec4)	native	native
textureProj(usampler2D,vec3,float)	function	servers/rendering/shader_language.cpp:3218	#1829			uvec4	(usampler2D,vec3,float)	native	native
textureProj(usampler2D,vec4,float)	function	servers/rendering/shader_language.cpp:3219	#1829			uvec4	(usampler2D,vec4,float)	native	native
textureProj(sampler3D,vec4)	function	servers/rendering/shader_language.cpp:3220	#1829			vec4	(sampler3D,vec4)	native	native
textureProj(sampler3D,vec4,float)	function	servers/rendering/shader_language.cpp:3221	#1829			vec4	(sampler3D,vec4,float)	native	native
textureProj(isampler3D,vec4)	function	servers/rendering/shader_language.cpp:3222	#1829			ivec4	(isampler3D,vec4)	native	native
textureProj(isampler3D,vec4,float)	function	servers/rendering/shader_language.cpp:3223	#1829			ivec4	(isampler3D,vec4,float)	native	native
textureProj(usampler3D,vec4)	function	servers/rendering/shader_language.cpp:3224	#1829			uvec4	(usampler3D,vec4)	native	native
textureProj(usampler3D,vec4,float)	function	servers/rendering/shader_language.cpp:3225	#1829			uvec4	(usampler3D,vec4,float)	native	native
textureLod(sampler2D,vec2,float)	function	servers/rendering/shader_language.cpp:3229	#1829			vec4	(sampler2D,vec2,float)	native	native
textureLod(isampler2D,vec2,float)	function	servers/rendering/shader_language.cpp:3230	#1829			ivec4	(isampler2D,vec2,float)	native	native
textureLod(usampler2D,vec2,float)	function	servers/rendering/shader_language.cpp:3231	#1829			uvec4	(usampler2D,vec2,float)	native	native
textureLod(sampler2DArray,vec3,float)	function	servers/rendering/shader_language.cpp:3232	#1829			vec4	(sampler2DArray,vec3,float)	native	native
textureLod(isampler2DArray,vec3,float)	function	servers/rendering/shader_language.cpp:3233	#1829			ivec4	(isampler2DArray,vec3,float)	native	native
textureLod(usampler2DArray,vec3,float)	function	servers/rendering/shader_language.cpp:3234	#1829			uvec4	(usampler2DArray,vec3,float)	native	native
textureLod(sampler3D,vec3,float)	function	servers/rendering/shader_language.cpp:3235	#1829			vec4	(sampler3D,vec3,float)	native	native
textureLod(isampler3D,vec3,float)	function	servers/rendering/shader_language.cpp:3236	#1829			ivec4	(isampler3D,vec3,float)	native	native
textureLod(usampler3D,vec3,float)	function	servers/rendering/shader_language.cpp:3237	#1829			uvec4	(usampler3D,vec3,float)	native	native
textureLod(samplerCube,vec3,float)	function	servers/rendering/shader_language.cpp:3238	#1829			vec4	(samplerCube,vec3,float)	native	native
textureLod(samplerCubeArray,vec4,float)	function	servers/rendering/shader_language.cpp:3239	#1829			vec4	(samplerCubeArray,vec4,float)	native	native
texelFetch(sampler2D,ivec2,int)	function	servers/rendering/shader_language.cpp:3243	#1829			vec4	(sampler2D,ivec2,int)	native	native
texelFetch(isampler2D,ivec2,int)	function	servers/rendering/shader_language.cpp:3244	#1829			ivec4	(isampler2D,ivec2,int)	native	native
texelFetch(usampler2D,ivec2,int)	function	servers/rendering/shader_language.cpp:3245	#1829			uvec4	(usampler2D,ivec2,int)	native	native
texelFetch(sampler2DArray,ivec3,int)	function	servers/rendering/shader_language.cpp:3246	#1829			vec4	(sampler2DArray,ivec3,int)	native	native
texelFetch(isampler2DArray,ivec3,int)	function	servers/rendering/shader_language.cpp:3247	#1829			ivec4	(isampler2DArray,ivec3,int)	native	native
texelFetch(usampler2DArray,ivec3,int)	function	servers/rendering/shader_language.cpp:3248	#1829			uvec4	(usampler2DArray,ivec3,int)	native	native
texelFetch(sampler3D,ivec3,int)	function	servers/rendering/shader_language.cpp:3249	#1829			vec4	(sampler3D,ivec3,int)	native	native
texelFetch(isampler3D,ivec3,int)	function	servers/rendering/shader_language.cpp:3250	#1829			ivec4	(isampler3D,ivec3,int)	native	native
texelFetch(usampler3D,ivec3,int)	function	servers/rendering/shader_language.cpp:3251	#1829			uvec4	(usampler3D,ivec3,int)	native	native
textureProjLod(sampler2D,vec3,float)	function	servers/rendering/shader_language.cpp:3255	#1829			vec4	(sampler2D,vec3,float)	native	native
textureProjLod(sampler2D,vec4,float)	function	servers/rendering/shader_language.cpp:3256	#1829			vec4	(sampler2D,vec4,float)	native	native
textureProjLod(isampler2D,vec3,float)	function	servers/rendering/shader_language.cpp:3257	#1829			ivec4	(isampler2D,vec3,float)	native	native
textureProjLod(isampler2D,vec4,float)	function	servers/rendering/shader_language.cpp:3258	#1829			ivec4	(isampler2D,vec4,float)	native	native
textureProjLod(usampler2D,vec3,float)	function	servers/rendering/shader_language.cpp:3259	#1829			uvec4	(usampler2D,vec3,float)	native	native
textureProjLod(usampler2D,vec4,float)	function	servers/rendering/shader_language.cpp:3260	#1829			uvec4	(usampler2D,vec4,float)	native	native
textureProjLod(sampler3D,vec4,float)	function	servers/rendering/shader_language.cpp:3261	#1829			vec4	(sampler3D,vec4,float)	native	native
textureProjLod(isampler3D,vec4,float)	function	servers/rendering/shader_language.cpp:3262	#1829			ivec4	(isampler3D,vec4,float)	native	native
textureProjLod(usampler3D,vec4,float)	function	servers/rendering/shader_language.cpp:3263	#1829			uvec4	(usampler3D,vec4,float)	native	native
textureGrad(sampler2D,vec2,vec2,vec2)	function	servers/rendering/shader_language.cpp:3267	#1829			vec4	(sampler2D,vec2,vec2,vec2)	native	native
textureGrad(isampler2D,vec2,vec2,vec2)	function	servers/rendering/shader_language.cpp:3268	#1829			ivec4	(isampler2D,vec2,vec2,vec2)	native	native
textureGrad(usampler2D,vec2,vec2,vec2)	function	servers/rendering/shader_language.cpp:3269	#1829			uvec4	(usampler2D,vec2,vec2,vec2)	native	native
textureGrad(sampler2DArray,vec3,vec2,vec2)	function	servers/rendering/shader_language.cpp:3270	#1829			vec4	(sampler2DArray,vec3,vec2,vec2)	native	native
textureGrad(isampler2DArray,vec3,vec2,vec2)	function	servers/rendering/shader_language.cpp:3271	#1829			ivec4	(isampler2DArray,vec3,vec2,vec2)	native	native
textureGrad(usampler2DArray,vec3,vec2,vec2)	function	servers/rendering/shader_language.cpp:3272	#1829			uvec4	(usampler2DArray,vec3,vec2,vec2)	native	native
textureGrad(sampler3D,vec3,vec3,vec3)	function	servers/rendering/shader_language.cpp:3273	#1829			vec4	(sampler3D,vec3,vec3,vec3)	native	native
textureGrad(isampler3D,vec3,vec3,vec3)	function	servers/rendering/shader_language.cpp:3274	#1829			ivec4	(isampler3D,vec3,vec3,vec3)	native	native
textureGrad(usampler3D,vec3,vec3,vec3)	function	servers/rendering/shader_language.cpp:3275	#1829			uvec4	(usampler3D,vec3,vec3,vec3)	native	native
textureGrad(samplerCube,vec3,vec3,vec3)	function	servers/rendering/shader_language.cpp:3276	#1829			vec4	(samplerCube,vec3,vec3,vec3)	native	native
textureGrad(samplerCubeArray,vec4,vec3,vec3)	function	servers/rendering/shader_language.cpp:3277	#1829			vec4	(samplerCubeArray,vec4,vec3,vec3)	native	native
textureProjGrad(sampler2D,vec3,vec2,vec2)	function	servers/rendering/shader_language.cpp:3281	#1829			vec4	(sampler2D,vec3,vec2,vec2)	native	native
textureProjGrad(sampler2D,vec4,vec2,vec2)	function	servers/rendering/shader_language.cpp:3282	#1829			vec4	(sampler2D,vec4,vec2,vec2)	native	native
textureProjGrad(isampler2D,vec3,vec2,vec2)	function	servers/rendering/shader_language.cpp:3283	#1829			ivec4	(isampler2D,vec3,vec2,vec2)	native	native
textureProjGrad(isampler2D,vec4,vec2,vec2)	function	servers/rendering/shader_language.cpp:3284	#1829			ivec4	(isampler2D,vec4,vec2,vec2)	native	native
textureProjGrad(usampler2D,vec3,vec2,vec2)	function	servers/rendering/shader_language.cpp:3285	#1829			uvec4	(usampler2D,vec3,vec2,vec2)	native	native
textureProjGrad(usampler2D,vec4,vec2,vec2)	function	servers/rendering/shader_language.cpp:3286	#1829			uvec4	(usampler2D,vec4,vec2,vec2)	native	native
textureProjGrad(sampler3D,vec4,vec3,vec3)	function	servers/rendering/shader_language.cpp:3287	#1829			vec4	(sampler3D,vec4,vec3,vec3)	native	native
textureProjGrad(isampler3D,vec4,vec3,vec3)	function	servers/rendering/shader_language.cpp:3288	#1829			ivec4	(isampler3D,vec4,vec3,vec3)	native	native
textureProjGrad(usampler3D,vec4,vec3,vec3)	function	servers/rendering/shader_language.cpp:3289	#1829			uvec4	(usampler3D,vec4,vec3,vec3)	native	native
textureGather(sampler2D,vec2)	function	servers/rendering/shader_language.cpp:3293	#1829			vec4	(sampler2D,vec2)	native	native
textureGather(isampler2D,vec2)	function	servers/rendering/shader_language.cpp:3294	#1829			ivec4	(isampler2D,vec2)	native	native
textureGather(usampler2D,vec2)	function	servers/rendering/shader_language.cpp:3295	#1829			uvec4	(usampler2D,vec2)	native	native
textureGather(sampler2D,vec2,int)	function	servers/rendering/shader_language.cpp:3296	#1829			vec4	(sampler2D,vec2,int)	native	native
textureGather(isampler2D,vec2,int)	function	servers/rendering/shader_language.cpp:3297	#1829			ivec4	(isampler2D,vec2,int)	native	native
textureGather(usampler2D,vec2,int)	function	servers/rendering/shader_language.cpp:3298	#1829			uvec4	(usampler2D,vec2,int)	native	native
textureGather(sampler2DArray,vec3)	function	servers/rendering/shader_language.cpp:3299	#1829			vec4	(sampler2DArray,vec3)	native	native
textureGather(isampler2DArray,vec3)	function	servers/rendering/shader_language.cpp:3300	#1829			ivec4	(isampler2DArray,vec3)	native	native
textureGather(usampler2DArray,vec3)	function	servers/rendering/shader_language.cpp:3301	#1829			uvec4	(usampler2DArray,vec3)	native	native
textureGather(sampler2DArray,vec3,int)	function	servers/rendering/shader_language.cpp:3302	#1829			vec4	(sampler2DArray,vec3,int)	native	native
textureGather(isampler2DArray,vec3,int)	function	servers/rendering/shader_language.cpp:3303	#1829			ivec4	(isampler2DArray,vec3,int)	native	native
textureGather(usampler2DArray,vec3,int)	function	servers/rendering/shader_language.cpp:3304	#1829			uvec4	(usampler2DArray,vec3,int)	native	native
textureGather(samplerCube,vec3)	function	servers/rendering/shader_language.cpp:3305	#1829			vec4	(samplerCube,vec3)	native	native
textureGather(samplerCube,vec3,int)	function	servers/rendering/shader_language.cpp:3306	#1829			vec4	(samplerCube,vec3,int)	native	native
textureQueryLod(sampler2D,vec2)	function (high_end)	servers/rendering/shader_language.cpp:3310	#1829			vec2	(sampler2D,vec2)	native	native
textureQueryLod(isampler2D,vec2)	function (high_end)	servers/rendering/shader_language.cpp:3311	#1829			vec2	(isampler2D,vec2)	native	native
textureQueryLod(usampler2D,vec2)	function (high_end)	servers/rendering/shader_language.cpp:3312	#1829			vec2	(usampler2D,vec2)	native	native
textureQueryLod(sampler2DArray,vec2)	function (high_end)	servers/rendering/shader_language.cpp:3313	#1829			vec2	(sampler2DArray,vec2)	native	native
textureQueryLod(isampler2DArray,vec2)	function (high_end)	servers/rendering/shader_language.cpp:3314	#1829			vec2	(isampler2DArray,vec2)	native	native
textureQueryLod(usampler2DArray,vec2)	function (high_end)	servers/rendering/shader_language.cpp:3315	#1829			vec2	(usampler2DArray,vec2)	native	native
textureQueryLod(sampler3D,vec3)	function (high_end)	servers/rendering/shader_language.cpp:3316	#1829			vec2	(sampler3D,vec3)	native	native
textureQueryLod(isampler3D,vec3)	function (high_end)	servers/rendering/shader_language.cpp:3317	#1829			vec2	(isampler3D,vec3)	native	native
textureQueryLod(usampler3D,vec3)	function (high_end)	servers/rendering/shader_language.cpp:3318	#1829			vec2	(usampler3D,vec3)	native	native
textureQueryLod(samplerCube,vec3)	function (high_end)	servers/rendering/shader_language.cpp:3319	#1829			vec2	(samplerCube,vec3)	native	native
textureQueryLevels(sampler2D)	function (high_end)	servers/rendering/shader_language.cpp:3323	#1829			int	(sampler2D)	native	native
textureQueryLevels(isampler2D)	function (high_end)	servers/rendering/shader_language.cpp:3324	#1829			int	(isampler2D)	native	native
textureQueryLevels(usampler2D)	function (high_end)	servers/rendering/shader_language.cpp:3325	#1829			int	(usampler2D)	native	native
textureQueryLevels(sampler2DArray)	function (high_end)	servers/rendering/shader_language.cpp:3326	#1829			int	(sampler2DArray)	native	native
textureQueryLevels(isampler2DArray)	function (high_end)	servers/rendering/shader_language.cpp:3327	#1829			int	(isampler2DArray)	native	native
textureQueryLevels(usampler2DArray)	function (high_end)	servers/rendering/shader_language.cpp:3328	#1829			int	(usampler2DArray)	native	native
textureQueryLevels(sampler3D)	function (high_end)	servers/rendering/shader_language.cpp:3329	#1829			int	(sampler3D)	native	native
textureQueryLevels(isampler3D)	function (high_end)	servers/rendering/shader_language.cpp:3330	#1829			int	(isampler3D)	native	native
textureQueryLevels(usampler3D)	function (high_end)	servers/rendering/shader_language.cpp:3331	#1829			int	(usampler3D)	native	native
textureQueryLevels(samplerCube)	function (high_end)	servers/rendering/shader_language.cpp:3332	#1829			int	(samplerCube)	native	native
dFdx(float)	function	servers/rendering/shader_language.cpp:3336	#1827			float	(float)	native	native
dFdx(vec2)	function	servers/rendering/shader_language.cpp:3337	#1827			vec2	(vec2)	native	native
dFdx(vec3)	function	servers/rendering/shader_language.cpp:3338	#1827			vec3	(vec3)	native	native
dFdx(vec4)	function	servers/rendering/shader_language.cpp:3339	#1827			vec4	(vec4)	native	native
dFdxCoarse(float)	function (high_end)	servers/rendering/shader_language.cpp:3343	#1827			float	(float)	lowered: nearest form dFdx, coarse not shown on the test driver	lowered: nearest form dFdx, coarse not shown on the test driver
dFdxCoarse(vec2)	function (high_end)	servers/rendering/shader_language.cpp:3344	#1827			vec2	(vec2)	lowered: nearest form dFdx, coarse not shown on the test driver	lowered: nearest form dFdx, coarse not shown on the test driver
dFdxCoarse(vec3)	function (high_end)	servers/rendering/shader_language.cpp:3345	#1827			vec3	(vec3)	lowered: nearest form dFdx, coarse not shown on the test driver	lowered: nearest form dFdx, coarse not shown on the test driver
dFdxCoarse(vec4)	function (high_end)	servers/rendering/shader_language.cpp:3346	#1827			vec4	(vec4)	lowered: nearest form dFdx, coarse not shown on the test driver	lowered: nearest form dFdx, coarse not shown on the test driver
dFdxFine(float)	function (high_end)	servers/rendering/shader_language.cpp:3350	#1827			float	(float)	lowered: nearest form dFdx, fine not shown on the test driver	lowered: nearest form dFdx, fine not shown on the test driver
dFdxFine(vec2)	function (high_end)	servers/rendering/shader_language.cpp:3351	#1827			vec2	(vec2)	lowered: nearest form dFdx, fine not shown on the test driver	lowered: nearest form dFdx, fine not shown on the test driver
dFdxFine(vec3)	function (high_end)	servers/rendering/shader_language.cpp:3352	#1827			vec3	(vec3)	lowered: nearest form dFdx, fine not shown on the test driver	lowered: nearest form dFdx, fine not shown on the test driver
dFdxFine(vec4)	function (high_end)	servers/rendering/shader_language.cpp:3353	#1827			vec4	(vec4)	lowered: nearest form dFdx, fine not shown on the test driver	lowered: nearest form dFdx, fine not shown on the test driver
dFdy(float)	function	servers/rendering/shader_language.cpp:3357	#1827			float	(float)	native	native
dFdy(vec2)	function	servers/rendering/shader_language.cpp:3358	#1827			vec2	(vec2)	native	native
dFdy(vec3)	function	servers/rendering/shader_language.cpp:3359	#1827			vec3	(vec3)	native	native
dFdy(vec4)	function	servers/rendering/shader_language.cpp:3360	#1827			vec4	(vec4)	native	native
dFdyCoarse(float)	function (high_end)	servers/rendering/shader_language.cpp:3364	#1827			float	(float)	lowered: nearest form dFdy, coarse not shown on the test driver	lowered: nearest form dFdy, coarse not shown on the test driver
dFdyCoarse(vec2)	function (high_end)	servers/rendering/shader_language.cpp:3365	#1827			vec2	(vec2)	lowered: nearest form dFdy, coarse not shown on the test driver	lowered: nearest form dFdy, coarse not shown on the test driver
dFdyCoarse(vec3)	function (high_end)	servers/rendering/shader_language.cpp:3366	#1827			vec3	(vec3)	lowered: nearest form dFdy, coarse not shown on the test driver	lowered: nearest form dFdy, coarse not shown on the test driver
dFdyCoarse(vec4)	function (high_end)	servers/rendering/shader_language.cpp:3367	#1827			vec4	(vec4)	lowered: nearest form dFdy, coarse not shown on the test driver	lowered: nearest form dFdy, coarse not shown on the test driver
dFdyFine(float)	function (high_end)	servers/rendering/shader_language.cpp:3371	#1827			float	(float)	lowered: nearest form dFdy, fine not shown on the test driver	lowered: nearest form dFdy, fine not shown on the test driver
dFdyFine(vec2)	function (high_end)	servers/rendering/shader_language.cpp:3372	#1827			vec2	(vec2)	lowered: nearest form dFdy, fine not shown on the test driver	lowered: nearest form dFdy, fine not shown on the test driver
dFdyFine(vec3)	function (high_end)	servers/rendering/shader_language.cpp:3373	#1827			vec3	(vec3)	lowered: nearest form dFdy, fine not shown on the test driver	lowered: nearest form dFdy, fine not shown on the test driver
dFdyFine(vec4)	function (high_end)	servers/rendering/shader_language.cpp:3374	#1827			vec4	(vec4)	lowered: nearest form dFdy, fine not shown on the test driver	lowered: nearest form dFdy, fine not shown on the test driver
fwidth(float)	function	servers/rendering/shader_language.cpp:3378	#1827			float	(float)	native	native
fwidth(vec2)	function	servers/rendering/shader_language.cpp:3379	#1827			vec2	(vec2)	native	native
fwidth(vec3)	function	servers/rendering/shader_language.cpp:3380	#1827			vec3	(vec3)	native	native
fwidth(vec4)	function	servers/rendering/shader_language.cpp:3381	#1827			vec4	(vec4)	native	native
fwidthCoarse(float)	function (high_end)	servers/rendering/shader_language.cpp:3385	#1827			float	(float)	lowered: nearest form fwidth, coarse not shown on the test driver	lowered: nearest form fwidth, coarse not shown on the test driver
fwidthCoarse(vec2)	function (high_end)	servers/rendering/shader_language.cpp:3386	#1827			vec2	(vec2)	lowered: nearest form fwidth, coarse not shown on the test driver	lowered: nearest form fwidth, coarse not shown on the test driver
fwidthCoarse(vec3)	function (high_end)	servers/rendering/shader_language.cpp:3387	#1827			vec3	(vec3)	lowered: nearest form fwidth, coarse not shown on the test driver	lowered: nearest form fwidth, coarse not shown on the test driver
fwidthCoarse(vec4)	function (high_end)	servers/rendering/shader_language.cpp:3388	#1827			vec4	(vec4)	lowered: nearest form fwidth, coarse not shown on the test driver	lowered: nearest form fwidth, coarse not shown on the test driver
fwidthFine(float)	function (high_end)	servers/rendering/shader_language.cpp:3392	#1827			float	(float)	lowered: nearest form fwidth, fine not shown on the test driver	lowered: nearest form fwidth, fine not shown on the test driver
fwidthFine(vec2)	function (high_end)	servers/rendering/shader_language.cpp:3393	#1827			vec2	(vec2)	lowered: nearest form fwidth, fine not shown on the test driver	lowered: nearest form fwidth, fine not shown on the test driver
fwidthFine(vec3)	function (high_end)	servers/rendering/shader_language.cpp:3394	#1827			vec3	(vec3)	lowered: nearest form fwidth, fine not shown on the test driver	lowered: nearest form fwidth, fine not shown on the test driver
fwidthFine(vec4)	function (high_end)	servers/rendering/shader_language.cpp:3395	#1827			vec4	(vec4)	lowered: nearest form fwidth, fine not shown on the test driver	lowered: nearest form fwidth, fine not shown on the test driver
length[array]()	function	servers/rendering/shader_language.cpp:3400	#1824			int	()	native	native
fma(float,float,float)	function (high_end)	servers/rendering/shader_language.cpp:3405	#1827			float	(float,float,float)	lowered: nearest form a * b + c, which a driver may fuse	lowered: nearest form a * b + c, which a driver may fuse
fma(vec2,vec2,vec2)	function (high_end)	servers/rendering/shader_language.cpp:3406	#1827			vec2	(vec2,vec2,vec2)	lowered: nearest form a * b + c, which a driver may fuse	lowered: nearest form a * b + c, which a driver may fuse
fma(vec3,vec3,vec3)	function (high_end)	servers/rendering/shader_language.cpp:3407	#1827			vec3	(vec3,vec3,vec3)	lowered: nearest form a * b + c, which a driver may fuse	lowered: nearest form a * b + c, which a driver may fuse
fma(vec4,vec4,vec4)	function (high_end)	servers/rendering/shader_language.cpp:3408	#1827			vec4	(vec4,vec4,vec4)	lowered: nearest form a * b + c, which a driver may fuse	lowered: nearest form a * b + c, which a driver may fuse
packHalf2x16(vec2)	function	servers/rendering/shader_language.cpp:3412	#1827			uint	(vec2)	native	native
packUnorm2x16(vec2)	function	servers/rendering/shader_language.cpp:3413	#1827			uint	(vec2)	native	native
packSnorm2x16(vec2)	function	servers/rendering/shader_language.cpp:3414	#1827			uint	(vec2)	native	native
packUnorm4x8(vec4)	function	servers/rendering/shader_language.cpp:3415	#1827			uint	(vec4)	lowered: three's tsl_packUnorm4x8	untested (#1788)
packSnorm4x8(vec4)	function	servers/rendering/shader_language.cpp:3416	#1827			uint	(vec4)	lowered: three's tsl_packSnorm4x8	untested (#1788)
unpackHalf2x16(uint)	function	servers/rendering/shader_language.cpp:3418	#1827			vec2	(uint)	native	native
unpackUnorm2x16(uint)	function	servers/rendering/shader_language.cpp:3419	#1827			vec2	(uint)	native	native
unpackSnorm2x16(uint)	function	servers/rendering/shader_language.cpp:3420	#1827			vec2	(uint)	native	native
unpackUnorm4x8(uint)	function	servers/rendering/shader_language.cpp:3421	#1827			vec4	(uint)	lowered: three's tsl_unpackUnorm4x8	untested (#1788)
unpackSnorm4x8(uint)	function	servers/rendering/shader_language.cpp:3422	#1827			vec4	(uint)	lowered: three's tsl_unpackSnorm4x8	untested (#1788)
bitfieldExtract(int,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3426	#1827			int	(int,int,int)	lowered: shifts to the top and back	lowered: shifts to the top and back
bitfieldExtract(ivec2,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3427	#1827			ivec2	(ivec2,int,int)	lowered: shifts to the top and back	lowered: shifts to the top and back
bitfieldExtract(ivec3,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3428	#1827			ivec3	(ivec3,int,int)	lowered: shifts to the top and back	lowered: shifts to the top and back
bitfieldExtract(ivec4,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3429	#1827			ivec4	(ivec4,int,int)	lowered: shifts to the top and back	lowered: shifts to the top and back
bitfieldExtract(uint,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3431	#1827			uint	(uint,int,int)	lowered: shifts to the top and back	lowered: shifts to the top and back
bitfieldExtract(uvec2,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3432	#1827			uvec2	(uvec2,int,int)	lowered: shifts to the top and back	lowered: shifts to the top and back
bitfieldExtract(uvec3,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3433	#1827			uvec3	(uvec3,int,int)	lowered: shifts to the top and back	lowered: shifts to the top and back
bitfieldExtract(uvec4,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3434	#1827			uvec4	(uvec4,int,int)	lowered: shifts to the top and back	lowered: shifts to the top and back
bitfieldInsert(int,int,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3438	#1827			int	(int,int,int,int)	lowered: shifted mask	lowered: shifted mask
bitfieldInsert(ivec2,ivec2,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3439	#1827			ivec2	(ivec2,ivec2,int,int)	lowered: shifted mask	lowered: shifted mask
bitfieldInsert(ivec3,ivec3,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3440	#1827			ivec3	(ivec3,ivec3,int,int)	lowered: shifted mask	lowered: shifted mask
bitfieldInsert(ivec4,ivec4,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3441	#1827			ivec4	(ivec4,ivec4,int,int)	lowered: shifted mask	lowered: shifted mask
bitfieldInsert(uint,uint,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3443	#1827			uint	(uint,uint,int,int)	lowered: shifted mask	lowered: shifted mask
bitfieldInsert(uvec2,uvec2,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3444	#1827			uvec2	(uvec2,uvec2,int,int)	lowered: shifted mask	lowered: shifted mask
bitfieldInsert(uvec3,uvec3,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3445	#1827			uvec3	(uvec3,uvec3,int,int)	lowered: shifted mask	lowered: shifted mask
bitfieldInsert(uvec4,uvec4,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3446	#1827			uvec4	(uvec4,uvec4,int,int)	lowered: shifted mask	lowered: shifted mask
bitfieldReverse(int)	function (high_end)	servers/rendering/shader_language.cpp:3450	#1827			int	(int)	lowered: swaps of bits, pairs, nibbles, bytes and halves	lowered: swaps of bits, pairs, nibbles, bytes and halves
bitfieldReverse(ivec2)	function (high_end)	servers/rendering/shader_language.cpp:3451	#1827			ivec2	(ivec2)	lowered: swaps of bits, pairs, nibbles, bytes and halves	lowered: swaps of bits, pairs, nibbles, bytes and halves
bitfieldReverse(ivec3)	function (high_end)	servers/rendering/shader_language.cpp:3452	#1827			ivec3	(ivec3)	lowered: swaps of bits, pairs, nibbles, bytes and halves	lowered: swaps of bits, pairs, nibbles, bytes and halves
bitfieldReverse(ivec4)	function (high_end)	servers/rendering/shader_language.cpp:3453	#1827			ivec4	(ivec4)	lowered: swaps of bits, pairs, nibbles, bytes and halves	lowered: swaps of bits, pairs, nibbles, bytes and halves
bitfieldReverse(uint)	function (high_end)	servers/rendering/shader_language.cpp:3455	#1827			uint	(uint)	lowered: swaps of bits, pairs, nibbles, bytes and halves	lowered: swaps of bits, pairs, nibbles, bytes and halves
bitfieldReverse(uvec2)	function (high_end)	servers/rendering/shader_language.cpp:3456	#1827			uvec2	(uvec2)	lowered: swaps of bits, pairs, nibbles, bytes and halves	lowered: swaps of bits, pairs, nibbles, bytes and halves
bitfieldReverse(uvec3)	function (high_end)	servers/rendering/shader_language.cpp:3457	#1827			uvec3	(uvec3)	lowered: swaps of bits, pairs, nibbles, bytes and halves	lowered: swaps of bits, pairs, nibbles, bytes and halves
bitfieldReverse(uvec4)	function (high_end)	servers/rendering/shader_language.cpp:3458	#1827			uvec4	(uvec4)	lowered: swaps of bits, pairs, nibbles, bytes and halves	lowered: swaps of bits, pairs, nibbles, bytes and halves
bitCount(int)	function (high_end)	servers/rendering/shader_language.cpp:3462	#1827			int	(int)	lowered: sums of bit pairs, nibbles and bytes	lowered: sums of bit pairs, nibbles and bytes
bitCount(ivec2)	function (high_end)	servers/rendering/shader_language.cpp:3463	#1827			ivec2	(ivec2)	lowered: sums of bit pairs, nibbles and bytes	lowered: sums of bit pairs, nibbles and bytes
bitCount(ivec3)	function (high_end)	servers/rendering/shader_language.cpp:3464	#1827			ivec3	(ivec3)	lowered: sums of bit pairs, nibbles and bytes	lowered: sums of bit pairs, nibbles and bytes
bitCount(ivec4)	function (high_end)	servers/rendering/shader_language.cpp:3465	#1827			ivec4	(ivec4)	lowered: sums of bit pairs, nibbles and bytes	lowered: sums of bit pairs, nibbles and bytes
bitCount(uint)	function (high_end)	servers/rendering/shader_language.cpp:3467	#1827			uint	(uint)	lowered: sums of bit pairs, nibbles and bytes	lowered: sums of bit pairs, nibbles and bytes
bitCount(uvec2)	function (high_end)	servers/rendering/shader_language.cpp:3468	#1827			uvec2	(uvec2)	lowered: sums of bit pairs, nibbles and bytes	lowered: sums of bit pairs, nibbles and bytes
bitCount(uvec3)	function (high_end)	servers/rendering/shader_language.cpp:3469	#1827			uvec3	(uvec3)	lowered: sums of bit pairs, nibbles and bytes	lowered: sums of bit pairs, nibbles and bytes
bitCount(uvec4)	function (high_end)	servers/rendering/shader_language.cpp:3470	#1827			uvec4	(uvec4)	lowered: sums of bit pairs, nibbles and bytes	lowered: sums of bit pairs, nibbles and bytes
findLSB(int)	function (high_end)	servers/rendering/shader_language.cpp:3474	#1827			int	(int)	lowered: bit count below the lowest set bit	lowered: bit count below the lowest set bit
findLSB(ivec2)	function (high_end)	servers/rendering/shader_language.cpp:3475	#1827			ivec2	(ivec2)	lowered: bit count below the lowest set bit	lowered: bit count below the lowest set bit
findLSB(ivec3)	function (high_end)	servers/rendering/shader_language.cpp:3476	#1827			ivec3	(ivec3)	lowered: bit count below the lowest set bit	lowered: bit count below the lowest set bit
findLSB(ivec4)	function (high_end)	servers/rendering/shader_language.cpp:3477	#1827			ivec4	(ivec4)	lowered: bit count below the lowest set bit	lowered: bit count below the lowest set bit
findLSB(uint)	function (high_end)	servers/rendering/shader_language.cpp:3479	#1827			uint	(uint)	lowered: bit count below the lowest set bit	lowered: bit count below the lowest set bit
findLSB(uvec2)	function (high_end)	servers/rendering/shader_language.cpp:3480	#1827			uvec2	(uvec2)	lowered: bit count below the lowest set bit	lowered: bit count below the lowest set bit
findLSB(uvec3)	function (high_end)	servers/rendering/shader_language.cpp:3481	#1827			uvec3	(uvec3)	lowered: bit count below the lowest set bit	lowered: bit count below the lowest set bit
findLSB(uvec4)	function (high_end)	servers/rendering/shader_language.cpp:3482	#1827			uvec4	(uvec4)	lowered: bit count below the lowest set bit	lowered: bit count below the lowest set bit
findMSB(int)	function (high_end)	servers/rendering/shader_language.cpp:3486	#1827			int	(int)	lowered: bit count of the bits filled below the top	lowered: bit count of the bits filled below the top
findMSB(ivec2)	function (high_end)	servers/rendering/shader_language.cpp:3487	#1827			ivec2	(ivec2)	lowered: bit count of the bits filled below the top	lowered: bit count of the bits filled below the top
findMSB(ivec3)	function (high_end)	servers/rendering/shader_language.cpp:3488	#1827			ivec3	(ivec3)	lowered: bit count of the bits filled below the top	lowered: bit count of the bits filled below the top
findMSB(ivec4)	function (high_end)	servers/rendering/shader_language.cpp:3489	#1827			ivec4	(ivec4)	lowered: bit count of the bits filled below the top	lowered: bit count of the bits filled below the top
findMSB(uint)	function (high_end)	servers/rendering/shader_language.cpp:3491	#1827			uint	(uint)	lowered: bit count of the bits filled below the top	lowered: bit count of the bits filled below the top
findMSB(uvec2)	function (high_end)	servers/rendering/shader_language.cpp:3492	#1827			uvec2	(uvec2)	lowered: bit count of the bits filled below the top	lowered: bit count of the bits filled below the top
findMSB(uvec3)	function (high_end)	servers/rendering/shader_language.cpp:3493	#1827			uvec3	(uvec3)	lowered: bit count of the bits filled below the top	lowered: bit count of the bits filled below the top
findMSB(uvec4)	function (high_end)	servers/rendering/shader_language.cpp:3494	#1827			uvec4	(uvec4)	lowered: bit count of the bits filled below the top	lowered: bit count of the bits filled below the top
umulExtended(uint,uint,uint,uint)	function (high_end)	servers/rendering/shader_language.cpp:3498	#1827			void	(uint,uint,uint,uint)	lowered: products of 16-bit halves	lowered: products of 16-bit halves
umulExtended(uvec2,uvec2,uvec2,uvec2)	function (high_end)	servers/rendering/shader_language.cpp:3499	#1827			void	(uvec2,uvec2,uvec2,uvec2)	lowered: products of 16-bit halves	lowered: products of 16-bit halves
umulExtended(uvec3,uvec3,uvec3,uvec3)	function (high_end)	servers/rendering/shader_language.cpp:3500	#1827			void	(uvec3,uvec3,uvec3,uvec3)	lowered: products of 16-bit halves	lowered: products of 16-bit halves
umulExtended(uvec4,uvec4,uvec4,uvec4)	function (high_end)	servers/rendering/shader_language.cpp:3501	#1827			void	(uvec4,uvec4,uvec4,uvec4)	lowered: products of 16-bit halves	lowered: products of 16-bit halves
imulExtended(int,int,int,int)	function (high_end)	servers/rendering/shader_language.cpp:3505	#1827			void	(int,int,int,int)	lowered: products of 16-bit halves, less each negative operand	lowered: products of 16-bit halves, less each negative operand
imulExtended(ivec2,ivec2,ivec2,ivec2)	function (high_end)	servers/rendering/shader_language.cpp:3506	#1827			void	(ivec2,ivec2,ivec2,ivec2)	lowered: products of 16-bit halves, less each negative operand	lowered: products of 16-bit halves, less each negative operand
imulExtended(ivec3,ivec3,ivec3,ivec3)	function (high_end)	servers/rendering/shader_language.cpp:3507	#1827			void	(ivec3,ivec3,ivec3,ivec3)	lowered: products of 16-bit halves, less each negative operand	lowered: products of 16-bit halves, less each negative operand
imulExtended(ivec4,ivec4,ivec4,ivec4)	function (high_end)	servers/rendering/shader_language.cpp:3508	#1827			void	(ivec4,ivec4,ivec4,ivec4)	lowered: products of 16-bit halves, less each negative operand	lowered: products of 16-bit halves, less each negative operand
uaddCarry(uint,uint,uint)	function (high_end)	servers/rendering/shader_language.cpp:3512	#1827			uint	(uint,uint,uint)	lowered: wrapped sum and comparison	lowered: wrapped sum and comparison
uaddCarry(uvec2,uvec2,uvec2)	function (high_end)	servers/rendering/shader_language.cpp:3513	#1827			uvec2	(uvec2,uvec2,uvec2)	lowered: wrapped sum and comparison	lowered: wrapped sum and comparison
uaddCarry(uvec3,uvec3,uvec3)	function (high_end)	servers/rendering/shader_language.cpp:3514	#1827			uvec3	(uvec3,uvec3,uvec3)	lowered: wrapped sum and comparison	lowered: wrapped sum and comparison
uaddCarry(uvec4,uvec4,uvec4)	function (high_end)	servers/rendering/shader_language.cpp:3515	#1827			uvec4	(uvec4,uvec4,uvec4)	lowered: wrapped sum and comparison	lowered: wrapped sum and comparison
usubBorrow(uint,uint,uint)	function (high_end)	servers/rendering/shader_language.cpp:3519	#1827			uint	(uint,uint,uint)	lowered: wrapped difference and comparison	lowered: wrapped difference and comparison
usubBorrow(uvec2,uvec2,uvec2)	function (high_end)	servers/rendering/shader_language.cpp:3520	#1827			uvec2	(uvec2,uvec2,uvec2)	lowered: wrapped difference and comparison	lowered: wrapped difference and comparison
usubBorrow(uvec3,uvec3,uvec3)	function (high_end)	servers/rendering/shader_language.cpp:3521	#1827			uvec3	(uvec3,uvec3,uvec3)	lowered: wrapped difference and comparison	lowered: wrapped difference and comparison
usubBorrow(uvec4,uvec4,uvec4)	function (high_end)	servers/rendering/shader_language.cpp:3522	#1827			uvec4	(uvec4,uvec4,uvec4)	lowered: wrapped difference and comparison	lowered: wrapped difference and comparison
ldexp(float,int)	function (high_end)	servers/rendering/shader_language.cpp:3526	#1827			float	(float,int)	lowered: three products by powers of two	lowered: three products by powers of two
ldexp(vec2,ivec2)	function (high_end)	servers/rendering/shader_language.cpp:3527	#1827			vec2	(vec2,ivec2)	lowered: three products by powers of two	lowered: three products by powers of two
ldexp(vec3,ivec3)	function (high_end)	servers/rendering/shader_language.cpp:3528	#1827			vec3	(vec3,ivec3)	lowered: three products by powers of two	lowered: three products by powers of two
ldexp(vec4,ivec4)	function (high_end)	servers/rendering/shader_language.cpp:3529	#1827			vec4	(vec4,ivec4)	lowered: three products by powers of two	lowered: three products by powers of two
frexp(float,int)	function (high_end)	servers/rendering/shader_language.cpp:3533	#1827			float	(float,int)	lowered: exponent and fraction bits	lowered: exponent and fraction bits
frexp(vec2,ivec2)	function (high_end)	servers/rendering/shader_language.cpp:3534	#1827			vec2	(vec2,ivec2)	lowered: exponent and fraction bits	lowered: exponent and fraction bits
frexp(vec3,ivec3)	function (high_end)	servers/rendering/shader_language.cpp:3535	#1827			vec3	(vec3,ivec3)	lowered: exponent and fraction bits	lowered: exponent and fraction bits
frexp(vec4,ivec4)	function (high_end)	servers/rendering/shader_language.cpp:3536	#1827			vec4	(vec4,ivec4)	lowered: exponent and fraction bits	lowered: exponent and fraction bits
bvec2.xy	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
bvec2.rg	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
bvec2.st	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
ivec2.xy	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
ivec2.rg	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
ivec2.st	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
uvec2.xy	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
uvec2.rg	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
uvec2.st	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
vec2.xy	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
vec2.rg	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
vec2.st	swizzle	servers/rendering/shader_language.cpp:6877	#1823					native	native
bvec3.xyz	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
bvec3.rgb	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
bvec3.stp	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
ivec3.xyz	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
ivec3.rgb	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
ivec3.stp	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
uvec3.xyz	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
uvec3.rgb	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
uvec3.stp	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
vec3.xyz	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
vec3.rgb	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
vec3.stp	swizzle	servers/rendering/shader_language.cpp:6941	#1823					native	native
bvec4.xyzw	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
bvec4.rgba	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
bvec4.stpq	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
ivec4.xyzw	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
ivec4.rgba	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
ivec4.stpq	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
uvec4.xyzw	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
uvec4.rgba	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
uvec4.stpq	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
vec4.xyzw	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
vec4.rgba	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
vec4.stpq	swizzle	servers/rendering/shader_language.cpp:7008	#1823					native	native
shader_type spatial	shader head	servers/rendering/shader_types.cpp:523	#1794					native	native
shader_type canvas_item	shader head	servers/rendering/shader_types.cpp:524	#1794					native	native
shader_type particles	shader head	servers/rendering/shader_types.cpp:525	#1794					native	native
shader_type sky	shader head	servers/rendering/shader_types.cpp:526	#1794					native	native
shader_type fog	shader head	servers/rendering/shader_types.cpp:527	#1794					native	native
spatial.global.TIME	built-in (read only)	servers/rendering/shader_types.cpp:79	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.global.EXPOSURE	built-in (read only)	servers/rendering/shader_types.cpp:80	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.global.IN_SHADOW_PASS	built-in (read only)	servers/rendering/shader_types.cpp:81	#1831	forward_clustered/scene_forward_clustered.glsl		bool		native	native
spatial.constants.PI	built-in (read only)	servers/rendering/shader_types.cpp:82	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.constants.TAU	built-in (read only)	servers/rendering/shader_types.cpp:83	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.constants.E	built-in (read only)	servers/rendering/shader_types.cpp:84	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.constants.OUTPUT_IS_SRGB	built-in (read only)	servers/rendering/shader_types.cpp:85	#1831	forward_clustered/scene_forward_clustered.glsl		bool		native	native
spatial.constants.CLIP_SPACE_FAR	built-in (read only)	servers/rendering/shader_types.cpp:86	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.constants.IS_MULTIVIEW	built-in (read only)	servers/rendering/shader_types.cpp:87	#1831	forward_clustered/scene_forward_clustered.glsl		bool		native	native
spatial.vertex.VERTEX	built-in	servers/rendering/shader_types.cpp:89	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.vertex.NORMAL	built-in	servers/rendering/shader_types.cpp:90	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.vertex.TANGENT	built-in	servers/rendering/shader_types.cpp:91	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.vertex.BINORMAL	built-in	servers/rendering/shader_types.cpp:92	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.vertex.POSITION	built-in	servers/rendering/shader_types.cpp:93	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.vertex.UV	built-in	servers/rendering/shader_types.cpp:94	#1831	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.vertex.UV2	built-in	servers/rendering/shader_types.cpp:95	#1831	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.vertex.COLOR	built-in	servers/rendering/shader_types.cpp:96	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.vertex.POINT_SIZE	built-in	servers/rendering/shader_types.cpp:97	#2001	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.vertex.Z_CLIP_SCALE	built-in	servers/rendering/shader_types.cpp:98	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.vertex.INSTANCE_ID	built-in (read only)	servers/rendering/shader_types.cpp:99	#1831	forward_clustered/scene_forward_clustered.glsl		int		native	native
spatial.vertex.INSTANCE_CUSTOM	built-in (read only)	servers/rendering/shader_types.cpp:100	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.vertex.VERTEX_ID	built-in (read only)	servers/rendering/shader_types.cpp:101	#1831	forward_clustered/scene_forward_clustered.glsl		int		native	native
spatial.vertex.ROUGHNESS	built-in	servers/rendering/shader_types.cpp:102	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.vertex.BONE_INDICES	built-in (read only)	servers/rendering/shader_types.cpp:103	#1831	forward_clustered/scene_forward_clustered.glsl		uvec4		native	native
spatial.vertex.BONE_WEIGHTS	built-in (read only)	servers/rendering/shader_types.cpp:104	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.vertex.CUSTOM0	built-in (read only)	servers/rendering/shader_types.cpp:105	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.vertex.CUSTOM1	built-in (read only)	servers/rendering/shader_types.cpp:106	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.vertex.CUSTOM2	built-in (read only)	servers/rendering/shader_types.cpp:107	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.vertex.CUSTOM3	built-in (read only)	servers/rendering/shader_types.cpp:108	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.vertex.MODEL_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:113	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.vertex.MODEL_NORMAL_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:114	#1831	forward_clustered/scene_forward_clustered.glsl		mat3		native	native
spatial.vertex.VIEW_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:115	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.vertex.INV_VIEW_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:116	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.vertex.PROJECTION_MATRIX	built-in	servers/rendering/shader_types.cpp:117	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.vertex.INV_PROJECTION_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:118	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.vertex.MODELVIEW_MATRIX	built-in	servers/rendering/shader_types.cpp:119	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.vertex.MODELVIEW_NORMAL_MATRIX	built-in	servers/rendering/shader_types.cpp:120	#1831	forward_clustered/scene_forward_clustered.glsl		mat3		native	native
spatial.vertex.VIEWPORT_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:121	#1831	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.vertex.MAIN_CAM_INV_VIEW_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:122	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.vertex.NODE_POSITION_WORLD	built-in (read only)	servers/rendering/shader_types.cpp:124	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.vertex.CAMERA_POSITION_WORLD	built-in (read only)	servers/rendering/shader_types.cpp:125	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.vertex.CAMERA_DIRECTION_WORLD	built-in (read only)	servers/rendering/shader_types.cpp:126	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.vertex.CAMERA_VISIBLE_LAYERS	built-in (read only)	servers/rendering/shader_types.cpp:127	#1831	forward_clustered/scene_forward_clustered.glsl		uint		native	native
spatial.vertex.NODE_POSITION_VIEW	built-in (read only)	servers/rendering/shader_types.cpp:128	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.vertex.VIEW_INDEX	built-in (read only)	servers/rendering/shader_types.cpp:130	#1831	forward_clustered/scene_forward_clustered.glsl		int		native	native
spatial.vertex.VIEW_MONO_LEFT	built-in (read only)	servers/rendering/shader_types.cpp:131	#1831	forward_clustered/scene_forward_clustered.glsl		int		native	native
spatial.vertex.VIEW_RIGHT	built-in (read only)	servers/rendering/shader_types.cpp:132	#1831	forward_clustered/scene_forward_clustered.glsl		int		native	native
spatial.vertex.EYE_OFFSET	built-in (read only)	servers/rendering/shader_types.cpp:133	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.VERTEX	built-in (read only)	servers/rendering/shader_types.cpp:135	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.LIGHT_VERTEX	built-in	servers/rendering/shader_types.cpp:136	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.FRAGCOORD	built-in (read only)	servers/rendering/shader_types.cpp:137	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.fragment.FRONT_FACING	built-in (read only)	servers/rendering/shader_types.cpp:138	#1831	forward_clustered/scene_forward_clustered.glsl		bool		native	native
spatial.fragment.NORMAL	built-in	servers/rendering/shader_types.cpp:139	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.TANGENT	built-in	servers/rendering/shader_types.cpp:140	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.BINORMAL	built-in	servers/rendering/shader_types.cpp:141	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.VIEW	built-in (read only)	servers/rendering/shader_types.cpp:142	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.NORMAL_MAP	built-in	servers/rendering/shader_types.cpp:143	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.NORMAL_MAP_DEPTH	built-in	servers/rendering/shader_types.cpp:144	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.BENT_NORMAL_MAP	built-in	servers/rendering/shader_types.cpp:145	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.UV	built-in (read only)	servers/rendering/shader_types.cpp:146	#1831	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.fragment.UV2	built-in (read only)	servers/rendering/shader_types.cpp:147	#1831	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.fragment.COLOR	built-in (read only)	servers/rendering/shader_types.cpp:148	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.fragment.ALBEDO	built-in	servers/rendering/shader_types.cpp:149	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.PREMUL_ALPHA_FACTOR	built-in	servers/rendering/shader_types.cpp:150	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.ALPHA	built-in	servers/rendering/shader_types.cpp:151	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.METALLIC	built-in	servers/rendering/shader_types.cpp:152	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.SPECULAR	built-in	servers/rendering/shader_types.cpp:153	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.ROUGHNESS	built-in	servers/rendering/shader_types.cpp:154	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.RIM	built-in	servers/rendering/shader_types.cpp:155	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.RIM_TINT	built-in	servers/rendering/shader_types.cpp:156	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.CLEARCOAT	built-in	servers/rendering/shader_types.cpp:157	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.CLEARCOAT_ROUGHNESS	built-in	servers/rendering/shader_types.cpp:158	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.ANISOTROPY	built-in	servers/rendering/shader_types.cpp:159	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.ANISOTROPY_FLOW	built-in	servers/rendering/shader_types.cpp:160	#1831	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.fragment.SSS_STRENGTH	built-in	servers/rendering/shader_types.cpp:161	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.SSS_TRANSMITTANCE_COLOR	built-in	servers/rendering/shader_types.cpp:162	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.fragment.SSS_TRANSMITTANCE_DEPTH	built-in	servers/rendering/shader_types.cpp:163	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.SSS_TRANSMITTANCE_BOOST	built-in	servers/rendering/shader_types.cpp:164	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.BACKLIGHT	built-in	servers/rendering/shader_types.cpp:165	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.AO	built-in	servers/rendering/shader_types.cpp:166	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.AO_LIGHT_AFFECT	built-in	servers/rendering/shader_types.cpp:167	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.EMISSION	built-in	servers/rendering/shader_types.cpp:168	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.DEPTH	built-in	servers/rendering/shader_types.cpp:169	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.SCREEN_UV	built-in (read only)	servers/rendering/shader_types.cpp:170	#1831	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.fragment.POINT_COORD	built-in (read only)	servers/rendering/shader_types.cpp:171	#2001	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.fragment.NODE_POSITION_WORLD	built-in (read only)	servers/rendering/shader_types.cpp:173	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.CAMERA_POSITION_WORLD	built-in (read only)	servers/rendering/shader_types.cpp:174	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.CAMERA_DIRECTION_WORLD	built-in (read only)	servers/rendering/shader_types.cpp:175	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.CAMERA_VISIBLE_LAYERS	built-in (read only)	servers/rendering/shader_types.cpp:176	#1831	forward_clustered/scene_forward_clustered.glsl		uint		native	native
spatial.fragment.NODE_POSITION_VIEW	built-in (read only)	servers/rendering/shader_types.cpp:177	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.VIEW_INDEX	built-in (read only)	servers/rendering/shader_types.cpp:179	#1831	forward_clustered/scene_forward_clustered.glsl		int		native	native
spatial.fragment.VIEW_MONO_LEFT	built-in (read only)	servers/rendering/shader_types.cpp:180	#1831	forward_clustered/scene_forward_clustered.glsl		int		native	native
spatial.fragment.VIEW_RIGHT	built-in (read only)	servers/rendering/shader_types.cpp:181	#1831	forward_clustered/scene_forward_clustered.glsl		int		native	native
spatial.fragment.EYE_OFFSET	built-in (read only)	servers/rendering/shader_types.cpp:182	#1831	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.fragment.MODEL_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:184	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.fragment.MODEL_NORMAL_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:185	#1831	forward_clustered/scene_forward_clustered.glsl		mat3		native	native
spatial.fragment.VIEW_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:186	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.fragment.INV_VIEW_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:187	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.fragment.PROJECTION_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:188	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.fragment.INV_PROJECTION_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:189	#1831	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.fragment.VIEWPORT_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:190	#1831	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.fragment.FOG	built-in	servers/rendering/shader_types.cpp:191	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.fragment.RADIANCE	built-in	servers/rendering/shader_types.cpp:192	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.fragment.IRRADIANCE	built-in	servers/rendering/shader_types.cpp:193	#1831	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.fragment.ALPHA_SCISSOR_THRESHOLD	built-in	servers/rendering/shader_types.cpp:197	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.ALPHA_HASH_SCALE	built-in	servers/rendering/shader_types.cpp:198	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.ALPHA_ANTIALIASING_EDGE	built-in	servers/rendering/shader_types.cpp:199	#1831	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.fragment.ALPHA_TEXTURE_COORDINATE	built-in	servers/rendering/shader_types.cpp:200	#1831	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.light.MODEL_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:202	#1453	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.light.VIEW_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:203	#1453	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.light.INV_VIEW_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:204	#1453	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.light.PROJECTION_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:205	#1453	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.light.INV_PROJECTION_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:206	#1453	forward_clustered/scene_forward_clustered.glsl		mat4		native	native
spatial.light.VIEWPORT_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:207	#1453	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.light.FRAGCOORD	built-in (read only)	servers/rendering/shader_types.cpp:209	#1453	forward_clustered/scene_forward_clustered.glsl		vec4		native	native
spatial.light.NORMAL	built-in (read only)	servers/rendering/shader_types.cpp:210	#1453	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.light.UV	built-in (read only)	servers/rendering/shader_types.cpp:211	#1453	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.light.UV2	built-in (read only)	servers/rendering/shader_types.cpp:212	#1453	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
spatial.light.VIEW	built-in (read only)	servers/rendering/shader_types.cpp:213	#1453	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.light.SPECULAR_AMOUNT	built-in (read only)	servers/rendering/shader_types.cpp:214	#1453	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.light.LIGHT	built-in (read only)	servers/rendering/shader_types.cpp:215	#1453	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.light.LIGHT_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:216	#1453	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.light.LIGHT_IS_DIRECTIONAL	built-in (read only)	servers/rendering/shader_types.cpp:217	#1453	forward_clustered/scene_forward_clustered.glsl		bool		native	native
spatial.light.ATTENUATION	built-in (read only)	servers/rendering/shader_types.cpp:218	#1453	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.light.ALBEDO	built-in (read only)	servers/rendering/shader_types.cpp:219	#1453	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.light.BACKLIGHT	built-in (read only)	servers/rendering/shader_types.cpp:220	#1453	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.light.METALLIC	built-in (read only)	servers/rendering/shader_types.cpp:221	#1453	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.light.ROUGHNESS	built-in (read only)	servers/rendering/shader_types.cpp:222	#1453	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.light.DIFFUSE_LIGHT	built-in	servers/rendering/shader_types.cpp:223	#1453	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.light.SPECULAR_LIGHT	built-in	servers/rendering/shader_types.cpp:224	#1453	forward_clustered/scene_forward_clustered.glsl		vec3		native	native
spatial.light.ALPHA	built-in	servers/rendering/shader_types.cpp:225	#1453	forward_clustered/scene_forward_clustered.glsl		float		native	native
spatial.light.SCREEN_UV	built-in (read only)	servers/rendering/shader_types.cpp:226	#1453	forward_clustered/scene_forward_clustered.glsl		vec2		native	native
canvas_item.global.TIME	built-in (read only)	servers/rendering/shader_types.cpp:264	#686	canvas.glsl		float		native	native
canvas_item.constants.PI	built-in (read only)	servers/rendering/shader_types.cpp:265	#686	canvas.glsl		float		native	native
canvas_item.constants.TAU	built-in (read only)	servers/rendering/shader_types.cpp:266	#686	canvas.glsl		float		native	native
canvas_item.constants.E	built-in (read only)	servers/rendering/shader_types.cpp:267	#686	canvas.glsl		float		native	native
canvas_item.vertex.VERTEX	built-in	servers/rendering/shader_types.cpp:269	#686	canvas.glsl		vec2		native	native
canvas_item.vertex.UV	built-in	servers/rendering/shader_types.cpp:270	#686	canvas.glsl		vec2		native	native
canvas_item.vertex.COLOR	built-in	servers/rendering/shader_types.cpp:271	#686	canvas.glsl		vec4		native	native
canvas_item.vertex.POINT_SIZE	built-in	servers/rendering/shader_types.cpp:272	#686	canvas.glsl		float		native	native
canvas_item.vertex.MODEL_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:274	#686	canvas.glsl		mat4		native	native
canvas_item.vertex.CANVAS_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:275	#686	canvas.glsl		mat4		native	native
canvas_item.vertex.SCREEN_MATRIX	built-in (read only)	servers/rendering/shader_types.cpp:276	#686	canvas.glsl		mat4		native	native
canvas_item.vertex.INSTANCE_CUSTOM	built-in (read only)	servers/rendering/shader_types.cpp:277	#686	canvas.glsl		vec4		native	native
canvas_item.vertex.INSTANCE_ID	built-in (read only)	servers/rendering/shader_types.cpp:278	#686	canvas.glsl		int		native	native
canvas_item.vertex.VERTEX_ID	built-in (read only)	servers/rendering/shader_types.cpp:279	#686	canvas.glsl		int		native	native
canvas_item.vertex.AT_LIGHT_PASS	built-in (read only)	servers/rendering/shader_types.cpp:280	#686	canvas.glsl		bool		native	native
canvas_item.vertex.TEXTURE_PIXEL_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:281	#686	canvas.glsl		vec2		native	native
canvas_item.vertex.CUSTOM0	built-in (read only)	servers/rendering/shader_types.cpp:282	#686	canvas.glsl		vec4		native	native
canvas_item.vertex.CUSTOM1	built-in (read only)	servers/rendering/shader_types.cpp:283	#686	canvas.glsl		vec4		native	native
canvas_item.fragment.VERTEX	built-in	servers/rendering/shader_types.cpp:287	#686	canvas.glsl		vec2		native	native
canvas_item.fragment.SHADOW_VERTEX	built-in	servers/rendering/shader_types.cpp:288	#686	canvas.glsl		vec2		native	native
canvas_item.fragment.LIGHT_VERTEX	built-in	servers/rendering/shader_types.cpp:289	#686	canvas.glsl		vec3		native	native
canvas_item.fragment.FRAGCOORD	built-in (read only)	servers/rendering/shader_types.cpp:290	#686	canvas.glsl		vec4		native	native
canvas_item.fragment.NORMAL	built-in	servers/rendering/shader_types.cpp:291	#686	canvas.glsl		vec3		native	native
canvas_item.fragment.NORMAL_MAP	built-in	servers/rendering/shader_types.cpp:292	#686	canvas.glsl		vec3		native	native
canvas_item.fragment.NORMAL_MAP_DEPTH	built-in	servers/rendering/shader_types.cpp:293	#686	canvas.glsl		float		native	native
canvas_item.fragment.UV	built-in (read only)	servers/rendering/shader_types.cpp:294	#686	canvas.glsl		vec2		native	native
canvas_item.fragment.COLOR	built-in	servers/rendering/shader_types.cpp:295	#686	canvas.glsl		vec4		native	native
canvas_item.fragment.TEXTURE	built-in (read only)	servers/rendering/shader_types.cpp:296	#686	canvas.glsl		sampler2D		native	native
canvas_item.fragment.TEXTURE_PIXEL_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:297	#686	canvas.glsl		vec2		native	native
canvas_item.fragment.NORMAL_TEXTURE	built-in (read only)	servers/rendering/shader_types.cpp:298	#686	canvas.glsl		sampler2D		native	native
canvas_item.fragment.SPECULAR_SHININESS_TEXTURE	built-in (read only)	servers/rendering/shader_types.cpp:299	#686	canvas.glsl		sampler2D		native	native
canvas_item.fragment.SPECULAR_SHININESS	built-in (read only)	servers/rendering/shader_types.cpp:300	#686	canvas.glsl		vec4		native	native
canvas_item.fragment.SCREEN_UV	built-in (read only)	servers/rendering/shader_types.cpp:301	#686	canvas.glsl		vec2		native	native
canvas_item.fragment.REGION_RECT	built-in (read only)	servers/rendering/shader_types.cpp:302	#686	canvas.glsl		vec4		native	native
canvas_item.fragment.SCREEN_PIXEL_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:303	#686	canvas.glsl		vec2		native	native
canvas_item.fragment.POINT_COORD	built-in (read only)	servers/rendering/shader_types.cpp:304	#686	canvas.glsl		vec2		native	native
canvas_item.fragment.AT_LIGHT_PASS	built-in (read only)	servers/rendering/shader_types.cpp:305	#686	canvas.glsl		bool		native	native
canvas_item.light.FRAGCOORD	built-in (read only)	servers/rendering/shader_types.cpp:332	#686	canvas.glsl		vec4		native	native
canvas_item.light.NORMAL	built-in (read only)	servers/rendering/shader_types.cpp:333	#686	canvas.glsl		vec3		native	native
canvas_item.light.COLOR	built-in (read only)	servers/rendering/shader_types.cpp:334	#686	canvas.glsl		vec4		native	native
canvas_item.light.UV	built-in (read only)	servers/rendering/shader_types.cpp:335	#686	canvas.glsl		vec2		native	native
canvas_item.light.SPECULAR_SHININESS	built-in (read only)	servers/rendering/shader_types.cpp:336	#686	canvas.glsl		vec4		native	native
canvas_item.light.LIGHT_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:337	#686	canvas.glsl		vec4		native	native
canvas_item.light.LIGHT_POSITION	built-in (read only)	servers/rendering/shader_types.cpp:338	#686	canvas.glsl		vec3		native	native
canvas_item.light.LIGHT_DIRECTION	built-in (read only)	servers/rendering/shader_types.cpp:339	#686	canvas.glsl		vec3		native	native
canvas_item.light.LIGHT_ENERGY	built-in (read only)	servers/rendering/shader_types.cpp:340	#686	canvas.glsl		float		native	native
canvas_item.light.LIGHT_IS_DIRECTIONAL	built-in (read only)	servers/rendering/shader_types.cpp:341	#686	canvas.glsl		bool		native	native
canvas_item.light.LIGHT_VERTEX	built-in (read only)	servers/rendering/shader_types.cpp:342	#686	canvas.glsl		vec3		native	native
canvas_item.light.LIGHT	built-in	servers/rendering/shader_types.cpp:343	#686	canvas.glsl		vec4		native	native
canvas_item.light.SHADOW_MODULATE	built-in	servers/rendering/shader_types.cpp:344	#686	canvas.glsl		vec4		native	native
canvas_item.light.SCREEN_UV	built-in (read only)	servers/rendering/shader_types.cpp:345	#686	canvas.glsl		vec2		native	native
canvas_item.light.TEXTURE	built-in (read only)	servers/rendering/shader_types.cpp:346	#686	canvas.glsl		sampler2D		native	native
canvas_item.light.TEXTURE_PIXEL_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:347	#686	canvas.glsl		vec2		native	native
canvas_item.light.POINT_COORD	built-in (read only)	servers/rendering/shader_types.cpp:348	#686	canvas.glsl		vec2		native	native
particles.global.TIME	built-in (read only)	servers/rendering/shader_types.cpp:363	#1726	particles.glsl		float		native	native
particles.constants.PI	built-in (read only)	servers/rendering/shader_types.cpp:364	#1726	particles.glsl		float		native	native
particles.constants.TAU	built-in (read only)	servers/rendering/shader_types.cpp:365	#1726	particles.glsl		float		native	native
particles.constants.E	built-in (read only)	servers/rendering/shader_types.cpp:366	#1726	particles.glsl		float		native	native
particles.start.COLOR	built-in	servers/rendering/shader_types.cpp:368	#1726	particles.glsl		vec4		native	native
particles.start.VELOCITY	built-in	servers/rendering/shader_types.cpp:369	#1726	particles.glsl		vec3		native	native
particles.start.MASS	built-in	servers/rendering/shader_types.cpp:370	#1726	particles.glsl		float		native	native
particles.start.ACTIVE	built-in	servers/rendering/shader_types.cpp:371	#1726	particles.glsl		bool		native	native
particles.start.CUSTOM	built-in	servers/rendering/shader_types.cpp:372	#1726	particles.glsl		vec4		native	native
particles.start.USERDATA1	built-in	servers/rendering/shader_types.cpp:373	#1726	particles.glsl		vec4		native	native
particles.start.USERDATA2	built-in	servers/rendering/shader_types.cpp:374	#1726	particles.glsl		vec4		native	native
particles.start.USERDATA3	built-in	servers/rendering/shader_types.cpp:375	#1726	particles.glsl		vec4		native	native
particles.start.USERDATA4	built-in	servers/rendering/shader_types.cpp:376	#1726	particles.glsl		vec4		native	native
particles.start.USERDATA5	built-in	servers/rendering/shader_types.cpp:377	#1726	particles.glsl		vec4		native	native
particles.start.USERDATA6	built-in	servers/rendering/shader_types.cpp:378	#1726	particles.glsl		vec4		native	native
particles.start.TRANSFORM	built-in	servers/rendering/shader_types.cpp:379	#1726	particles.glsl		mat4		native	native
particles.start.LIFETIME	built-in (read only)	servers/rendering/shader_types.cpp:380	#1726	particles.glsl		float		native	native
particles.start.DELTA	built-in (read only)	servers/rendering/shader_types.cpp:381	#1726	particles.glsl		float		native	native
particles.start.NUMBER	built-in (read only)	servers/rendering/shader_types.cpp:382	#1726	particles.glsl		uint		native	native
particles.start.INDEX	built-in (read only)	servers/rendering/shader_types.cpp:383	#1726	particles.glsl		uint		native	native
particles.start.EMISSION_TRANSFORM	built-in (read only)	servers/rendering/shader_types.cpp:384	#1726	particles.glsl		mat4		native	native
particles.start.EMITTER_VELOCITY	built-in (read only)	servers/rendering/shader_types.cpp:385	#1726	particles.glsl		vec3		native	native
particles.start.INTERPOLATE_TO_END	built-in (read only)	servers/rendering/shader_types.cpp:386	#1726	particles.glsl		float		native	native
particles.start.RANDOM_SEED	built-in (read only)	servers/rendering/shader_types.cpp:387	#1726	particles.glsl		uint		native	native
particles.start.FLAG_EMIT_POSITION	built-in (read only)	servers/rendering/shader_types.cpp:388	#1726	particles.glsl		uint		native	native
particles.start.FLAG_EMIT_ROT_SCALE	built-in (read only)	servers/rendering/shader_types.cpp:389	#1726	particles.glsl		uint		native	native
particles.start.FLAG_EMIT_VELOCITY	built-in (read only)	servers/rendering/shader_types.cpp:390	#1726	particles.glsl		uint		native	native
particles.start.FLAG_EMIT_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:391	#1726	particles.glsl		uint		native	native
particles.start.FLAG_EMIT_CUSTOM	built-in (read only)	servers/rendering/shader_types.cpp:392	#1726	particles.glsl		uint		native	native
particles.start.RESTART_POSITION	built-in (read only)	servers/rendering/shader_types.cpp:393	#1726	particles.glsl		bool		native	native
particles.start.RESTART_ROT_SCALE	built-in (read only)	servers/rendering/shader_types.cpp:394	#1726	particles.glsl		bool		native	native
particles.start.RESTART_VELOCITY	built-in (read only)	servers/rendering/shader_types.cpp:395	#1726	particles.glsl		bool		native	native
particles.start.RESTART_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:396	#1726	particles.glsl		bool		native	native
particles.start.RESTART_CUSTOM	built-in (read only)	servers/rendering/shader_types.cpp:397	#1726	particles.glsl		bool		native	native
particles.start.AMOUNT_RATIO	built-in (read only)	servers/rendering/shader_types.cpp:398	#1726	particles.glsl		float		native	native
particles.process.COLOR	built-in	servers/rendering/shader_types.cpp:401	#1726	particles.glsl		vec4		native	native
particles.process.VELOCITY	built-in	servers/rendering/shader_types.cpp:402	#1726	particles.glsl		vec3		native	native
particles.process.MASS	built-in	servers/rendering/shader_types.cpp:403	#1726	particles.glsl		float		native	native
particles.process.ACTIVE	built-in	servers/rendering/shader_types.cpp:404	#1726	particles.glsl		bool		native	native
particles.process.RESTART	built-in (read only)	servers/rendering/shader_types.cpp:405	#1726	particles.glsl		bool		native	native
particles.process.CUSTOM	built-in	servers/rendering/shader_types.cpp:406	#1726	particles.glsl		vec4		native	native
particles.process.USERDATA1	built-in	servers/rendering/shader_types.cpp:407	#1726	particles.glsl		vec4		native	native
particles.process.USERDATA2	built-in	servers/rendering/shader_types.cpp:408	#1726	particles.glsl		vec4		native	native
particles.process.USERDATA3	built-in	servers/rendering/shader_types.cpp:409	#1726	particles.glsl		vec4		native	native
particles.process.USERDATA4	built-in	servers/rendering/shader_types.cpp:410	#1726	particles.glsl		vec4		native	native
particles.process.USERDATA5	built-in	servers/rendering/shader_types.cpp:411	#1726	particles.glsl		vec4		native	native
particles.process.USERDATA6	built-in	servers/rendering/shader_types.cpp:412	#1726	particles.glsl		vec4		native	native
particles.process.TRANSFORM	built-in	servers/rendering/shader_types.cpp:413	#1726	particles.glsl		mat4		native	native
particles.process.LIFETIME	built-in (read only)	servers/rendering/shader_types.cpp:414	#1726	particles.glsl		float		native	native
particles.process.DELTA	built-in (read only)	servers/rendering/shader_types.cpp:415	#1726	particles.glsl		float		native	native
particles.process.NUMBER	built-in (read only)	servers/rendering/shader_types.cpp:416	#1726	particles.glsl		uint		native	native
particles.process.INDEX	built-in (read only)	servers/rendering/shader_types.cpp:417	#1726	particles.glsl		uint		native	native
particles.process.EMISSION_TRANSFORM	built-in (read only)	servers/rendering/shader_types.cpp:418	#1726	particles.glsl		mat4		native	native
particles.process.EMITTER_VELOCITY	built-in (read only)	servers/rendering/shader_types.cpp:419	#1726	particles.glsl		vec3		native	native
particles.process.INTERPOLATE_TO_END	built-in (read only)	servers/rendering/shader_types.cpp:420	#1726	particles.glsl		float		native	native
particles.process.RANDOM_SEED	built-in (read only)	servers/rendering/shader_types.cpp:421	#1726	particles.glsl		uint		native	native
particles.process.FLAG_EMIT_POSITION	built-in (read only)	servers/rendering/shader_types.cpp:422	#1726	particles.glsl		uint		native	native
particles.process.FLAG_EMIT_ROT_SCALE	built-in (read only)	servers/rendering/shader_types.cpp:423	#1726	particles.glsl		uint		native	native
particles.process.FLAG_EMIT_VELOCITY	built-in (read only)	servers/rendering/shader_types.cpp:424	#1726	particles.glsl		uint		native	native
particles.process.FLAG_EMIT_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:425	#1726	particles.glsl		uint		native	native
particles.process.FLAG_EMIT_CUSTOM	built-in (read only)	servers/rendering/shader_types.cpp:426	#1726	particles.glsl		uint		native	native
particles.process.COLLIDED	built-in (read only)	servers/rendering/shader_types.cpp:427	#1726	particles.glsl		bool		native	native
particles.process.COLLISION_NORMAL	built-in (read only)	servers/rendering/shader_types.cpp:428	#1726	particles.glsl		vec3		native	native
particles.process.COLLISION_DEPTH	built-in (read only)	servers/rendering/shader_types.cpp:429	#1726	particles.glsl		float		native	native
particles.process.ATTRACTOR_FORCE	built-in (read only)	servers/rendering/shader_types.cpp:430	#1726	particles.glsl		vec3		native	native
particles.process.AMOUNT_RATIO	built-in (read only)	servers/rendering/shader_types.cpp:431	#1726	particles.glsl		float		native	native
sky.global.TIME	built-in (read only)	servers/rendering/shader_types.cpp:456	#1794	environment/sky.glsl		float		native	native
sky.constants.PI	built-in (read only)	servers/rendering/shader_types.cpp:457	#1665	environment/sky.glsl		float		native	native
sky.constants.TAU	built-in (read only)	servers/rendering/shader_types.cpp:458	#1665	environment/sky.glsl		float		native	native
sky.constants.E	built-in (read only)	servers/rendering/shader_types.cpp:459	#1665	environment/sky.glsl		float		native	native
sky.global.POSITION	built-in (read only)	servers/rendering/shader_types.cpp:460	#1665	environment/sky.glsl		vec3		native	native
sky.global.RADIANCE	built-in (read only)	servers/rendering/shader_types.cpp:461	#1665	environment/sky.glsl		samplerCube		native	native
sky.global.AT_HALF_RES_PASS	built-in (read only)	servers/rendering/shader_types.cpp:462	#1666	environment/sky.glsl		bool		native	native
sky.global.AT_QUARTER_RES_PASS	built-in (read only)	servers/rendering/shader_types.cpp:463	#1666	environment/sky.glsl		bool		native	native
sky.global.AT_CUBEMAP_PASS	built-in (read only)	servers/rendering/shader_types.cpp:464	#1666	environment/sky.glsl		bool		native	native
sky.global.LIGHT0_ENABLED	built-in (read only)	servers/rendering/shader_types.cpp:465	#1666	environment/sky.glsl		bool		native	native
sky.global.LIGHT0_DIRECTION	built-in (read only)	servers/rendering/shader_types.cpp:466	#1666	environment/sky.glsl		vec3		native	native
sky.global.LIGHT0_ENERGY	built-in (read only)	servers/rendering/shader_types.cpp:467	#1666	environment/sky.glsl		float		native	native
sky.global.LIGHT0_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:468	#1666	environment/sky.glsl		vec3		native	native
sky.global.LIGHT0_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:469	#1666	environment/sky.glsl		float		native	native
sky.global.LIGHT1_ENABLED	built-in (read only)	servers/rendering/shader_types.cpp:470	#1666	environment/sky.glsl		bool		native	native
sky.global.LIGHT1_DIRECTION	built-in (read only)	servers/rendering/shader_types.cpp:471	#1666	environment/sky.glsl		vec3		native	native
sky.global.LIGHT1_ENERGY	built-in (read only)	servers/rendering/shader_types.cpp:472	#1666	environment/sky.glsl		float		native	native
sky.global.LIGHT1_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:473	#1666	environment/sky.glsl		vec3		native	native
sky.global.LIGHT1_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:474	#1666	environment/sky.glsl		float		native	native
sky.global.LIGHT2_ENABLED	built-in (read only)	servers/rendering/shader_types.cpp:475	#1666	environment/sky.glsl		bool		native	native
sky.global.LIGHT2_DIRECTION	built-in (read only)	servers/rendering/shader_types.cpp:476	#1666	environment/sky.glsl		vec3		native	native
sky.global.LIGHT2_ENERGY	built-in (read only)	servers/rendering/shader_types.cpp:477	#1666	environment/sky.glsl		float		native	native
sky.global.LIGHT2_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:478	#1666	environment/sky.glsl		vec3		native	native
sky.global.LIGHT2_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:479	#1666	environment/sky.glsl		float		native	native
sky.global.LIGHT3_ENABLED	built-in (read only)	servers/rendering/shader_types.cpp:480	#1666	environment/sky.glsl		bool		native	native
sky.global.LIGHT3_DIRECTION	built-in (read only)	servers/rendering/shader_types.cpp:481	#1666	environment/sky.glsl		vec3		native	native
sky.global.LIGHT3_ENERGY	built-in (read only)	servers/rendering/shader_types.cpp:482	#1666	environment/sky.glsl		float		native	native
sky.global.LIGHT3_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:483	#1666	environment/sky.glsl		vec3		native	native
sky.global.LIGHT3_SIZE	built-in (read only)	servers/rendering/shader_types.cpp:484	#1666	environment/sky.glsl		float		native	native
sky.sky.COLOR	built-in	servers/rendering/shader_types.cpp:486	#1665	environment/sky.glsl		vec3		native	native
sky.sky.ALPHA	built-in	servers/rendering/shader_types.cpp:487	#1665	environment/sky.glsl		float		native	native
sky.sky.EYEDIR	built-in (read only)	servers/rendering/shader_types.cpp:488	#1665	environment/sky.glsl		vec3		native	native
sky.sky.SCREEN_UV	built-in (read only)	servers/rendering/shader_types.cpp:489	#1665	environment/sky.glsl		vec2		native	native
sky.sky.FRAGCOORD	built-in (read only)	servers/rendering/shader_types.cpp:490	#1665	environment/sky.glsl		vec4		native	native
sky.sky.SKY_COORDS	built-in (read only)	servers/rendering/shader_types.cpp:491	#1665	environment/sky.glsl		vec2		native	native
sky.sky.HALF_RES_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:492	#1666	environment/sky.glsl		vec4		native	native
sky.sky.QUARTER_RES_COLOR	built-in (read only)	servers/rendering/shader_types.cpp:493	#1666	environment/sky.glsl		vec4		native	native
sky.sky.FOG	built-in	servers/rendering/shader_types.cpp:494	#1665	environment/sky.glsl		vec4		native	native
fog.global.TIME	built-in (read only)	servers/rendering/shader_types.cpp:507	#1783	environment/volumetric_fog.glsl		float		native	native
fog.constants.PI	built-in (read only)	servers/rendering/shader_types.cpp:508	#1783	environment/volumetric_fog.glsl		float		native	native
fog.constants.TAU	built-in (read only)	servers/rendering/shader_types.cpp:509	#1783	environment/volumetric_fog.glsl		float		native	native
fog.constants.E	built-in (read only)	servers/rendering/shader_types.cpp:510	#1783	environment/volumetric_fog.glsl		float		native	native
fog.fog.WORLD_POSITION	built-in (read only)	servers/rendering/shader_types.cpp:512	#1783	environment/volumetric_fog.glsl		vec3		native	native
fog.fog.OBJECT_POSITION	built-in (read only)	servers/rendering/shader_types.cpp:513	#1783	environment/volumetric_fog.glsl		vec3		native	native
fog.fog.UVW	built-in (read only)	servers/rendering/shader_types.cpp:514	#1783	environment/volumetric_fog.glsl		vec3		native	native
fog.fog.SIZE	built-in (read only)	servers/rendering/shader_types.cpp:515	#1783	environment/volumetric_fog.glsl		vec3		native	native
fog.fog.SDF	built-in (read only)	servers/rendering/shader_types.cpp:516	#1783	environment/volumetric_fog.glsl		float		native	native
fog.fog.ALBEDO	built-in	servers/rendering/shader_types.cpp:517	#1783	environment/volumetric_fog.glsl		vec3		native	native
fog.fog.DENSITY	built-in	servers/rendering/shader_types.cpp:518	#1783	environment/volumetric_fog.glsl		float		native	native
fog.fog.EMISSION	built-in	servers/rendering/shader_types.cpp:519	#1783	environment/volumetric_fog.glsl		vec3		native	native
canvas_item.fragment.texture_sdf(vec2)	stage function	servers/rendering/shader_types.cpp:314	#1785	canvas.glsl		float	(vec2)	native	native
canvas_item.light.texture_sdf(vec2)	stage function	servers/rendering/shader_types.cpp:315	#1785	canvas.glsl		float	(vec2)	native	native
canvas_item.fragment.sdf_to_screen_uv(vec2)	stage function	servers/rendering/shader_types.cpp:317	#1785	canvas.glsl		vec2	(vec2)	native	native
canvas_item.light.sdf_to_screen_uv(vec2)	stage function	servers/rendering/shader_types.cpp:318	#1785	canvas.glsl		vec2	(vec2)	native	native
canvas_item.fragment.texture_sdf_normal(vec2)	stage function	servers/rendering/shader_types.cpp:319	#1785	canvas.glsl		vec2	(vec2)	native	native
canvas_item.light.texture_sdf_normal(vec2)	stage function	servers/rendering/shader_types.cpp:320	#1785	canvas.glsl		vec2	(vec2)	native	native
canvas_item.fragment.screen_uv_to_sdf(vec2)	stage function	servers/rendering/shader_types.cpp:328	#1785	canvas.glsl		vec2	(vec2)	native	native
canvas_item.light.screen_uv_to_sdf(vec2)	stage function	servers/rendering/shader_types.cpp:329	#1785	canvas.glsl		vec2	(vec2)	native	native
particles.start.emit_subparticle(mat4,vec3,vec4,vec4,uint)	stage function	servers/rendering/shader_types.cpp:442	#1726	particles.glsl		bool	(mat4,vec3,vec4,vec4,uint)	native	native
particles.process.emit_subparticle(mat4,vec3,vec4,vec4,uint)	stage function	servers/rendering/shader_types.cpp:443	#1726	particles.glsl		bool	(mat4,vec3,vec4,vec4,uint)	native	native
spatial render_mode blend_mix	render mode	servers/rendering/shader_types.cpp:233	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode blend_add	render mode	servers/rendering/shader_types.cpp:233	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode blend_sub	render mode	servers/rendering/shader_types.cpp:233	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode blend_mul	render mode	servers/rendering/shader_types.cpp:233	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode blend_premul_alpha	render mode	servers/rendering/shader_types.cpp:233	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode depth_draw_opaque	render mode	servers/rendering/shader_types.cpp:234	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode depth_draw_always	render mode	servers/rendering/shader_types.cpp:234	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode depth_draw_never	render mode	servers/rendering/shader_types.cpp:234	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode depth_prepass_alpha	render mode	servers/rendering/shader_types.cpp:235	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode depth_test_default	render mode	servers/rendering/shader_types.cpp:236	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode depth_test_disabled	render mode	servers/rendering/shader_types.cpp:236	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode depth_test_inverted	render mode	servers/rendering/shader_types.cpp:236	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode sss_mode_skin	render mode	servers/rendering/shader_types.cpp:237	#1782	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode cull_back	render mode	servers/rendering/shader_types.cpp:238	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode cull_front	render mode	servers/rendering/shader_types.cpp:238	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode cull_disabled	render mode	servers/rendering/shader_types.cpp:238	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode unshaded	render mode	servers/rendering/shader_types.cpp:239	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode wireframe	render mode	servers/rendering/shader_types.cpp:240	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode diffuse_lambert	render mode	servers/rendering/shader_types.cpp:241	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode diffuse_lambert_wrap	render mode	servers/rendering/shader_types.cpp:241	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode diffuse_burley	render mode	servers/rendering/shader_types.cpp:241	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode diffuse_toon	render mode	servers/rendering/shader_types.cpp:241	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode specular_schlick_ggx	render mode	servers/rendering/shader_types.cpp:242	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode specular_toon	render mode	servers/rendering/shader_types.cpp:242	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode specular_disabled	render mode	servers/rendering/shader_types.cpp:242	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode skip_vertex_transform	render mode	servers/rendering/shader_types.cpp:243	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode world_vertex_coords	render mode	servers/rendering/shader_types.cpp:244	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode ensure_correct_normals	render mode	servers/rendering/shader_types.cpp:245	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode shadows_disabled	render mode	servers/rendering/shader_types.cpp:246	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode ambient_light_disabled	render mode	servers/rendering/shader_types.cpp:247	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode shadow_to_opacity	render mode	servers/rendering/shader_types.cpp:248	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode vertex_lighting	render mode	servers/rendering/shader_types.cpp:249	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode particle_trails	render mode	servers/rendering/shader_types.cpp:250	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode alpha_to_coverage	render mode	servers/rendering/shader_types.cpp:251	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode alpha_to_coverage_and_one	render mode	servers/rendering/shader_types.cpp:252	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode debug_shadow_splits	render mode	servers/rendering/shader_types.cpp:253	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode fog_disabled	render mode	servers/rendering/shader_types.cpp:254	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial render_mode specular_occlusion_disabled	render mode	servers/rendering/shader_types.cpp:255	#1453	forward_clustered/scene_forward_clustered.glsl				native	native
spatial stencil_mode read	stencil mode	servers/rendering/shader_types.cpp:256	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial stencil_mode write	stencil mode	servers/rendering/shader_types.cpp:257	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial stencil_mode write_depth_fail	stencil mode	servers/rendering/shader_types.cpp:258	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial stencil_mode compare_always	stencil mode	servers/rendering/shader_types.cpp:259	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial stencil_mode compare_less	stencil mode	servers/rendering/shader_types.cpp:259	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial stencil_mode compare_equal	stencil mode	servers/rendering/shader_types.cpp:259	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial stencil_mode compare_less_or_equal	stencil mode	servers/rendering/shader_types.cpp:259	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial stencil_mode compare_greater	stencil mode	servers/rendering/shader_types.cpp:259	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial stencil_mode compare_not_equal	stencil mode	servers/rendering/shader_types.cpp:259	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
spatial stencil_mode compare_greater_or_equal	stencil mode	servers/rendering/shader_types.cpp:259	#1831	forward_clustered/scene_forward_clustered.glsl				native	native
canvas_item render_mode skip_vertex_transform	render mode	servers/rendering/shader_types.cpp:354	#686	canvas.glsl				native	native
canvas_item render_mode blend_mix	render mode	servers/rendering/shader_types.cpp:355	#686	canvas.glsl				native	native
canvas_item render_mode blend_add	render mode	servers/rendering/shader_types.cpp:355	#686	canvas.glsl				native	native
canvas_item render_mode blend_sub	render mode	servers/rendering/shader_types.cpp:355	#686	canvas.glsl				native	native
canvas_item render_mode blend_mul	render mode	servers/rendering/shader_types.cpp:355	#686	canvas.glsl				native	native
canvas_item render_mode blend_premul_alpha	render mode	servers/rendering/shader_types.cpp:355	#686	canvas.glsl				native	native
canvas_item render_mode blend_disabled	render mode	servers/rendering/shader_types.cpp:355	#686	canvas.glsl				native	native
canvas_item render_mode unshaded	render mode	servers/rendering/shader_types.cpp:356	#686	canvas.glsl				native	native
canvas_item render_mode light_only	render mode	servers/rendering/shader_types.cpp:357	#686	canvas.glsl				native	native
canvas_item render_mode world_vertex_coords	render mode	servers/rendering/shader_types.cpp:358	#686	canvas.glsl				native	native
particles render_mode collision_use_scale	render mode	servers/rendering/shader_types.cpp:448	#1726	particles.glsl				native	native
particles render_mode disable_force	render mode	servers/rendering/shader_types.cpp:449	#1726	particles.glsl				native	native
particles render_mode disable_velocity	render mode	servers/rendering/shader_types.cpp:450	#1726	particles.glsl				native	native
particles render_mode keep_data	render mode	servers/rendering/shader_types.cpp:451	#1726	particles.glsl				native	native
sky render_mode use_half_res_pass	render mode	servers/rendering/shader_types.cpp:499	#1666	environment/sky.glsl				native	native
sky render_mode use_quarter_res_pass	render mode	servers/rendering/shader_types.cpp:500	#1666	environment/sky.glsl				native	native
sky render_mode disable_fog	render mode	servers/rendering/shader_types.cpp:501	#1665	environment/sky.glsl				native	native
sky render_mode use_debanding	render mode	servers/rendering/shader_types.cpp:502	#1665	environment/sky.glsl				native	native
#if	preprocessor	servers/rendering/shader_preprocessor.cpp:384	#1828					native	native
#ifdef	preprocessor	servers/rendering/shader_preprocessor.cpp:386	#1828					native	native
#ifndef	preprocessor	servers/rendering/shader_preprocessor.cpp:388	#1828					native	native
#elif	preprocessor	servers/rendering/shader_preprocessor.cpp:390	#1828					native	native
#else	preprocessor	servers/rendering/shader_preprocessor.cpp:392	#1828					native	native
#endif	preprocessor	servers/rendering/shader_preprocessor.cpp:394	#1828					native	native
#error	preprocessor	servers/rendering/shader_preprocessor.cpp:396	#1828					native	native
#define	preprocessor	servers/rendering/shader_preprocessor.cpp:398	#1828					native	native
#undef	preprocessor	servers/rendering/shader_preprocessor.cpp:400	#1828					native	native
#include	preprocessor	servers/rendering/shader_preprocessor.cpp:402	#1828					native	native
#pragma	preprocessor	servers/rendering/shader_preprocessor.cpp:404	#1828					native	native
defined	preprocessor	servers/rendering/shader_preprocessor.cpp:910	#1828					native	native
#pragma disable_preprocessor	preprocessor	servers/rendering/shader_preprocessor.cpp:803	#1828					native	native
`;

function readRow(line: string): InstructionRow {
  const [id = '', family = '', source = '', owner = '', template, token, returns, args, webgl2, webgpu] =
    line.split('\t');
  return {
    id,
    family,
    source,
    owner,
    ...(template ? { template } : {}),
    ...(token ? { token } : {}),
    ...(returns ? { returns } : {}),
    ...(args ? { args: args === '()' ? [] : args.slice(1, -1).split(',') } : {}),
    ...(webgl2 ? { webgl2 } : {}),
    ...(webgpu ? { webgpu } : {}),
  };
}

export const INSTRUCTION_TABLE: readonly InstructionRow[] = ROWS.trim().split('\n').map(readRow);

/** A render or stencil mode as Godot's `ModeInfo` holds it: a name, and the values it takes after `_`. */
export interface ShaderMode {
  readonly shaderType: string;
  readonly kind: 'render_mode' | 'stencil_mode';
  readonly name: string;
  readonly options: readonly string[];
}

/** Each shader type's modes in Godot's order, which `_parse_shader_mode` searches (`shader_types.cpp:233`). */
export const SHADER_MODES: readonly ShaderMode[] = [
  {"shaderType":"spatial","kind":"render_mode","name":"blend","options":["mix","add","sub","mul","premul_alpha"]},
  {"shaderType":"spatial","kind":"render_mode","name":"depth_draw","options":["opaque","always","never"]},
  {"shaderType":"spatial","kind":"render_mode","name":"depth_prepass_alpha","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"depth_test","options":["default","disabled","inverted"]},
  {"shaderType":"spatial","kind":"render_mode","name":"sss_mode_skin","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"cull","options":["back","front","disabled"]},
  {"shaderType":"spatial","kind":"render_mode","name":"unshaded","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"wireframe","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"diffuse","options":["lambert","lambert_wrap","burley","toon"]},
  {"shaderType":"spatial","kind":"render_mode","name":"specular","options":["schlick_ggx","toon","disabled"]},
  {"shaderType":"spatial","kind":"render_mode","name":"skip_vertex_transform","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"world_vertex_coords","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"ensure_correct_normals","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"shadows_disabled","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"ambient_light_disabled","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"shadow_to_opacity","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"vertex_lighting","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"particle_trails","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"alpha_to_coverage","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"alpha_to_coverage_and_one","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"debug_shadow_splits","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"fog_disabled","options":[]},
  {"shaderType":"spatial","kind":"render_mode","name":"specular_occlusion_disabled","options":[]},
  {"shaderType":"spatial","kind":"stencil_mode","name":"read","options":[]},
  {"shaderType":"spatial","kind":"stencil_mode","name":"write","options":[]},
  {"shaderType":"spatial","kind":"stencil_mode","name":"write_depth_fail","options":[]},
  {"shaderType":"spatial","kind":"stencil_mode","name":"compare","options":["always","less","equal","less_or_equal","greater","not_equal","greater_or_equal"]},
  {"shaderType":"canvas_item","kind":"render_mode","name":"skip_vertex_transform","options":[]},
  {"shaderType":"canvas_item","kind":"render_mode","name":"blend","options":["mix","add","sub","mul","premul_alpha","disabled"]},
  {"shaderType":"canvas_item","kind":"render_mode","name":"unshaded","options":[]},
  {"shaderType":"canvas_item","kind":"render_mode","name":"light_only","options":[]},
  {"shaderType":"canvas_item","kind":"render_mode","name":"world_vertex_coords","options":[]},
  {"shaderType":"particles","kind":"render_mode","name":"collision_use_scale","options":[]},
  {"shaderType":"particles","kind":"render_mode","name":"disable_force","options":[]},
  {"shaderType":"particles","kind":"render_mode","name":"disable_velocity","options":[]},
  {"shaderType":"particles","kind":"render_mode","name":"keep_data","options":[]},
  {"shaderType":"sky","kind":"render_mode","name":"use_half_res_pass","options":[]},
  {"shaderType":"sky","kind":"render_mode","name":"use_quarter_res_pass","options":[]},
  {"shaderType":"sky","kind":"render_mode","name":"disable_fog","options":[]},
  {"shaderType":"sky","kind":"render_mode","name":"use_debanding","options":[]},
];

/** A key of a shader type's `functions`: a stage, `global` or `constants` (`shader_types.cpp`). */
export interface ShaderStage {
  readonly shaderType: string;
  readonly stage: string;
  /** Whether `discard` may stand in its body (`shader_language.cpp:8952`). */
  readonly canDiscard: boolean;
  /** Whether it is a processor function, where `return` is refused (`shader_language.cpp:8865`). */
  readonly isMain: boolean;
}

/** Each shader type's function keys in Godot's order, which `_parse_shader` takes as `p_functions`. */
export const SHADER_STAGES: readonly ShaderStage[] = [
  {"shaderType":"spatial","stage":"global","canDiscard":false,"isMain":false},
  {"shaderType":"spatial","stage":"constants","canDiscard":false,"isMain":false},
  {"shaderType":"spatial","stage":"vertex","canDiscard":false,"isMain":true},
  {"shaderType":"spatial","stage":"fragment","canDiscard":true,"isMain":true},
  {"shaderType":"spatial","stage":"light","canDiscard":true,"isMain":true},
  {"shaderType":"canvas_item","stage":"global","canDiscard":false,"isMain":false},
  {"shaderType":"canvas_item","stage":"constants","canDiscard":false,"isMain":false},
  {"shaderType":"canvas_item","stage":"vertex","canDiscard":false,"isMain":true},
  {"shaderType":"canvas_item","stage":"fragment","canDiscard":true,"isMain":true},
  {"shaderType":"canvas_item","stage":"light","canDiscard":true,"isMain":true},
  {"shaderType":"particles","stage":"global","canDiscard":false,"isMain":false},
  {"shaderType":"particles","stage":"constants","canDiscard":false,"isMain":false},
  {"shaderType":"particles","stage":"start","canDiscard":false,"isMain":true},
  {"shaderType":"particles","stage":"process","canDiscard":false,"isMain":true},
  {"shaderType":"sky","stage":"global","canDiscard":false,"isMain":false},
  {"shaderType":"sky","stage":"constants","canDiscard":false,"isMain":false},
  {"shaderType":"sky","stage":"sky","canDiscard":false,"isMain":true},
  {"shaderType":"fog","stage":"global","canDiscard":false,"isMain":false},
  {"shaderType":"fog","stage":"constants","canDiscard":false,"isMain":false},
  {"shaderType":"fog","stage":"fog","canDiscard":false,"isMain":true},
];

/** The built-in functions only a fragment stage reaches, `frag_only_func_defs` (`shader_language.cpp:3559`). */
export const FRAGMENT_ONLY_FUNCTIONS: readonly string[] = ["dFdx","dFdxCoarse","dFdxFine","dFdy","dFdyCoarse","dFdyFine","fwidth","fwidthCoarse","fwidthFine"];

/** The name Godot's messages print for each token, `get_token_text` (`shader_language.cpp:237`). */
export const TOKEN_NAMES: Readonly<Record<string, string>> = {
  "TK_EMPTY": "EMPTY",
  "TK_IDENTIFIER": "IDENTIFIER",
  "TK_TRUE": "TRUE",
  "TK_FALSE": "FALSE",
  "TK_FLOAT_CONSTANT": "FLOAT_CONSTANT",
  "TK_INT_CONSTANT": "INT_CONSTANT",
  "TK_UINT_CONSTANT": "UINT_CONSTANT",
  "TK_STRING_CONSTANT": "STRING_CONSTANT",
  "TK_TYPE_VOID": "TYPE_VOID",
  "TK_TYPE_BOOL": "TYPE_BOOL",
  "TK_TYPE_BVEC2": "TYPE_BVEC2",
  "TK_TYPE_BVEC3": "TYPE_BVEC3",
  "TK_TYPE_BVEC4": "TYPE_BVEC4",
  "TK_TYPE_INT": "TYPE_INT",
  "TK_TYPE_IVEC2": "TYPE_IVEC2",
  "TK_TYPE_IVEC3": "TYPE_IVEC3",
  "TK_TYPE_IVEC4": "TYPE_IVEC4",
  "TK_TYPE_UINT": "TYPE_UINT",
  "TK_TYPE_UVEC2": "TYPE_UVEC2",
  "TK_TYPE_UVEC3": "TYPE_UVEC3",
  "TK_TYPE_UVEC4": "TYPE_UVEC4",
  "TK_TYPE_FLOAT": "TYPE_FLOAT",
  "TK_TYPE_VEC2": "TYPE_VEC2",
  "TK_TYPE_VEC3": "TYPE_VEC3",
  "TK_TYPE_VEC4": "TYPE_VEC4",
  "TK_TYPE_MAT2": "TYPE_MAT2",
  "TK_TYPE_MAT3": "TYPE_MAT3",
  "TK_TYPE_MAT4": "TYPE_MAT4",
  "TK_TYPE_SAMPLER2D": "TYPE_SAMPLER2D",
  "TK_TYPE_ISAMPLER2D": "TYPE_ISAMPLER2D",
  "TK_TYPE_USAMPLER2D": "TYPE_USAMPLER2D",
  "TK_TYPE_SAMPLER2DARRAY": "TYPE_SAMPLER2DARRAY",
  "TK_TYPE_ISAMPLER2DARRAY": "TYPE_ISAMPLER2DARRAY",
  "TK_TYPE_USAMPLER2DARRAY": "TYPE_USAMPLER2DARRAY",
  "TK_TYPE_SAMPLER3D": "TYPE_SAMPLER3D",
  "TK_TYPE_ISAMPLER3D": "TYPE_ISAMPLER3D",
  "TK_TYPE_USAMPLER3D": "TYPE_USAMPLER3D",
  "TK_TYPE_SAMPLERCUBE": "TYPE_SAMPLERCUBE",
  "TK_TYPE_SAMPLERCUBEARRAY": "TYPE_SAMPLERCUBEARRAY",
  "TK_TYPE_SAMPLEREXT": "TYPE_SAMPLEREXT",
  "TK_INTERPOLATION_FLAT": "INTERPOLATION_FLAT",
  "TK_INTERPOLATION_SMOOTH": "INTERPOLATION_SMOOTH",
  "TK_CONST": "CONST",
  "TK_STRUCT": "STRUCT",
  "TK_PRECISION_LOW": "PRECISION_LOW",
  "TK_PRECISION_MID": "PRECISION_MID",
  "TK_PRECISION_HIGH": "PRECISION_HIGH",
  "TK_OP_EQUAL": "OP_EQUAL",
  "TK_OP_NOT_EQUAL": "OP_NOT_EQUAL",
  "TK_OP_LESS": "OP_LESS",
  "TK_OP_LESS_EQUAL": "OP_LESS_EQUAL",
  "TK_OP_GREATER": "OP_GREATER",
  "TK_OP_GREATER_EQUAL": "OP_GREATER_EQUAL",
  "TK_OP_AND": "OP_AND",
  "TK_OP_OR": "OP_OR",
  "TK_OP_NOT": "OP_NOT",
  "TK_OP_ADD": "OP_ADD",
  "TK_OP_SUB": "OP_SUB",
  "TK_OP_MUL": "OP_MUL",
  "TK_OP_DIV": "OP_DIV",
  "TK_OP_MOD": "OP_MOD",
  "TK_OP_SHIFT_LEFT": "OP_SHIFT_LEFT",
  "TK_OP_SHIFT_RIGHT": "OP_SHIFT_RIGHT",
  "TK_OP_ASSIGN": "OP_ASSIGN",
  "TK_OP_ASSIGN_ADD": "OP_ASSIGN_ADD",
  "TK_OP_ASSIGN_SUB": "OP_ASSIGN_SUB",
  "TK_OP_ASSIGN_MUL": "OP_ASSIGN_MUL",
  "TK_OP_ASSIGN_DIV": "OP_ASSIGN_DIV",
  "TK_OP_ASSIGN_MOD": "OP_ASSIGN_MOD",
  "TK_OP_ASSIGN_SHIFT_LEFT": "OP_ASSIGN_SHIFT_LEFT",
  "TK_OP_ASSIGN_SHIFT_RIGHT": "OP_ASSIGN_SHIFT_RIGHT",
  "TK_OP_ASSIGN_BIT_AND": "OP_ASSIGN_BIT_AND",
  "TK_OP_ASSIGN_BIT_OR": "OP_ASSIGN_BIT_OR",
  "TK_OP_ASSIGN_BIT_XOR": "OP_ASSIGN_BIT_XOR",
  "TK_OP_BIT_AND": "OP_BIT_AND",
  "TK_OP_BIT_OR": "OP_BIT_OR",
  "TK_OP_BIT_XOR": "OP_BIT_XOR",
  "TK_OP_BIT_INVERT": "OP_BIT_INVERT",
  "TK_OP_INCREMENT": "OP_INCREMENT",
  "TK_OP_DECREMENT": "OP_DECREMENT",
  "TK_CF_IF": "CF_IF",
  "TK_CF_ELSE": "CF_ELSE",
  "TK_CF_FOR": "CF_FOR",
  "TK_CF_WHILE": "CF_WHILE",
  "TK_CF_DO": "CF_DO",
  "TK_CF_SWITCH": "CF_SWITCH",
  "TK_CF_CASE": "CF_CASE",
  "TK_CF_DEFAULT": "CF_DEFAULT",
  "TK_CF_BREAK": "CF_BREAK",
  "TK_CF_CONTINUE": "CF_CONTINUE",
  "TK_CF_RETURN": "CF_RETURN",
  "TK_CF_DISCARD": "CF_DISCARD",
  "TK_BRACKET_OPEN": "BRACKET_OPEN",
  "TK_BRACKET_CLOSE": "BRACKET_CLOSE",
  "TK_CURLY_BRACKET_OPEN": "CURLY_BRACKET_OPEN",
  "TK_CURLY_BRACKET_CLOSE": "CURLY_BRACKET_CLOSE",
  "TK_PARENTHESIS_OPEN": "PARENTHESIS_OPEN",
  "TK_PARENTHESIS_CLOSE": "PARENTHESIS_CLOSE",
  "TK_QUESTION": "QUESTION",
  "TK_COMMA": "COMMA",
  "TK_COLON": "COLON",
  "TK_SEMICOLON": "SEMICOLON",
  "TK_PERIOD": "PERIOD",
  "TK_UNIFORM": "UNIFORM",
  "TK_UNIFORM_GROUP": "UNIFORM_GROUP",
  "TK_INSTANCE": "INSTANCE",
  "TK_GLOBAL": "GLOBAL",
  "TK_VARYING": "VARYING",
  "TK_ARG_IN": "ARG_IN",
  "TK_ARG_OUT": "ARG_OUT",
  "TK_ARG_INOUT": "ARG_INOUT",
  "TK_RENDER_MODE": "RENDER_MODE",
  "TK_STENCIL_MODE": "HINT_DEFAULT_WHITE_TEXTURE",
  "TK_HINT_DEFAULT_WHITE_TEXTURE": "HINT_DEFAULT_BLACK_TEXTURE",
  "TK_HINT_DEFAULT_BLACK_TEXTURE": "HINT_DEFAULT_TRANSPARENT_TEXTURE",
  "TK_HINT_DEFAULT_TRANSPARENT_TEXTURE": "HINT_NORMAL_TEXTURE",
  "TK_HINT_NORMAL_TEXTURE": "HINT_ROUGHNESS_NORMAL_TEXTURE",
  "TK_HINT_ROUGHNESS_NORMAL_TEXTURE": "HINT_ROUGHNESS_R",
  "TK_HINT_ROUGHNESS_R": "HINT_ROUGHNESS_G",
  "TK_HINT_ROUGHNESS_G": "HINT_ROUGHNESS_B",
  "TK_HINT_ROUGHNESS_B": "HINT_ROUGHNESS_A",
  "TK_HINT_ROUGHNESS_A": "HINT_ROUGHNESS_GRAY",
  "TK_HINT_ROUGHNESS_GRAY": "HINT_ANISOTROPY_TEXTURE",
  "TK_HINT_ANISOTROPY_TEXTURE": "HINT_SOURCE_COLOR",
  "TK_HINT_SOURCE_COLOR": "HINT_COLOR_CONVERSION_DISABLED",
  "TK_HINT_COLOR_CONVERSION_DISABLED": "HINT_RANGE",
  "TK_HINT_RANGE": "HINT_ENUM",
  "TK_HINT_ENUM": "HINT_INSTANCE_INDEX",
  "TK_HINT_INSTANCE_INDEX": "HINT_SCREEN_TEXTURE",
  "TK_HINT_SCREEN_TEXTURE": "HINT_NORMAL_ROUGHNESS_TEXTURE",
  "TK_HINT_NORMAL_ROUGHNESS_TEXTURE": "HINT_DEPTH_TEXTURE",
  "TK_HINT_DEPTH_TEXTURE": "FILTER_NEAREST",
  "TK_FILTER_NEAREST": "FILTER_LINEAR",
  "TK_FILTER_LINEAR": "FILTER_NEAREST_MIPMAP",
  "TK_FILTER_NEAREST_MIPMAP": "FILTER_LINEAR_MIPMAP",
  "TK_FILTER_LINEAR_MIPMAP": "FILTER_NEAREST_MIPMAP_ANISOTROPIC",
  "TK_FILTER_NEAREST_MIPMAP_ANISOTROPIC": "FILTER_LINEAR_MIPMAP_ANISOTROPIC",
  "TK_FILTER_LINEAR_MIPMAP_ANISOTROPIC": "REPEAT_ENABLE",
  "TK_REPEAT_ENABLE": "REPEAT_DISABLE",
  "TK_REPEAT_DISABLE": "SHADER_TYPE",
  "TK_SHADER_TYPE": "CURSOR",
  "TK_CURSOR": "ERROR",
  "TK_ERROR": "EOF",
  "TK_EOF": ""
};
