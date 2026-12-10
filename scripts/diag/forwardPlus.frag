#version 300 es
#define SHADER_TYPE NodeMaterial
#define SHADER_NAME 


// Three.js r187 - Node System


// extensions


// precision

precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp samplerCube;
precision highp sampler2DArray;

precision highp usampler2D;
precision highp usampler3D;
precision highp usamplerCube;
precision highp usampler2DArray;

precision highp isampler2D;
precision highp isampler3D;
precision highp isamplerCube;
precision highp isampler2DArray;

precision highp sampler2DShadow;
precision highp sampler2DArrayShadow;
precision highp samplerCubeShadow;


// structs

layout( location = 0 ) out vec4 fragColor;

struct sl5_cluster_get_item_range_results {
	uint m0;
	uint m1;
	uint m2;
	uint m3;
};

struct sl15_reflection_process_results {
	vec4 m0;
	vec4 m1;
};

struct sl19_light_compute_results {
	float m0;
	vec3 m1;
	vec3 m2;
};

struct sl23_light_process_omni_results {
	float m0;
	vec3 m1;
	vec3 m2;
};

struct sl26_light_process_spot_results {
	float m0;
	vec3 m1;
	vec3 m2;
};


// uniforms

layout( std140 ) uniform object {
	int nodeUniform8;
	int nodeUniform9;
	uint nodeUniform12;
	int nodeUniform17;
	int nodeUniform19;
	uint nodeUniform23;
	uint nodeUniform26;
	uint nodeUniform28;
	int nodeUniform30;
	uint nodeUniform32;
	uint nodeUniform34;
	uint nodeUniform36;
	uint nodeUniform38;
	uint nodeUniform40;
};

layout( std140 ) uniform render {
	vec2 nodeUniform13;
	vec2 nodeUniform15;
	vec2 nodeUniform18;
	vec2 nodeUniform21;
};
uniform NodeBuffer_object_0 {
	uvec4 nodeUniform3[360];
};

uniform sampler2DArray nodeUniform4;
uniform NodeBuffer_object_2 {
	vec4 nodeUniform5[8];
};

uniform NodeBuffer_object_3 {
	uvec4 nodeUniform6[232];
};

uniform usampler2D nodeUniform7;
uniform sampler2DArray nodeUniform10;
uniform sampler2D nodeUniform11;
uniform sampler2DShadow nodeUniform14;
uniform sampler2DShadow nodeUniform16;
uniform usampler2D nodeUniform20;
uniform sampler2D nodeUniform22;
uniform NodeBuffer_object_12 {
	uvec4 nodeUniform24[8];
};

uniform sampler2D nodeUniform25;
uniform sampler2D nodeUniform27;
uniform NodeBuffer_object_15 {
	uvec4 nodeUniform29[9];
};

uniform sampler2D nodeUniform31;
uniform sampler2D nodeUniform33;
uniform sampler2D nodeUniform35;
uniform sampler2D nodeUniform37;
uniform sampler2D nodeUniform39;

// varyings
in vec4 godot_clip_position;
flat  in uint instance_index_interp;
in vec3 vertex_interp;
in vec3 normal_interp;
in vec2 uv_interp;


// vars
vec4 nodeVar0;
vec4 nodeVar1;

// codes
vec2 sl13_oct_wrap ( vec2 p0 ) {

	vec2 nodeVar0;
	float nodeVar1;
	float nodeVar2;


	if ( ( p0.x >= 0.0 ) ) {

		nodeVar1 = 1.0;

	} else {

		nodeVar1 = -1.0;

	}

	nodeVar0.x = nodeVar1;

	if ( ( p0.y >= 0.0 ) ) {

		nodeVar2 = 1.0;

	} else {

		nodeVar2 = -1.0;

	}

	nodeVar0.y = nodeVar2;

	return ( ( vec2( 1.0 ) - abs( p0.yx ) ) * nodeVar0 );

}

vec2 sl12_vec3_to_oct ( vec3 p0 ) {

	vec3 nodeVar0;
	vec2 nodeVar1;

	nodeVar0 = p0;
	nodeVar0 = ( nodeVar0 / vec3( ( ( abs( nodeVar0.x ) + abs( nodeVar0.y ) ) + abs( nodeVar0.z ) ) ) );

	if ( ( nodeVar0.z >= 0.0 ) ) {

		nodeVar1 = nodeVar0.xy;

	} else {

		nodeVar1 = sl13_oct_wrap( nodeVar0.xy );

	}

	nodeVar0.xy = nodeVar1;
	nodeVar0.xy = ( ( nodeVar0.xy * vec2( 0.5 ) ) + vec2( 0.5 ) );

	return nodeVar0.xy;

}

float sl10_vec3_to_oct_lod ( vec3 p0, vec3 p1, float p2 ) {

	float nodeVar0;
	float nodeVar1;
	float nodeVar2;
	float nodeVar3;

	nodeVar0 = ( ( 4.0 * p2 ) * p2 );
	nodeVar1 = ( dot( p0, p0 ) / nodeVar0 );
	nodeVar2 = ( dot( p1, p1 ) / nodeVar0 );
	nodeVar3 = max( nodeVar1, nodeVar2 );

	return ( 0.25 * log2( ( nodeVar3 + 9.999999974752427e-7 ) ) );

}

vec2 sl11_vec3_to_oct_with_border ( vec3 p0, vec2 p1 ) {

	vec2 nodeVar0;

	nodeVar0 = sl12_vec3_to_oct( p0 );

	return ( ( nodeVar0 * vec2( p1.y ) ) + vec2( p1.x ) );

}

float sl17_quick_hash ( vec2 p0 ) {

	


	return fract( ( 52.98291778564453 * fract( dot( p0, vec2( 0.0671105608344078, 0.005837149918079376 ) ) ) ) );

}

float sl20_SchlickFresnel ( float p0 ) {

	float nodeVar0;
	float nodeVar1;

	nodeVar0 = ( 1.0 - p0 );
	nodeVar1 = ( nodeVar0 * nodeVar0 );

	return ( ( nodeVar1 * nodeVar1 ) * nodeVar0 );

}

float sl21_D_GGX ( float p0, float p1, vec3 p2, vec3 p3 ) {

	float nodeVar0;
	float nodeVar1;
	float nodeVar2;

	nodeVar0 = ( p0 * p1 );
	nodeVar1 = ( p1 / ( ( 1.0 - ( p0 * p0 ) ) + ( nodeVar0 * nodeVar0 ) ) );
	nodeVar2 = ( ( nodeVar1 * nodeVar1 ) * 0.31830987334251404 );

	return nodeVar2;

}

float sl22_V_GGX ( float p0, float p1, float p2 ) {

	float nodeVar0;

	nodeVar0 = ( 0.5 / mix( ( ( 2.0 * p0 ) * p1 ), ( p0 + p1 ), p2 ) );

	return nodeVar0;

}

float sl24_get_omni_attenuation ( float p0, float p1, float p2 ) {

	float nodeVar0;

	nodeVar0 = ( p0 * p1 );
	nodeVar0 = ( nodeVar0 * nodeVar0 );
	nodeVar0 = ( nodeVar0 * nodeVar0 );
	nodeVar0 = max( ( 1.0 - nodeVar0 ), 0.0 );
	nodeVar0 = ( nodeVar0 * nodeVar0 );

	return ( nodeVar0 * pow( max( p0, 0.00009999999747378752 ), ( - p2 ) ) );

}

float sl25_sample_omni_pcf_shadow ( float p0, vec2 p1, vec4 p2, vec2 p3, float p4, float p5 ) {

	bool nodeVar0;
	float nodeVar1;
	float nodeVar2;
	float nodeVar3;
	mat2 nodeVar4;
	float nodeVar5;
	vec2 nodeVar6;
	uint nodeVar7;
	bool nodeVar8;
	uint nodeVar9;
	vec2 nodeVar10;
	vec2 nodeVar11;
	float nodeVar12;
	bool nodeVar13;
	float nodeVar14;
	vec2 nodeVar15;
	vec2 nodeVar16;
	vec2 nodeVar17;
	float nodeVar18;
	float nodeVar19;

	nodeVar0 = false;

	if ( ( ! nodeVar0 ) ) {

		nodeVar1 = ( ( sl17_quick_hash( ( vec4( vec2( gl_FragCoord.xy.x, nodeUniform15.y - gl_FragCoord.xy.y ), ( godot_clip_position.z / godot_clip_position.w ), ( 1.0 / godot_clip_position.w ) ).xy + vec2( ( p5 * 5.588237762451172 ) ) ) ) * 2.0 ) * 3.1415927410125732 );
		nodeVar2 = sin( nodeVar1 );
		nodeVar3 = cos( nodeVar1 );
		nodeVar4 = mat2( vec2( nodeVar3, ( - nodeVar2 ) ), vec2( nodeVar2, nodeVar3 ) );
		nodeVar5 = 0.0;
		uvec4 nodeConst0 = nodeUniform3[ 167 ];
		nodeVar6 = ( ( vec2( ( p0 * 2.0 ) ) * vec2( uintBitsToFloat( nodeConst0.x ), uintBitsToFloat( nodeConst0.y ) ) ) / p2.zw );
		nodeVar7 = 0u;
		nodeVar8 = true;

		while ( true ) {


			if ( ( ! nodeVar8 ) ) {

				nodeVar9 = nodeVar7;
				nodeVar7 = ( nodeVar9 + 1u );
				

			}

			nodeVar8 = false;

			if ( ( ! ( nodeVar7 < 4u ) ) ) {

				break;
				

			}

			uvec4 nodeConst1 = nodeUniform3[ ( ( int( nodeVar7 ) * 1 ) + 135 ) ];
			nodeVar10 = ( nodeVar6 * ( nodeVar4 * vec4( uintBitsToFloat( nodeConst1.x ), uintBitsToFloat( nodeConst1.y ), uintBitsToFloat( nodeConst1.z ), uintBitsToFloat( nodeConst1.w ) ).xy ) );
			nodeVar11 = ( p1 + nodeVar10 );
			nodeVar12 = dot( nodeVar11, nodeVar11 );
			nodeVar13 = ( nodeVar12 > 1.0 );

			if ( nodeVar13 ) {

				nodeVar14 = sqrt( nodeVar12 );
				nodeVar11 = ( nodeVar11 * vec2( ( ( 2.0 / nodeVar14 ) - 1.0 ) ) );
				

			}

			nodeVar11 = ( ( nodeVar11 * vec2( 0.5 ) ) + vec2( 0.5 ) );
			nodeVar11 = ( p2.xy + ( nodeVar11 * p2.zw ) );

			if ( nodeVar13 ) {

				nodeVar11 = ( nodeVar11 + p3 );
				

			}

			vec4 nodeConst2 = vec4( nodeVar11, p4, 1.0 );
			nodeVar15 = ( nodeConst2.xy / vec2( nodeConst2.w ) );

			if ( false ) {

				nodeVar17 = nodeVar15;
				nodeVar16 = vec2( nodeVar17.x, 1.0 - nodeVar17.y );

			} else {

				nodeVar16 = nodeVar15;

			}

			nodeVar18 = textureLod( nodeUniform16, vec3( nodeVar16, ( 1.0 - ( nodeConst2.z / nodeConst2.w ) ) ), 0.0 );
			nodeVar5 = ( nodeVar5 + nodeVar18 );

		}

		nodeVar19 = ( nodeVar5 * ( 1.0 / 4.0 ) );
		nodeVar0 = true;
		

	}


	return nodeVar19;

}

sl19_light_compute_results sl19_light_compute ( vec3 p0, vec3 p1, vec3 p2, float p3, vec3 p4, bool p5, float p6, vec3 p7, float p8, float p9, float p10, vec3 p11, float p12, vec2 p13, vec3 p14, vec3 p15, vec3 p16 ) {

	float nodeVar0;
	vec3 nodeVar1;
	vec3 nodeVar2;
	float nodeVar3;
	float nodeVar4;
	bool nodeVar5;
	float nodeVar6;
	vec3 nodeVar7;
	float nodeVar8;
	float nodeVar9;
	float nodeVar10;
	float nodeVar11;
	float nodeVar12;
	float nodeVar13;
	float nodeVar14;
	float nodeVar15;
	float nodeVar16;
	float nodeVar17;
	float nodeVar18;
	vec3 nodeVar19;
	vec3 nodeVar20;
	sl19_light_compute_results nodeVar21;

	nodeVar0 = p12;
	nodeVar1 = p15;
	nodeVar2 = p16;
	nodeVar3 = min( ( p3 + dot( p0, p1 ) ), 1.0 );
	nodeVar4 = max( dot( p0, p2 ), 0.00009999999747378752 );

	if ( p5 ) {

		nodeVar5 = true;

	} else {

		nodeVar5 = ( p6 > 1.1754943508222875e-38 );

	}


	if ( nodeVar5 ) {

		nodeVar6 = max( nodeVar3, 0.0 );
		nodeVar7 = normalize( ( p2 + p1 ) );
		nodeVar8 = clamp( ( p3 + dot( p1, nodeVar7 ) ), 0.0, 1.0 );

		if ( ( p9 < 1.0 ) ) {

			nodeVar9 = ( ( ( ( 2.0 * nodeVar8 ) * nodeVar8 ) * p8 ) - 0.5 );
			nodeVar10 = ( 1.0 + ( nodeVar9 * sl20_SchlickFresnel( nodeVar4 ) ) );
			nodeVar11 = ( 1.0 + ( nodeVar9 * sl20_SchlickFresnel( nodeVar6 ) ) );
			nodeVar12 = ( ( ( 0.31830987334251404 * nodeVar10 ) * nodeVar11 ) * nodeVar6 );
			nodeVar1 = ( nodeVar1 + ( ( p4 * vec3( nodeVar12 ) ) * vec3( p6 ) ) );
			

		}


		if ( ( p8 > 0.0 ) ) {

			nodeVar13 = clamp( ( p3 + dot( p0, nodeVar7 ) ), 0.0, 1.0 );
			nodeVar14 = ( p8 * p8 );
			nodeVar15 = sl21_D_GGX( nodeVar13, nodeVar14, p0, nodeVar7 );
			nodeVar16 = sl22_V_GGX( nodeVar6, nodeVar4, nodeVar14 );
			nodeVar17 = sl20_SchlickFresnel( nodeVar8 );
			nodeVar18 = clamp( dot( p7, vec3( 16.5, 16.5, 16.5 ) ), p9, 1.0 );
			nodeVar19 = ( p7 + ( ( vec3( nodeVar18 ) - p7 ) * vec3( nodeVar17 ) ) );
			nodeVar20 = ( ( ( ( p14 * vec3( nodeVar6 ) ) * vec3( nodeVar15 ) ) * nodeVar19 ) * vec3( nodeVar16 ) );
			nodeVar2 = ( nodeVar2 + ( ( ( nodeVar20 * p4 ) * vec3( p6 ) ) * vec3( p10 ) ) );
			

		}

		

	}

	nodeVar21 = sl19_light_compute_results( nodeVar0, nodeVar1, nodeVar2 );

	return nodeVar21;

}

float sl27_sample_pcf_shadow ( vec2 p0, vec3 p1, float p2 ) {

	bool nodeVar0;
	vec2 nodeVar1;
	float nodeVar2;
	float nodeVar3;
	float nodeVar4;
	float nodeVar5;
	mat2 nodeVar6;
	float nodeVar7;
	uint nodeVar8;
	bool nodeVar9;
	uint nodeVar10;
	vec2 nodeVar11;
	vec2 nodeVar12;
	vec2 nodeVar13;
	float nodeVar14;
	float nodeVar15;

	nodeVar0 = false;
	nodeVar1 = p1.xy;
	nodeVar2 = p1.z;

	if ( ( ! nodeVar0 ) ) {

		nodeVar3 = ( ( sl17_quick_hash( ( vec4( vec2( gl_FragCoord.xy.x, nodeUniform18.y - gl_FragCoord.xy.y ), ( godot_clip_position.z / godot_clip_position.w ), ( 1.0 / godot_clip_position.w ) ).xy + vec2( ( p2 * 5.588237762451172 ) ) ) ) * 2.0 ) * 3.1415927410125732 );
		nodeVar4 = sin( nodeVar3 );
		nodeVar5 = cos( nodeVar3 );
		nodeVar6 = mat2( vec2( nodeVar5, ( - nodeVar4 ) ), vec2( nodeVar4, nodeVar5 ) );
		nodeVar7 = 0.0;
		nodeVar8 = 0u;
		nodeVar9 = true;

		while ( true ) {


			if ( ( ! nodeVar9 ) ) {

				nodeVar10 = nodeVar8;
				nodeVar8 = ( nodeVar10 + 1u );
				

			}

			nodeVar9 = false;

			if ( ( ! ( nodeVar8 < 4u ) ) ) {

				break;
				

			}

			uvec4 nodeConst0 = nodeUniform3[ ( ( int( nodeVar8 ) * 1 ) + 135 ) ];
			vec4 nodeConst1 = vec4( ( nodeVar1 + ( p0 * ( nodeVar6 * vec4( uintBitsToFloat( nodeConst0.x ), uintBitsToFloat( nodeConst0.y ), uintBitsToFloat( nodeConst0.z ), uintBitsToFloat( nodeConst0.w ) ).xy ) ) ), nodeVar2, 1.0 );
			nodeVar11 = ( nodeConst1.xy / vec2( nodeConst1.w ) );

			if ( false ) {

				nodeVar13 = nodeVar11;
				nodeVar12 = vec2( nodeVar13.x, 1.0 - nodeVar13.y );

			} else {

				nodeVar12 = nodeVar11;

			}

			nodeVar14 = textureLod( nodeUniform16, vec3( nodeVar12, ( 1.0 - ( nodeConst1.z / nodeConst1.w ) ) ), 0.0 );
			nodeVar7 = ( nodeVar7 + nodeVar14 );

		}

		nodeVar15 = ( nodeVar7 * ( 1.0 / 4.0 ) );
		nodeVar0 = true;
		

	}


	return nodeVar15;

}

vec4 sl9_fog_process ( vec3 p0 ) {

	vec3 nodeVar0;
	vec3 nodeVar1;
	vec3 nodeVar2;
	float nodeVar3;
	float nodeVar4;
	float nodeVar5;
	float nodeVar6;
	float nodeVar7;
	float nodeVar8;
	vec2 nodeVar9;
	float nodeVar10;
	vec4 nodeVar11;
	float nodeVar12;
	vec3 nodeVar13;
	float nodeVar14;
	vec4 nodeVar15;
	float nodeVar16;
	vec3 nodeVar17;
	vec4 nodeVar18;
	float nodeVar19;
	vec3 nodeVar20;
	uint nodeVar21;
	bool nodeVar22;
	uint nodeVar23;
	vec3 nodeVar24;
	float nodeVar25;
	float nodeVar26;
	mat4 nodeVar27;
	float nodeVar28;
	float nodeVar29;
	float nodeVar30;

	uvec4 nodeConst0 = nodeUniform3[ 177 ];
	nodeVar0 = vec3( uintBitsToFloat( nodeConst0.x ), uintBitsToFloat( nodeConst0.y ), uintBitsToFloat( nodeConst0.z ) );
	float nodeConst1 = uintBitsToFloat( nodeUniform3[ 177 ].w );

	if ( ( nodeConst1 > 0.0 ) ) {

		nodeVar1 = vec3( 0.0, 0.0, 0.0 );
		uvec4 nodeConst2 = nodeUniform3[ 171 ];
		uvec4 nodeConst3 = nodeUniform3[ 172 ];
		uvec4 nodeConst4 = nodeUniform3[ 173 ];
		nodeVar2 = ( mat3( vec3( uintBitsToFloat( nodeConst2.x ), uintBitsToFloat( nodeConst2.y ), uintBitsToFloat( nodeConst2.z ) ), vec3( uintBitsToFloat( nodeConst3.x ), uintBitsToFloat( nodeConst3.y ), uintBitsToFloat( nodeConst3.z ) ), vec3( uintBitsToFloat( nodeConst4.x ), uintBitsToFloat( nodeConst4.y ), uintBitsToFloat( nodeConst4.z ) ) ) * p0 );
		float nodeConst5 = uintBitsToFloat( nodeUniform3[ 169 ].w );
		nodeVar3 = mix( 0.1428571492433548, 1.0, ( 1.0 - ( ( abs( p0.z ) - nodeConst5 ) / ( uintBitsToFloat( nodeUniform3[ 169 ].z ) - nodeConst5 ) ) ) );
		float nodeConst6 = ( nodeVar3 * 7.0 );
		nodeVar4 = trunc( nodeConst6 );
		float nodeConst7 = ( nodeConst6 - trunc( nodeConst6 ) );

		if ( ( ( nodeConst7 == 0.0 ) || ( abs( nodeConst6 ) == uintBitsToFloat( 2139095040u ) ) ) ) {


			if ( ( ( nodeConst6 < 0.0 ) || ( ( 1.0 / nodeConst6 ) < 0.0 ) ) ) {

				nodeVar7 = uintBitsToFloat( 2147483648u );

			} else {

				nodeVar7 = 0.0;

			}

			nodeVar6 = nodeVar7;

		} else {

			nodeVar6 = nodeConst7;

		}

		nodeVar5 = nodeVar6;
		nodeVar8 = sl10_vec3_to_oct_lod( dFdx( nodeVar2 ), dFdy( nodeVar2 ), uintBitsToFloat( nodeUniform3[ 168 ].x ) );
		float nodeConst8 = uintBitsToFloat( nodeUniform3[ 168 ].y );
		nodeVar9 = sl11_vec3_to_oct_with_border( nodeVar2, vec2( nodeConst8, ( 1.0 - ( nodeConst8 * 2.0 ) ) ) );
		vec3 nodeConst9 = vec3( nodeVar9, nodeVar4 );

		if ( ( fract( nodeConst9.z ) == 0.5 ) ) {

			float nodeConst10 = floor( nodeConst9.z );
			nodeVar10 = ( nodeConst10 + mod( nodeConst10, 2.0 ) );

		} else {

			nodeVar10 = round( nodeConst9.z );

		}

		nodeVar11 = textureLod( nodeUniform4, vec3( nodeConst9.xy, int( nodeVar10 ) ), nodeVar8 );

		if ( ( fract( nodeConst9.z ) == 0.5 ) ) {

			float nodeConst11 = floor( nodeConst9.z );
			nodeVar12 = ( nodeConst11 + mod( nodeConst11, 2.0 ) );

		} else {

			nodeVar12 = round( nodeConst9.z );

		}

		nodeVar13 = ( nodeVar11 * vec4( vec3( nodeUniform5[ min( int( nodeVar12 ), 7 ) ].x ), 1.0 ) ).xyz;
		vec3 nodeConst12 = vec3( nodeVar9, ( nodeVar4 + 1.0 ) );

		if ( ( fract( nodeConst12.z ) == 0.5 ) ) {

			float nodeConst13 = floor( nodeConst12.z );
			nodeVar14 = ( nodeConst13 + mod( nodeConst13, 2.0 ) );

		} else {

			nodeVar14 = round( nodeConst12.z );

		}

		nodeVar15 = textureLod( nodeUniform4, vec3( nodeConst12.xy, int( nodeVar14 ) ), nodeVar8 );

		if ( ( fract( nodeConst12.z ) == 0.5 ) ) {

			float nodeConst14 = floor( nodeConst12.z );
			nodeVar16 = ( nodeConst14 + mod( nodeConst14, 2.0 ) );

		} else {

			nodeVar16 = round( nodeConst12.z );

		}

		nodeVar17 = ( nodeVar15 * vec4( vec3( nodeUniform5[ min( int( nodeVar16 ), 7 ) ].x ), 1.0 ) ).xyz;
		nodeVar1 = mix( nodeVar13, nodeVar17, nodeVar5 );
		nodeVar0 = mix( nodeVar0, nodeVar1, nodeConst1 );
		

	}

	float nodeConst15 = uintBitsToFloat( nodeUniform3[ 176 ].w );

	if ( ( nodeConst15 > 0.0010000000474974513 ) ) {

		nodeVar18 = vec4( 0.0, 0.0, 0.0, 0.0 );
		nodeVar19 = 0.0;
		nodeVar20 = normalize( p0 );
		nodeVar21 = 0u;
		nodeVar22 = true;

		while ( true ) {


			if ( ( ! nodeVar22 ) ) {

				nodeVar23 = nodeVar21;
				nodeVar21 = ( nodeVar23 + 1u );
				

			}

			nodeVar22 = false;

			if ( ( ! ( nodeVar21 < nodeUniform3[ 169 ].x ) ) ) {

				break;
				

			}

			uvec4 nodeConst16 = nodeUniform6[ ( ( int( nodeVar21 ) * 29 ) + 1 ) ];
			nodeVar24 = ( vec3( uintBitsToFloat( nodeConst16.x ), uintBitsToFloat( nodeConst16.y ), uintBitsToFloat( nodeConst16.z ) ) * vec3( uintBitsToFloat( nodeUniform6[ ( int( nodeVar21 ) * 29 ) ].w ) ) );
			uvec4 nodeConst17 = nodeUniform6[ ( int( nodeVar21 ) * 29 ) ];
			nodeVar25 = pow( max( dot( nodeVar20, vec3( uintBitsToFloat( nodeConst17.x ), uintBitsToFloat( nodeConst17.y ), uintBitsToFloat( nodeConst17.z ) ) ), 0.0 ), 8.0 );
			nodeVar0 = ( nodeVar0 + ( ( nodeVar24 * vec3( nodeVar25 ) ) * vec3( nodeConst15 ) ) );

		}

		

	}

	nodeVar26 = 0.0;
	nodeVar26 = ( 1.0 - exp( min( 0.0, ( ( - length( p0 ) ) * uintBitsToFloat( nodeUniform3[ 175 ].y ) ) ) ) );
	float nodeConst18 = uintBitsToFloat( nodeUniform3[ 175 ].w );

	if ( ( abs( nodeConst18 ) >= 0.00009999999747378752 ) ) {

		uvec4 nodeConst19 = nodeUniform3[ 8 ];
		uvec4 nodeConst20 = nodeUniform3[ 9 ];
		uvec4 nodeConst21 = nodeUniform3[ 10 ];
		uvec4 nodeConst22 = nodeUniform3[ 11 ];
		mat4 nodeConst23 = mat4( vec4( uintBitsToFloat( nodeConst19.x ), uintBitsToFloat( nodeConst19.y ), uintBitsToFloat( nodeConst19.z ), uintBitsToFloat( nodeConst19.w ) ), vec4( uintBitsToFloat( nodeConst20.x ), uintBitsToFloat( nodeConst20.y ), uintBitsToFloat( nodeConst20.z ), uintBitsToFloat( nodeConst20.w ) ), vec4( uintBitsToFloat( nodeConst21.x ), uintBitsToFloat( nodeConst21.y ), uintBitsToFloat( nodeConst21.z ), uintBitsToFloat( nodeConst21.w ) ), vec4( uintBitsToFloat( nodeConst22.x ), uintBitsToFloat( nodeConst22.y ), uintBitsToFloat( nodeConst22.z ), uintBitsToFloat( nodeConst22.w ) ) );
		nodeVar27 = transpose( mat4( nodeConst23[ 0 ], nodeConst23[ 1 ], nodeConst23[ 2 ], vec4( 0.0, 0.0, 0.0, 1.0 ) ) );
		nodeVar28 = ( nodeVar27 * vec4( p0, 1.0 ) ).y;
		nodeVar29 = ( nodeVar28 - uintBitsToFloat( nodeUniform3[ 175 ].z ) );
		nodeVar30 = ( 1.0 - exp( min( 0.0, ( nodeVar29 * nodeConst18 ) ) ) );
		nodeVar26 = max( nodeVar30, nodeVar26 );
		

	}


	return vec4( nodeVar0, nodeVar26 );

}

sl5_cluster_get_item_range_results sl5_cluster_get_item_range ( uint p0 ) {

	uvec4 nodeVar0;
	uint nodeVar1;
	uint nodeVar2;
	uint nodeVar3;
	uint nodeVar4;
	uint nodeVar5;
	uint nodeVar6;
	sl5_cluster_get_item_range_results nodeVar7;

	int nodeConst0 = ( 0 + ( int( p0 ) * 1 ) );
	int nodeConst1 = ( nodeConst0 >> 2u );
	nodeVar0 = texelFetch( nodeUniform7, ivec2( ( nodeConst1 & 1023 ), ( ( nodeConst1 >> 10u ) + nodeUniform8 ) ), int( 0.0 ) );
	nodeVar1 = nodeVar0[ ( nodeConst0 & 3 ) ];
	nodeVar2 = ( nodeVar1 & 65535u );
	nodeVar3 = ( nodeVar1 >> 16u );
	nodeVar4 = ( nodeVar2 >> 5u );

	if ( ( nodeVar3 == 0u ) ) {

		nodeVar6 = 0u;

	} else {

		nodeVar6 = ( ( ( nodeVar3 - 1u ) >> 5u ) + 1u );

	}

	nodeVar5 = nodeVar6;
	nodeVar7 = sl5_cluster_get_item_range_results( nodeVar2, nodeVar3, nodeVar4, nodeVar5 );

	return nodeVar7;

}

uint sl14_cluster_get_range_clip_mask ( uint p0, uint p1, uint p2 ) {

	int nodeVar0;
	int nodeVar1;
	uint nodeVar2;

	nodeVar0 = clamp( ( int( p1 ) - ( int( p0 ) * 32 ) ), 0, 31 );
	nodeVar1 = min( ( int( p2 ) - int( p1 ) ), ( 32 - nodeVar0 ) );

	if ( ( nodeVar1 == 0 ) ) {

		uint nodeConst0 = 0u;
		nodeVar2 = nodeConst0;

	} else {

		uint nodeConst0 = 0u;
		uint nodeConst1 = ( ( 4294967295u >> uint( ( 32 - nodeVar1 ) ) ) << uint( nodeVar0 ) );
		nodeVar2 = ( ( nodeConst0 & ( ~ nodeConst1 ) ) | ( ( 4294967295u << uint( nodeVar0 ) ) & nodeConst1 ) );

	}


	return nodeVar2;

}

sl15_reflection_process_results sl15_reflection_process ( uint p0, vec3 p1, vec3 p2, vec3 p3, float p4, vec3 p5, vec3 p6, vec4 p7, vec4 p8 ) {

	vec4 nodeVar0;
	vec4 nodeVar1;
	bool nodeVar2;
	uvec4 nodeVar3;
	vec3 nodeVar4;
	uvec4 nodeVar5;
	uvec4 nodeVar6;
	uvec4 nodeVar7;
	uvec4 nodeVar8;
	vec3 nodeVar9;
	float nodeVar10;
	uvec4 nodeVar11;
	uvec4 nodeVar12;
	vec3 nodeVar13;
	vec3 nodeVar14;
	vec3 nodeVar15;
	vec2 nodeVar16;
	bool nodeVar17;
	uvec4 nodeVar18;
	uvec4 nodeVar19;
	uvec4 nodeVar20;
	uvec4 nodeVar21;
	uvec4 nodeVar22;
	vec3 nodeVar23;
	uvec4 nodeVar24;
	vec3 nodeVar25;
	vec3 nodeVar26;
	vec3 nodeVar27;
	float nodeVar28;
	float nodeVar29;
	float nodeVar30;
	vec3 nodeVar31;
	float nodeVar32;
	vec3 nodeVar33;
	uvec4 nodeVar34;
	float nodeVar35;
	float nodeVar36;
	vec2 nodeVar37;
	vec4 nodeVar38;
	uvec4 nodeVar39;
	float nodeVar40;
	vec4 nodeVar41;
	uvec4 nodeVar42;
	uvec4 nodeVar43;
	uvec4 nodeVar44;
	uint nodeVar45;
	bool nodeVar46;
	bool nodeVar47;
	bool nodeVar48;
	uvec4 nodeVar49;
	uvec4 nodeVar50;
	uvec4 nodeVar51;
	uvec4 nodeVar52;
	vec3 nodeVar53;
	float nodeVar54;
	float nodeVar55;
	vec2 nodeVar56;
	vec4 nodeVar57;
	uvec4 nodeVar58;
	float nodeVar59;
	vec4 nodeVar60;
	uvec4 nodeVar61;
	bool nodeVar62;
	float nodeVar63;
	vec4 nodeVar64;
	uvec4 nodeVar65;
	sl15_reflection_process_results nodeVar66;

	nodeVar0 = p7;
	nodeVar1 = p8;
	nodeVar2 = false;
	int nodeConst0 = ( int( p0 ) * 9 );
	nodeVar3 = texelFetch( nodeUniform7, ivec2( ( nodeConst0 & 1023 ), ( ( nodeConst0 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
	nodeVar4 = vec3( uintBitsToFloat( nodeVar3.x ), uintBitsToFloat( nodeVar3.y ), uintBitsToFloat( nodeVar3.z ) );
	int nodeConst1 = int( p0 );
	int nodeConst2 = ( ( nodeConst1 * 9 ) + 5 );
	nodeVar5 = texelFetch( nodeUniform7, ivec2( ( nodeConst2 & 1023 ), ( ( nodeConst2 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
	int nodeConst3 = ( ( nodeConst1 * 9 ) + 6 );
	nodeVar6 = texelFetch( nodeUniform7, ivec2( ( nodeConst3 & 1023 ), ( ( nodeConst3 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
	int nodeConst4 = ( ( nodeConst1 * 9 ) + 7 );
	nodeVar7 = texelFetch( nodeUniform7, ivec2( ( nodeConst4 & 1023 ), ( ( nodeConst4 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
	int nodeConst5 = ( ( nodeConst1 * 9 ) + 8 );
	nodeVar8 = texelFetch( nodeUniform7, ivec2( ( nodeConst5 & 1023 ), ( ( nodeConst5 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
	nodeVar9 = ( mat4( vec4( uintBitsToFloat( nodeVar5.x ), uintBitsToFloat( nodeVar5.y ), uintBitsToFloat( nodeVar5.z ), uintBitsToFloat( nodeVar5.w ) ), vec4( uintBitsToFloat( nodeVar6.x ), uintBitsToFloat( nodeVar6.y ), uintBitsToFloat( nodeVar6.z ), uintBitsToFloat( nodeVar6.w ) ), vec4( uintBitsToFloat( nodeVar7.x ), uintBitsToFloat( nodeVar7.y ), uintBitsToFloat( nodeVar7.z ), uintBitsToFloat( nodeVar7.w ) ), vec4( uintBitsToFloat( nodeVar8.x ), uintBitsToFloat( nodeVar8.y ), uintBitsToFloat( nodeVar8.z ), uintBitsToFloat( nodeVar8.w ) ) ) * vec4( p1, 1.0 ) ).xyz;

	if ( any( greaterThan( abs( nodeVar9 ), nodeVar4 ) ) ) {

		nodeVar2 = true;
		

	}


	if ( ( ! nodeVar2 ) ) {

		nodeVar10 = 1.0;
		int nodeConst6 = ( ( int( p0 ) * 9 ) + 3 );
		nodeVar11 = texelFetch( nodeUniform7, ivec2( ( nodeConst6 & 1023 ), ( ( nodeConst6 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );

		if ( ( uintBitsToFloat( nodeVar11.x ) != 0.0 ) ) {

			int nodeConst7 = ( ( int( p0 ) * 9 ) + 3 );
			nodeVar12 = texelFetch( nodeUniform7, ivec2( ( nodeConst7 & 1023 ), ( ( nodeConst7 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
			nodeVar13 = min( vec3( uintBitsToFloat( nodeVar12.x ) ), nodeVar4 );
			nodeVar14 = ( ( abs( nodeVar9 ) - nodeVar4 ) + nodeVar13 );
			nodeVar15 = ( nodeVar14 / nodeVar13 );
			nodeVar15 = clamp( ( vec3( 1.0 ) - nodeVar15 ), vec3( 0.0, 0.0, 0.0 ), vec3( 1.0, 1.0, 1.0 ) );
			nodeVar10 = pow( ( ( nodeVar15.x * nodeVar15.y ) * nodeVar15.z ), 2.0 );
			

		}

		uvec4 nodeConst8 = nodeUniform3[ 168 ];
		nodeVar16 = vec2( uintBitsToFloat( nodeConst8.z ), uintBitsToFloat( nodeConst8.w ) );
		int nodeConst9 = ( ( int( p0 ) * 9 ) + 2 );
		nodeVar18 = texelFetch( nodeUniform7, ivec2( ( nodeConst9 & 1023 ), ( ( nodeConst9 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );

		if ( ( uintBitsToFloat( nodeVar18.w ) > 0.0 ) ) {

			nodeVar17 = ( nodeVar1.w < 1.0 );

		} else {

			nodeVar17 = false;

		}


		if ( nodeVar17 ) {

			int nodeConst10 = int( p0 );
			int nodeConst11 = ( ( nodeConst10 * 9 ) + 5 );
			nodeVar19 = texelFetch( nodeUniform7, ivec2( ( nodeConst11 & 1023 ), ( ( nodeConst11 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
			int nodeConst12 = ( ( nodeConst10 * 9 ) + 6 );
			nodeVar20 = texelFetch( nodeUniform7, ivec2( ( nodeConst12 & 1023 ), ( ( nodeConst12 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
			int nodeConst13 = ( ( nodeConst10 * 9 ) + 7 );
			nodeVar21 = texelFetch( nodeUniform7, ivec2( ( nodeConst13 & 1023 ), ( ( nodeConst13 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
			int nodeConst14 = ( ( nodeConst10 * 9 ) + 8 );
			nodeVar22 = texelFetch( nodeUniform7, ivec2( ( nodeConst14 & 1023 ), ( ( nodeConst14 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
			nodeVar23 = ( mat4( vec4( uintBitsToFloat( nodeVar19.x ), uintBitsToFloat( nodeVar19.y ), uintBitsToFloat( nodeVar19.z ), uintBitsToFloat( nodeVar19.w ) ), vec4( uintBitsToFloat( nodeVar20.x ), uintBitsToFloat( nodeVar20.y ), uintBitsToFloat( nodeVar20.z ), uintBitsToFloat( nodeVar20.w ) ), vec4( uintBitsToFloat( nodeVar21.x ), uintBitsToFloat( nodeVar21.y ), uintBitsToFloat( nodeVar21.z ), uintBitsToFloat( nodeVar21.w ) ), vec4( uintBitsToFloat( nodeVar22.x ), uintBitsToFloat( nodeVar22.y ), uintBitsToFloat( nodeVar22.z ), uintBitsToFloat( nodeVar22.w ) ) ) * vec4( p2, 0.0 ) ).xyz;
			int nodeConst15 = ( ( int( p0 ) * 9 ) + 3 );
			nodeVar24 = texelFetch( nodeUniform7, ivec2( ( nodeConst15 & 1023 ), ( ( nodeConst15 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );

			if ( ( nodeVar24.z != 0u ) ) {

				nodeVar25 = normalize( nodeVar23 );
				nodeVar26 = ( ( nodeVar4 - nodeVar9 ) / nodeVar25 );
				nodeVar27 = ( ( ( - nodeVar4 ) - nodeVar9 ) / nodeVar25 );
				bvec3 nodeConst16 = greaterThan( nodeVar25, vec3( 0.0, 0.0, 0.0 ) );

				if ( nodeConst16[ 0 ] ) {

					nodeVar28 = nodeVar26[ 0 ];

				} else {

					nodeVar28 = nodeVar27[ 0 ];

				}


				if ( nodeConst16[ 1 ] ) {

					nodeVar29 = nodeVar26[ 1 ];

				} else {

					nodeVar29 = nodeVar27[ 1 ];

				}


				if ( nodeConst16[ 2 ] ) {

					nodeVar30 = nodeVar26[ 2 ];

				} else {

					nodeVar30 = nodeVar27[ 2 ];

				}

				nodeVar31 = vec3( nodeVar28, nodeVar29, nodeVar30 );
				nodeVar32 = min( min( nodeVar31.x, nodeVar31.y ), nodeVar31.z );
				nodeVar33 = ( nodeVar9 + ( nodeVar25 * vec3( nodeVar32 ) ) );
				int nodeConst17 = ( ( int( p0 ) * 9 ) + 1 );
				nodeVar34 = texelFetch( nodeUniform7, ivec2( ( nodeConst17 & 1023 ), ( ( nodeConst17 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
				nodeVar23 = ( nodeVar33 - vec3( uintBitsToFloat( nodeVar34.x ), uintBitsToFloat( nodeVar34.y ), uintBitsToFloat( nodeVar34.z ) ) );
				

			}

			nodeVar35 = max( 0.0, ( nodeVar10 - nodeVar1.w ) );
			nodeVar36 = ( sqrt( p4 ) * 7.0 );
			nodeVar37 = sl11_vec3_to_oct_with_border( nodeVar23, nodeVar16 );
			int nodeConst18 = ( int( p0 ) * 9 );
			nodeVar39 = texelFetch( nodeUniform7, ivec2( ( nodeConst18 & 1023 ), ( ( nodeConst18 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
			vec3 nodeConst19 = vec3( nodeVar37, uintBitsToFloat( nodeVar39.w ) );

			if ( ( fract( nodeConst19.z ) == 0.5 ) ) {

				float nodeConst20 = floor( nodeConst19.z );
				nodeVar40 = ( nodeConst20 + mod( nodeConst20, 2.0 ) );

			} else {

				nodeVar40 = round( nodeConst19.z );

			}

			nodeVar41 = textureLod( nodeUniform10, vec3( nodeConst19.xy, int( nodeVar40 ) ), nodeVar36 );
			nodeVar38.xyz = ( nodeVar41.xyz * vec3( 1.0 ) );
			int nodeConst21 = ( ( int( p0 ) * 9 ) + 4 );
			nodeVar42 = texelFetch( nodeUniform7, ivec2( ( nodeConst21 & 1023 ), ( ( nodeConst21 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
			nodeVar38.xyz = ( nodeVar38.xyz * vec3( uintBitsToFloat( nodeVar42.x ) ) );
			nodeVar38.w = nodeVar35;
			int nodeConst22 = ( ( int( p0 ) * 9 ) + 2 );
			nodeVar43 = texelFetch( nodeUniform7, ivec2( ( nodeConst22 & 1023 ), ( ( nodeConst22 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
			nodeVar38.xyz = ( nodeVar38.xyz * vec3( uintBitsToFloat( nodeVar43.w ) ) );
			nodeVar38.xyz = ( nodeVar38.xyz * vec3( nodeVar38.w ) );
			nodeVar1 = ( nodeVar1 + nodeVar38 );
			

		}


		if ( ( nodeVar0.w >= 1.0 ) ) {

			nodeVar2 = true;
			

		}


		if ( ( ! nodeVar2 ) ) {

			int nodeConst23 = ( ( int( p0 ) * 9 ) + 3 );
			nodeVar44 = texelFetch( nodeUniform7, ivec2( ( nodeConst23 & 1023 ), ( ( nodeConst23 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
			nodeVar45 = nodeVar44.w;
			nodeVar46 = false;

			while ( true ) {


				if ( nodeVar46 ) {

					nodeVar47 = true;

				} else {

					nodeVar47 = ( nodeVar45 == 0u );

				}


				if ( nodeVar47 ) {

					nodeVar46 = true;
					break;
					

				}


				if ( nodeVar46 ) {

					nodeVar48 = true;

				} else {

					nodeVar48 = ( nodeVar45 == 1u );

				}


				if ( nodeVar48 ) {

					nodeVar46 = true;
					int nodeConst24 = int( p0 );
					int nodeConst25 = ( ( nodeConst24 * 9 ) + 5 );
					nodeVar49 = texelFetch( nodeUniform7, ivec2( ( nodeConst25 & 1023 ), ( ( nodeConst25 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
					int nodeConst26 = ( ( nodeConst24 * 9 ) + 6 );
					nodeVar50 = texelFetch( nodeUniform7, ivec2( ( nodeConst26 & 1023 ), ( ( nodeConst26 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
					int nodeConst27 = ( ( nodeConst24 * 9 ) + 7 );
					nodeVar51 = texelFetch( nodeUniform7, ivec2( ( nodeConst27 & 1023 ), ( ( nodeConst27 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
					int nodeConst28 = ( ( nodeConst24 * 9 ) + 8 );
					nodeVar52 = texelFetch( nodeUniform7, ivec2( ( nodeConst28 & 1023 ), ( ( nodeConst28 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
					nodeVar53 = ( mat4( vec4( uintBitsToFloat( nodeVar49.x ), uintBitsToFloat( nodeVar49.y ), uintBitsToFloat( nodeVar49.z ), uintBitsToFloat( nodeVar49.w ) ), vec4( uintBitsToFloat( nodeVar50.x ), uintBitsToFloat( nodeVar50.y ), uintBitsToFloat( nodeVar50.z ), uintBitsToFloat( nodeVar50.w ) ), vec4( uintBitsToFloat( nodeVar51.x ), uintBitsToFloat( nodeVar51.y ), uintBitsToFloat( nodeVar51.z ), uintBitsToFloat( nodeVar51.w ) ), vec4( uintBitsToFloat( nodeVar52.x ), uintBitsToFloat( nodeVar52.y ), uintBitsToFloat( nodeVar52.z ), uintBitsToFloat( nodeVar52.w ) ) ) * vec4( p3, 0.0 ) ).xyz;
					nodeVar54 = max( 0.0, ( nodeVar10 - nodeVar0.w ) );
					nodeVar55 = 7.0;
					nodeVar56 = sl11_vec3_to_oct_with_border( nodeVar53, nodeVar16 );
					int nodeConst29 = ( int( p0 ) * 9 );
					nodeVar58 = texelFetch( nodeUniform7, ivec2( ( nodeConst29 & 1023 ), ( ( nodeConst29 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
					vec3 nodeConst30 = vec3( nodeVar56, uintBitsToFloat( nodeVar58.w ) );

					if ( ( fract( nodeConst30.z ) == 0.5 ) ) {

						float nodeConst31 = floor( nodeConst30.z );
						nodeVar59 = ( nodeConst31 + mod( nodeConst31, 2.0 ) );

					} else {

						nodeVar59 = round( nodeConst30.z );

					}

					nodeVar60 = textureLod( nodeUniform10, vec3( nodeConst30.xy, int( nodeVar59 ) ), nodeVar55 );
					nodeVar57.xyz = nodeVar60.xyz;
					int nodeConst32 = ( ( int( p0 ) * 9 ) + 4 );
					nodeVar61 = texelFetch( nodeUniform7, ivec2( ( nodeConst32 & 1023 ), ( ( nodeConst32 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
					nodeVar57.xyz = ( nodeVar57.xyz * vec3( uintBitsToFloat( nodeVar61.x ) ) );
					nodeVar57.w = nodeVar54;
					nodeVar57.xyz = ( nodeVar57.xyz * vec3( nodeVar57.w ) );
					nodeVar0 = ( nodeVar0 + nodeVar57 );
					break;
					

				}


				if ( nodeVar46 ) {

					nodeVar62 = true;

				} else {

					nodeVar62 = ( nodeVar45 == 2u );

				}


				if ( nodeVar62 ) {

					nodeVar46 = true;
					nodeVar63 = max( 0.0, ( nodeVar10 - nodeVar0.w ) );
					int nodeConst33 = ( ( int( p0 ) * 9 ) + 2 );
					nodeVar65 = texelFetch( nodeUniform7, ivec2( ( nodeConst33 & 1023 ), ( ( nodeConst33 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
					nodeVar64.xyz = vec3( uintBitsToFloat( nodeVar65.x ), uintBitsToFloat( nodeVar65.y ), uintBitsToFloat( nodeVar65.z ) );
					nodeVar64.w = nodeVar63;
					nodeVar64.xyz = ( nodeVar64.xyz * vec3( nodeVar64.w ) );
					nodeVar0 = ( nodeVar0 + nodeVar64 );
					break;
					

				}

				break;

			}

			

		}

		

	}

	nodeVar66 = sl15_reflection_process_results( nodeVar0, nodeVar1 );

	return nodeVar66;

}

vec3 sl6_F0 ( float p0, float p1, vec3 p2 ) {

	float nodeVar0;

	nodeVar0 = ( ( 0.1599999964237213 * p1 ) * p1 );

	return mix( vec3( nodeVar0 ), p2, vec3( p0 ) );

}

vec3 sl7_prefiltered_dfg ( float p0, float p1 ) {

	vec2 nodeVar0;
	vec2 nodeVar1;
	bool nodeVar2;
	vec2 nodeVar3;
	vec2 nodeVar4;

	nodeVar0 = vec2( p1, ( 1.0 - p0 ) );
	nodeVar2 = bool( nodeUniform12 );

	if ( nodeVar2 ) {

		nodeVar3 = nodeVar0;
		nodeVar1 = vec2( nodeVar3.x, 1.0 - nodeVar3.y );

	} else {

		nodeVar1 = nodeVar0;

	}

	nodeVar4 = textureLod( nodeUniform11, nodeVar1, 0.0 ).xy;

	return vec4( vec3( nodeVar4, 0.0 ), 1.0 ).xyz;

}

vec3 sl8_get_energy_compensation ( vec3 p0, float p1 ) {

	


	return ( vec3( 1.0 ) + ( p0 * vec3( ( ( 1.0 / p1 ) - 1.0 ) ) ) );

}

float sl16_sample_directional_pcf_shadow ( vec2 p0, vec4 p1, float p2 ) {

	bool nodeVar0;
	vec2 nodeVar1;
	float nodeVar2;
	float nodeVar3;
	float nodeVar4;
	float nodeVar5;
	mat2 nodeVar6;
	float nodeVar7;
	uint nodeVar8;
	bool nodeVar9;
	uint nodeVar10;
	vec2 nodeVar11;
	vec2 nodeVar12;
	vec2 nodeVar13;
	float nodeVar14;
	float nodeVar15;

	nodeVar0 = false;
	nodeVar1 = p1.xy;
	nodeVar2 = p1.z;

	if ( ( ! nodeVar0 ) ) {

		nodeVar3 = ( ( sl17_quick_hash( ( vec4( vec2( gl_FragCoord.xy.x, nodeUniform13.y - gl_FragCoord.xy.y ), ( godot_clip_position.z / godot_clip_position.w ), ( 1.0 / godot_clip_position.w ) ).xy + vec2( ( p2 * 5.588237762451172 ) ) ) ) * 2.0 ) * 3.1415927410125732 );
		nodeVar4 = sin( nodeVar3 );
		nodeVar5 = cos( nodeVar3 );
		nodeVar6 = mat2( vec2( nodeVar5, ( - nodeVar4 ) ), vec2( nodeVar4, nodeVar5 ) );
		nodeVar7 = 0.0;
		nodeVar8 = 0u;
		nodeVar9 = true;

		while ( true ) {


			if ( ( ! nodeVar9 ) ) {

				nodeVar10 = nodeVar8;
				nodeVar8 = ( nodeVar10 + 1u );
				

			}

			nodeVar9 = false;

			if ( ( ! ( nodeVar8 < 4u ) ) ) {

				break;
				

			}

			uvec4 nodeConst0 = nodeUniform3[ ( ( int( nodeVar8 ) * 1 ) + 71 ) ];
			vec4 nodeConst1 = vec4( ( nodeVar1 + ( p0 * ( nodeVar6 * vec4( uintBitsToFloat( nodeConst0.x ), uintBitsToFloat( nodeConst0.y ), uintBitsToFloat( nodeConst0.z ), uintBitsToFloat( nodeConst0.w ) ).xy ) ) ), nodeVar2, 1.0 );
			nodeVar11 = ( nodeConst1.xy / vec2( nodeConst1.w ) );

			if ( false ) {

				nodeVar13 = nodeVar11;
				nodeVar12 = vec2( nodeVar13.x, 1.0 - nodeVar13.y );

			} else {

				nodeVar12 = nodeVar11;

			}

			nodeVar14 = textureLod( nodeUniform14, vec3( nodeVar12, ( 1.0 - ( nodeConst1.z / nodeConst1.w ) ) ), 0.0 );
			nodeVar7 = ( nodeVar7 + nodeVar14 );

		}

		nodeVar15 = ( nodeVar7 * ( 1.0 / 4.0 ) );
		nodeVar0 = true;
		

	}


	return nodeVar15;

}

float sl18_blur_shadow ( float p0 ) {

	


	return p0;

}

sl23_light_process_omni_results sl23_light_process_omni ( uint p0, vec3 p1, vec3 p2, vec3 p3, vec3 p4, vec3 p5, vec3 p6, float p7, float p8, float p9, vec3 p10, float p11, vec2 p12, vec3 p13, vec3 p14, vec3 p15 ) {

	float nodeVar0;
	vec3 nodeVar1;
	vec3 nodeVar2;
	uvec4 nodeVar3;
	vec3 nodeVar4;
	float nodeVar5;
	uvec4 nodeVar6;
	uvec4 nodeVar7;
	float nodeVar8;
	float nodeVar9;
	float nodeVar10;
	bool nodeVar11;
	uvec4 nodeVar12;
	vec2 nodeVar13;
	uvec4 nodeVar14;
	vec4 nodeVar15;
	uvec4 nodeVar16;
	vec2 nodeVar17;
	uvec4 nodeVar18;
	uvec4 nodeVar19;
	uvec4 nodeVar20;
	uvec4 nodeVar21;
	vec3 nodeVar22;
	float nodeVar23;
	vec3 nodeVar24;
	uvec4 nodeVar25;
	uvec4 nodeVar26;
	uvec4 nodeVar27;
	uvec4 nodeVar28;
	vec3 nodeVar29;
	uvec4 nodeVar30;
	vec3 nodeVar31;
	vec4 nodeVar32;
	vec3 nodeVar33;
	vec2 nodeVar34;
	uvec4 nodeVar35;
	float nodeVar36;
	uvec4 nodeVar37;
	uvec4 nodeVar38;
	uvec4 nodeVar39;
	uvec4 nodeVar40;
	vec3 nodeVar41;
	vec3 nodeVar42;
	uvec4 nodeVar43;
	sl19_light_compute_results nodeVar44;
	sl23_light_process_omni_results nodeVar45;

	nodeVar0 = p11;
	nodeVar1 = p14;
	nodeVar2 = p15;
	int nodeConst0 = ( int( p0 ) * 14 );
	nodeVar3 = texelFetch( nodeUniform7, ivec2( ( nodeConst0 & 1023 ), ( ( nodeConst0 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
	nodeVar4 = ( vec3( uintBitsToFloat( nodeVar3.x ), uintBitsToFloat( nodeVar3.y ), uintBitsToFloat( nodeVar3.z ) ) - p1 );
	nodeVar5 = length( nodeVar4 );
	int nodeConst1 = ( int( p0 ) * 14 );
	nodeVar6 = texelFetch( nodeUniform7, ivec2( ( nodeConst1 & 1023 ), ( ( nodeConst1 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
	int nodeConst2 = ( ( int( p0 ) * 14 ) + 2 );
	nodeVar7 = texelFetch( nodeUniform7, ivec2( ( nodeConst2 & 1023 ), ( ( nodeConst2 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
	nodeVar8 = sl24_get_omni_attenuation( nodeVar5, uintBitsToFloat( nodeVar6.w ), uintBitsToFloat( nodeVar7.w ) );
	nodeVar9 = 0.0;
	nodeVar10 = 1.0;

	if ( ( nodeVar8 > 1.1754943508222875e-38 ) ) {

		int nodeConst3 = ( ( int( p0 ) * 14 ) + 5 );
		nodeVar12 = texelFetch( nodeUniform7, ivec2( ( nodeConst3 & 1023 ), ( ( nodeConst3 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		nodeVar11 = ( uintBitsToFloat( nodeVar12.y ) > 0.0010000000474974513 );

	} else {

		nodeVar11 = false;

	}


	if ( nodeVar11 ) {

		uvec4 nodeConst4 = nodeUniform3[ 167 ];
		nodeVar13 = vec2( uintBitsToFloat( nodeConst4.x ), uintBitsToFloat( nodeConst4.y ) );
		int nodeConst5 = ( ( int( p0 ) * 14 ) + 6 );
		nodeVar14 = texelFetch( nodeUniform7, ivec2( ( nodeConst5 & 1023 ), ( ( nodeConst5 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		nodeVar15 = vec4( uintBitsToFloat( nodeVar14.x ), uintBitsToFloat( nodeVar14.y ), uintBitsToFloat( nodeVar14.z ), uintBitsToFloat( nodeVar14.w ) );
		nodeVar15.xy = ( nodeVar15.xy + nodeVar13 );
		nodeVar15.zw = ( nodeVar15.zw - ( nodeVar13 * vec2( 2.0 ) ) );
		int nodeConst6 = ( ( int( p0 ) * 14 ) + 1 );
		nodeVar16 = texelFetch( nodeUniform7, ivec2( ( nodeConst6 & 1023 ), ( ( nodeConst6 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		nodeVar17 = vec3( uintBitsToFloat( nodeVar16.x ), uintBitsToFloat( nodeVar16.y ), uintBitsToFloat( nodeVar16.z ) ).xy;
		int nodeConst7 = int( p0 );
		int nodeConst8 = ( ( nodeConst7 * 14 ) + 7 );
		nodeVar18 = texelFetch( nodeUniform7, ivec2( ( nodeConst8 & 1023 ), ( ( nodeConst8 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		int nodeConst9 = ( ( nodeConst7 * 14 ) + 8 );
		nodeVar19 = texelFetch( nodeUniform7, ivec2( ( nodeConst9 & 1023 ), ( ( nodeConst9 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		int nodeConst10 = ( ( nodeConst7 * 14 ) + 9 );
		nodeVar20 = texelFetch( nodeUniform7, ivec2( ( nodeConst10 & 1023 ), ( ( nodeConst10 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		int nodeConst11 = ( ( nodeConst7 * 14 ) + 10 );
		nodeVar21 = texelFetch( nodeUniform7, ivec2( ( nodeConst11 & 1023 ), ( ( nodeConst11 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		nodeVar22 = ( mat4( vec4( uintBitsToFloat( nodeVar18.x ), uintBitsToFloat( nodeVar18.y ), uintBitsToFloat( nodeVar18.z ), uintBitsToFloat( nodeVar18.w ) ), vec4( uintBitsToFloat( nodeVar19.x ), uintBitsToFloat( nodeVar19.y ), uintBitsToFloat( nodeVar19.z ), uintBitsToFloat( nodeVar19.w ) ), vec4( uintBitsToFloat( nodeVar20.x ), uintBitsToFloat( nodeVar20.y ), uintBitsToFloat( nodeVar20.z ), uintBitsToFloat( nodeVar20.w ) ), vec4( uintBitsToFloat( nodeVar21.x ), uintBitsToFloat( nodeVar21.y ), uintBitsToFloat( nodeVar21.z ), uintBitsToFloat( nodeVar21.w ) ) ) * vec4( p1, 1.0 ) ).xyz;
		nodeVar23 = length( nodeVar22 );
		nodeVar24 = normalize( nodeVar22 );
		int nodeConst12 = int( p0 );
		int nodeConst13 = ( ( nodeConst12 * 14 ) + 7 );
		nodeVar25 = texelFetch( nodeUniform7, ivec2( ( nodeConst13 & 1023 ), ( ( nodeConst13 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		int nodeConst14 = ( ( nodeConst12 * 14 ) + 8 );
		nodeVar26 = texelFetch( nodeUniform7, ivec2( ( nodeConst14 & 1023 ), ( ( nodeConst14 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		int nodeConst15 = ( ( nodeConst12 * 14 ) + 9 );
		nodeVar27 = texelFetch( nodeUniform7, ivec2( ( nodeConst15 & 1023 ), ( ( nodeConst15 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		int nodeConst16 = ( ( nodeConst12 * 14 ) + 10 );
		nodeVar28 = texelFetch( nodeUniform7, ivec2( ( nodeConst16 & 1023 ), ( ( nodeConst16 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		mat4 nodeConst17 = mat4( vec4( uintBitsToFloat( nodeVar25.x ), uintBitsToFloat( nodeVar25.y ), uintBitsToFloat( nodeVar25.z ), uintBitsToFloat( nodeVar25.w ) ), vec4( uintBitsToFloat( nodeVar26.x ), uintBitsToFloat( nodeVar26.y ), uintBitsToFloat( nodeVar26.z ), uintBitsToFloat( nodeVar26.w ) ), vec4( uintBitsToFloat( nodeVar27.x ), uintBitsToFloat( nodeVar27.y ), uintBitsToFloat( nodeVar27.z ), uintBitsToFloat( nodeVar27.w ) ), vec4( uintBitsToFloat( nodeVar28.x ), uintBitsToFloat( nodeVar28.y ), uintBitsToFloat( nodeVar28.z ), uintBitsToFloat( nodeVar28.w ) ) );
		nodeVar29 = normalize( ( mat3( vec3( nodeConst17[ 0 ][ 0 ], nodeConst17[ 0 ][ 1 ], nodeConst17[ 0 ][ 2 ] ), vec3( nodeConst17[ 1 ][ 0 ], nodeConst17[ 1 ][ 1 ], nodeConst17[ 1 ][ 2 ] ), vec3( nodeConst17[ 2 ][ 0 ], nodeConst17[ 2 ][ 1 ], nodeConst17[ 2 ][ 2 ] ) ) * p3 ) );
		int nodeConst18 = ( ( int( p0 ) * 14 ) + 11 );
		nodeVar30 = texelFetch( nodeUniform7, ivec2( ( nodeConst18 & 1023 ), ( ( nodeConst18 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		nodeVar31 = ( ( nodeVar29 * vec3( uintBitsToFloat( nodeVar30.y ) ) ) * vec3( ( 1.0 - abs( dot( nodeVar29, nodeVar24 ) ) ) ) );
		nodeVar32 = nodeVar15;
		nodeVar33 = normalize( ( nodeVar24 + nodeVar31 ) );

		if ( ( nodeVar33.z >= 0.0 ) ) {

			nodeVar32.xy = ( nodeVar32.xy + nodeVar17 );
			nodeVar17 = ( nodeVar17 * vec2( -1.0 ) );
			

		}

		nodeVar33.z = ( 1.0 + abs( nodeVar33.z ) );
		nodeVar34 = ( nodeVar33.xy / vec2( nodeVar33.z ) );
		int nodeConst19 = ( ( int( p0 ) * 14 ) + 11 );
		nodeVar35 = texelFetch( nodeUniform7, ivec2( ( nodeConst19 & 1023 ), ( ( nodeConst19 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		nodeVar36 = ( nodeVar23 - uintBitsToFloat( nodeVar35.x ) );
		int nodeConst20 = ( int( p0 ) * 14 );
		nodeVar37 = texelFetch( nodeUniform7, ivec2( ( nodeConst20 & 1023 ), ( ( nodeConst20 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		nodeVar36 = ( nodeVar36 * uintBitsToFloat( nodeVar37.w ) );
		nodeVar36 = ( 1.0 - nodeVar36 );
		int nodeConst21 = ( ( int( p0 ) * 14 ) + 12 );
		nodeVar38 = texelFetch( nodeUniform7, ivec2( ( nodeConst21 & 1023 ), ( ( nodeConst21 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		int nodeConst22 = ( ( int( p0 ) * 14 ) + 5 );
		nodeVar39 = texelFetch( nodeUniform7, ivec2( ( nodeConst22 & 1023 ), ( ( nodeConst22 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
		nodeVar10 = mix( 1.0, sl25_sample_omni_pcf_shadow( ( uintBitsToFloat( nodeVar38.x ) / nodeVar33.z ), nodeVar34, nodeVar32, nodeVar17, nodeVar36, p9 ), uintBitsToFloat( nodeVar39.y ) );
		

	}

	int nodeConst23 = ( ( int( p0 ) * 14 ) + 2 );
	nodeVar40 = texelFetch( nodeUniform7, ivec2( ( nodeConst23 & 1023 ), ( ( nodeConst23 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
	nodeVar41 = vec3( uintBitsToFloat( nodeVar40.x ), uintBitsToFloat( nodeVar40.y ), uintBitsToFloat( nodeVar40.z ) );
	nodeVar42 = ( nodeVar4 / vec3( nodeVar5 ) );
	int nodeConst24 = ( ( int( p0 ) * 14 ) + 5 );
	nodeVar43 = texelFetch( nodeUniform7, ivec2( ( nodeConst24 & 1023 ), ( ( nodeConst24 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
	nodeVar44 = sl19_light_compute( p3, nodeVar42, p2, nodeVar9, nodeVar41, false, ( nodeVar8 * nodeVar10 ), p6, p7, p8, uintBitsToFloat( nodeVar43.x ), p10, nodeVar0, p12, p13, nodeVar1, nodeVar2 );
	nodeVar0 = nodeVar44.m0;
	nodeVar1 = nodeVar44.m1;
	nodeVar2 = nodeVar44.m2;
	nodeVar45 = sl23_light_process_omni_results( nodeVar0, nodeVar1, nodeVar2 );

	return nodeVar45;

}

sl26_light_process_spot_results sl26_light_process_spot ( uint p0, vec3 p1, vec3 p2, vec3 p3, vec3 p4, vec3 p5, vec3 p6, float p7, float p8, float p9, vec3 p10, float p11, vec2 p12, vec3 p13, vec3 p14, vec3 p15 ) {

	float nodeVar0;
	vec3 nodeVar1;
	vec3 nodeVar2;
	uvec4 nodeVar3;
	vec3 nodeVar4;
	float nodeVar5;
	vec3 nodeVar6;
	uvec4 nodeVar7;
	uvec4 nodeVar8;
	float nodeVar9;
	uvec4 nodeVar10;
	vec3 nodeVar11;
	uvec4 nodeVar12;
	float nodeVar13;
	float nodeVar14;
	float nodeVar15;
	uvec4 nodeVar16;
	float nodeVar17;
	float nodeVar18;
	bool nodeVar19;
	uvec4 nodeVar20;
	uvec4 nodeVar21;
	vec3 nodeVar22;
	vec4 nodeVar23;
	uvec4 nodeVar24;
	uvec4 nodeVar25;
	uvec4 nodeVar26;
	uvec4 nodeVar27;
	vec4 nodeVar28;
	uvec4 nodeVar29;
	uvec4 nodeVar30;
	uvec4 nodeVar31;
	vec3 nodeVar32;
	uvec4 nodeVar33;
	uvec4 nodeVar34;
	uvec4 nodeVar35;
	vec3 nodeVar36;
	uvec4 nodeVar37;
	sl19_light_compute_results nodeVar38;
	sl26_light_process_spot_results nodeVar39;

	nodeVar0 = p11;
	nodeVar1 = p14;
	nodeVar2 = p15;
	int nodeConst0 = ( int( p0 ) * 14 );
	nodeVar3 = texelFetch( nodeUniform7, ivec2( ( nodeConst0 & 1023 ), ( ( nodeConst0 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
	nodeVar4 = ( vec3( uintBitsToFloat( nodeVar3.x ), uintBitsToFloat( nodeVar3.y ), uintBitsToFloat( nodeVar3.z ) ) - p1 );
	nodeVar5 = length( nodeVar4 );
	nodeVar6 = ( nodeVar4 / vec3( nodeVar5 ) );
	int nodeConst1 = ( int( p0 ) * 14 );
	nodeVar7 = texelFetch( nodeUniform7, ivec2( ( nodeConst1 & 1023 ), ( ( nodeConst1 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
	int nodeConst2 = ( ( int( p0 ) * 14 ) + 2 );
	nodeVar8 = texelFetch( nodeUniform7, ivec2( ( nodeConst2 & 1023 ), ( ( nodeConst2 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
	nodeVar9 = sl24_get_omni_attenuation( nodeVar5, uintBitsToFloat( nodeVar7.w ), uintBitsToFloat( nodeVar8.w ) );
	int nodeConst3 = ( ( int( p0 ) * 14 ) + 1 );
	nodeVar10 = texelFetch( nodeUniform7, ivec2( ( nodeConst3 & 1023 ), ( ( nodeConst3 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
	nodeVar11 = vec3( uintBitsToFloat( nodeVar10.x ), uintBitsToFloat( nodeVar10.y ), uintBitsToFloat( nodeVar10.z ) );
	int nodeConst4 = ( ( int( p0 ) * 14 ) + 4 );
	nodeVar12 = texelFetch( nodeUniform7, ivec2( ( nodeConst4 & 1023 ), ( ( nodeConst4 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
	nodeVar13 = uintBitsToFloat( nodeVar12.w );
	nodeVar14 = max( dot( ( - nodeVar6 ), nodeVar11 ), nodeVar13 );
	nodeVar15 = max( 0.00009999999747378752, ( ( 1.0 - nodeVar14 ) / ( 1.0 - nodeVar13 ) ) );
	int nodeConst5 = ( ( int( p0 ) * 14 ) + 3 );
	nodeVar16 = texelFetch( nodeUniform7, ivec2( ( nodeConst5 & 1023 ), ( ( nodeConst5 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
	nodeVar9 = ( nodeVar9 * ( 1.0 - pow( nodeVar15, uintBitsToFloat( nodeVar16.w ) ) ) );
	nodeVar17 = 0.0;
	nodeVar18 = 1.0;

	if ( ( nodeVar9 > 1.1754943508222875e-38 ) ) {

		int nodeConst6 = ( ( int( p0 ) * 14 ) + 5 );
		nodeVar20 = texelFetch( nodeUniform7, ivec2( ( nodeConst6 & 1023 ), ( ( nodeConst6 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		nodeVar19 = ( uintBitsToFloat( nodeVar20.y ) > 0.0010000000474974513 );

	} else {

		nodeVar19 = false;

	}


	if ( nodeVar19 ) {

		int nodeConst7 = ( ( int( p0 ) * 14 ) + 11 );
		nodeVar21 = texelFetch( nodeUniform7, ivec2( ( nodeConst7 & 1023 ), ( ( nodeConst7 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		nodeVar22 = ( ( ( p3 * vec3( nodeVar5 ) ) * vec3( uintBitsToFloat( nodeVar21.y ) ) ) * vec3( ( 1.0 - abs( dot( p3, nodeVar6 ) ) ) ) );
		nodeVar23 = vec4( ( p1 + nodeVar22 ), 1.0 );
		int nodeConst8 = int( p0 );
		int nodeConst9 = ( ( nodeConst8 * 14 ) + 7 );
		nodeVar24 = texelFetch( nodeUniform7, ivec2( ( nodeConst9 & 1023 ), ( ( nodeConst9 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		int nodeConst10 = ( ( nodeConst8 * 14 ) + 8 );
		nodeVar25 = texelFetch( nodeUniform7, ivec2( ( nodeConst10 & 1023 ), ( ( nodeConst10 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		int nodeConst11 = ( ( nodeConst8 * 14 ) + 9 );
		nodeVar26 = texelFetch( nodeUniform7, ivec2( ( nodeConst11 & 1023 ), ( ( nodeConst11 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		int nodeConst12 = ( ( nodeConst8 * 14 ) + 10 );
		nodeVar27 = texelFetch( nodeUniform7, ivec2( ( nodeConst12 & 1023 ), ( ( nodeConst12 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		nodeVar28 = ( mat4( vec4( uintBitsToFloat( nodeVar24.x ), uintBitsToFloat( nodeVar24.y ), uintBitsToFloat( nodeVar24.z ), uintBitsToFloat( nodeVar24.w ) ), vec4( uintBitsToFloat( nodeVar25.x ), uintBitsToFloat( nodeVar25.y ), uintBitsToFloat( nodeVar25.z ), uintBitsToFloat( nodeVar25.w ) ), vec4( uintBitsToFloat( nodeVar26.x ), uintBitsToFloat( nodeVar26.y ), uintBitsToFloat( nodeVar26.z ), uintBitsToFloat( nodeVar26.w ) ), vec4( uintBitsToFloat( nodeVar27.x ), uintBitsToFloat( nodeVar27.y ), uintBitsToFloat( nodeVar27.z ), uintBitsToFloat( nodeVar27.w ) ) ) * nodeVar23 );
		int nodeConst13 = ( ( int( p0 ) * 14 ) + 11 );
		nodeVar29 = texelFetch( nodeUniform7, ivec2( ( nodeConst13 & 1023 ), ( ( nodeConst13 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		nodeVar28.z = ( nodeVar28.z + uintBitsToFloat( nodeVar29.x ) );
		nodeVar28 = ( nodeVar28 / vec4( nodeVar28.w ) );
		int nodeConst14 = ( ( int( p0 ) * 14 ) + 6 );
		nodeVar30 = texelFetch( nodeUniform7, ivec2( ( nodeConst14 & 1023 ), ( ( nodeConst14 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		int nodeConst15 = ( ( int( p0 ) * 14 ) + 6 );
		nodeVar31 = texelFetch( nodeUniform7, ivec2( ( nodeConst15 & 1023 ), ( ( nodeConst15 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		nodeVar32 = vec3( ( ( nodeVar28.xy * vec4( uintBitsToFloat( nodeVar30.x ), uintBitsToFloat( nodeVar30.y ), uintBitsToFloat( nodeVar30.z ), uintBitsToFloat( nodeVar30.w ) ).zw ) + vec4( uintBitsToFloat( nodeVar31.x ), uintBitsToFloat( nodeVar31.y ), uintBitsToFloat( nodeVar31.z ), uintBitsToFloat( nodeVar31.w ) ).xy ), nodeVar28.z );
		int nodeConst16 = ( ( int( p0 ) * 14 ) + 12 );
		nodeVar33 = texelFetch( nodeUniform7, ivec2( ( nodeConst16 & 1023 ), ( ( nodeConst16 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		uvec4 nodeConst17 = nodeUniform3[ 167 ];
		int nodeConst18 = ( ( int( p0 ) * 14 ) + 5 );
		nodeVar34 = texelFetch( nodeUniform7, ivec2( ( nodeConst18 & 1023 ), ( ( nodeConst18 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
		nodeVar18 = mix( 1.0, sl27_sample_pcf_shadow( ( vec2( uintBitsToFloat( nodeVar33.x ) ) * vec2( uintBitsToFloat( nodeConst17.x ), uintBitsToFloat( nodeConst17.y ) ) ), nodeVar32, p9 ), uintBitsToFloat( nodeVar34.y ) );
		

	}

	int nodeConst19 = ( ( int( p0 ) * 14 ) + 2 );
	nodeVar35 = texelFetch( nodeUniform7, ivec2( ( nodeConst19 & 1023 ), ( ( nodeConst19 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
	nodeVar36 = vec3( uintBitsToFloat( nodeVar35.x ), uintBitsToFloat( nodeVar35.y ), uintBitsToFloat( nodeVar35.z ) );
	int nodeConst20 = ( ( int( p0 ) * 14 ) + 5 );
	nodeVar37 = texelFetch( nodeUniform7, ivec2( ( nodeConst20 & 1023 ), ( ( nodeConst20 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
	nodeVar38 = sl19_light_compute( p3, nodeVar6, p2, nodeVar17, nodeVar36, false, ( nodeVar9 * nodeVar18 ), p6, p7, p8, uintBitsToFloat( nodeVar37.x ), p10, nodeVar0, p12, p13, nodeVar1, nodeVar2 );
	nodeVar0 = nodeVar38.m0;
	nodeVar1 = nodeVar38.m1;
	nodeVar2 = nodeVar38.m2;
	nodeVar39 = sl26_light_process_spot_results( nodeVar0, nodeVar1, nodeVar2 );

	return nodeVar39;

}

vec4 sl4_fragment_shader ( vec4 p0 ) {

	vec4 nodeVar0;
	uint nodeVar1;
	vec3 nodeVar2;
	vec3 nodeVar3;
	vec3 nodeVar4;
	float nodeVar5;
	float nodeVar6;
	vec3 nodeVar7;
	float nodeVar8;
	vec3 nodeVar9;
	vec4 nodeVar10;
	float nodeVar11;
	float nodeVar12;
	uvec4 nodeVar13;
	float nodeVar14;
	vec3 nodeVar15;
	vec2 nodeVar16;
	uvec4 nodeVar17;
	uvec4 nodeVar18;
	uvec4 nodeVar19;
	uvec4 nodeVar20;
	uvec4 nodeVar21;
	uvec4 nodeVar22;
	uvec4 nodeVar23;
	uvec4 nodeVar24;
	uvec4 nodeVar25;
	mat4 nodeVar26;
	uvec4 nodeVar27;
	mat3 nodeVar28;
	vec2 nodeVar29;
	vec2 nodeVar30;
	vec2 nodeVar31;
	bool nodeVar32;
	vec2 nodeVar33;
	vec4 nodeVar34;
	vec4 nodeVar35;
	vec2 nodeVar36;
	vec2 nodeVar37;
	bool nodeVar38;
	vec2 nodeVar39;
	vec4 nodeVar40;
	float nodeVar41;
	vec4 nodeVar42;
	vec2 nodeVar43;
	vec2 nodeVar44;
	bool nodeVar45;
	vec2 nodeVar46;
	vec4 nodeVar47;
	float nodeVar48;
	float nodeVar49;
	float nodeVar50;
	vec3 nodeVar51;
	float nodeVar52;
	vec3 nodeVar53;
	vec3 nodeVar54;
	vec3 nodeVar55;
	uint nodeVar56;
	uint nodeVar57;
	uvec2 nodeVar58;
	uint nodeVar59;
	uint nodeVar60;
	vec3 nodeVar61;
	vec3 nodeVar62;
	uint nodeVar63;
	sl5_cluster_get_item_range_results nodeVar64;
	uint nodeVar65;
	uint nodeVar66;
	uint nodeVar67;
	uint nodeVar68;
	uint nodeVar69;
	bool nodeVar70;
	uint nodeVar71;
	uvec4 nodeVar72;
	uint nodeVar73;
	uint nodeVar74;
	uint nodeVar75;
	uint nodeVar76;
	uvec4 nodeVar77;
	uvec4 nodeVar78;
	uvec4 nodeVar79;
	uvec4 nodeVar80;
	uvec4 nodeVar81;
	uvec4 nodeVar82;
	vec3 nodeVar83;
	bool nodeVar84;
	float nodeVar85;
	float nodeVar86;
	uvec4 nodeVar87;
	uvec4 nodeVar88;
	float nodeVar89;
	uvec4 nodeVar90;
	float nodeVar91;
	uvec4 nodeVar92;
	uvec4 nodeVar93;
	float nodeVar94;
	uvec4 nodeVar95;
	uvec4 nodeVar96;
	uvec4 nodeVar97;
	uvec4 nodeVar98;
	vec2 nodeVar99;
	uvec4 nodeVar100;
	uvec4 nodeVar101;
	uvec4 nodeVar102;
	uvec4 nodeVar103;
	vec2 nodeVar104;
	uvec4 nodeVar105;
	vec4 nodeVar106;
	uvec4 nodeVar107;
	uvec4 nodeVar108;
	vec2 nodeVar109;
	vec2 nodeVar110;
	bool nodeVar111;
	vec2 nodeVar112;
	uvec4 nodeVar113;
	uvec4 nodeVar114;
	vec4 nodeVar115;
	uvec4 nodeVar116;
	uvec4 nodeVar117;
	uvec4 nodeVar118;
	vec3 nodeVar119;
	uvec4 nodeVar120;
	uvec4 nodeVar121;
	vec2 nodeVar122;
	vec2 nodeVar123;
	bool nodeVar124;
	vec2 nodeVar125;
	uvec4 nodeVar126;
	uvec4 nodeVar127;
	vec4 nodeVar128;
	uvec4 nodeVar129;
	uvec4 nodeVar130;
	uvec4 nodeVar131;
	uvec4 nodeVar132;
	vec3 nodeVar133;
	uvec4 nodeVar134;
	uvec4 nodeVar135;
	vec2 nodeVar136;
	vec2 nodeVar137;
	vec2 nodeVar138;
	uvec4 nodeVar139;
	uvec4 nodeVar140;
	vec4 nodeVar141;
	uvec4 nodeVar142;
	uvec4 nodeVar143;
	uvec4 nodeVar144;
	vec2 nodeVar145;
	vec2 nodeVar146;
	vec2 nodeVar147;
	uvec4 nodeVar148;
	uvec4 nodeVar149;
	vec4 nodeVar150;
	uvec4 nodeVar151;
	uvec4 nodeVar152;
	float nodeVar153;
	vec3 nodeVar154;
	vec3 nodeVar155;
	float nodeVar156;
	float nodeVar157;
	float nodeVar158;
	vec3 nodeVar159;
	vec3 nodeVar160;
	vec3 nodeVar161;
	vec3 nodeVar162;
	vec3 nodeVar163;
	vec3 nodeVar164;
	float nodeVar165;
	float nodeVar166;
	float nodeVar167;
	float nodeVar168;
	float nodeVar169;
	float nodeVar170;
	vec2 nodeVar171;
	float nodeVar172;
	vec4 nodeVar173;
	float nodeVar174;
	vec3 nodeVar175;
	float nodeVar176;
	vec4 nodeVar177;
	float nodeVar178;
	vec3 nodeVar179;
	vec3 nodeVar180;
	float nodeVar181;
	vec2 nodeVar182;
	float nodeVar183;
	vec4 nodeVar184;
	float nodeVar185;
	vec3 nodeVar186;
	bool nodeVar187;
	uvec4 nodeVar188;
	vec2 nodeVar189;
	vec2 nodeVar190;
	vec2 nodeVar191;
	vec2 nodeVar192;
	bool nodeVar193;
	vec2 nodeVar194;
	vec4 nodeVar195;
	float nodeVar196;
	int nodeVar197;
	bool nodeVar198;
	int nodeVar199;
	vec2[ 4 ] nodeVar200;
	vec2 nodeVar201;
	vec2 nodeVar202;
	vec2 nodeVar203;
	vec2 nodeVar204;
	vec4 nodeVar205;
	float nodeVar206;
	vec2 nodeVar207;
	vec2 nodeVar208;
	vec2 nodeVar209;
	bool nodeVar210;
	vec2 nodeVar211;
	vec4 nodeVar212;
	vec4 nodeVar213;
	vec2 nodeVar214;
	vec2 nodeVar215;
	bool nodeVar216;
	vec2 nodeVar217;
	vec4 nodeVar218;
	vec4 nodeVar219;
	vec4 nodeVar220;
	vec4 nodeVar221;
	uint nodeVar222;
	sl5_cluster_get_item_range_results nodeVar223;
	uint nodeVar224;
	uint nodeVar225;
	uint nodeVar226;
	uint nodeVar227;
	vec3 nodeVar228;
	vec3 nodeVar229;
	uint nodeVar230;
	bool nodeVar231;
	uint nodeVar232;
	uvec4 nodeVar233;
	uint nodeVar234;
	uint nodeVar235;
	uint nodeVar236;
	uint nodeVar237;
	uvec4 nodeVar238;
	uvec4 nodeVar239;
	bool nodeVar240;
	sl15_reflection_process_results nodeVar241;
	float nodeVar242;
	float nodeVar243;
	vec3 nodeVar244;
	float nodeVar245;
	vec2 nodeVar246;
	float nodeVar247;
	uint nodeVar248;
	uint nodeVar249;
	uint nodeVar250;
	bool nodeVar251;
	uint nodeVar252;
	uvec4 nodeVar253;
	bool nodeVar254;
	uvec4 nodeVar255;
	float nodeVar256;
	float nodeVar257;
	vec3 nodeVar258;
	vec3 nodeVar259;
	vec4 nodeVar260;
	vec3 nodeVar261;
	vec4 nodeVar262;
	float nodeVar263;
	vec4 nodeVar264;
	vec3 nodeVar265;
	vec4 nodeVar266;
	vec3 nodeVar267;
	vec4 nodeVar268;
	vec3 nodeVar269;
	vec4 nodeVar270;
	vec3 nodeVar271;
	float nodeVar272;
	float nodeVar273;
	float nodeVar274;
	float nodeVar275;
	vec4 nodeVar276;
	vec3 nodeVar277;
	float nodeVar278;
	float nodeVar279;
	vec4 nodeVar280;
	vec3 nodeVar281;
	float nodeVar282;
	float nodeVar283;
	float nodeVar284;
	float nodeVar285;
	float nodeVar286;
	uint nodeVar287;
	bool nodeVar288;
	uint nodeVar289;
	uvec4 nodeVar290;
	bool nodeVar291;
	uvec4 nodeVar292;
	float nodeVar293;
	float nodeVar294;
	float nodeVar295;
	sl19_light_compute_results nodeVar296;
	uint nodeVar297;
	sl5_cluster_get_item_range_results nodeVar298;
	uint nodeVar299;
	uint nodeVar300;
	uint nodeVar301;
	uint nodeVar302;
	uint nodeVar303;
	bool nodeVar304;
	uint nodeVar305;
	uvec4 nodeVar306;
	uint nodeVar307;
	uint nodeVar308;
	uint nodeVar309;
	uint nodeVar310;
	uvec4 nodeVar311;
	uvec4 nodeVar312;
	bool nodeVar313;
	uvec4 nodeVar314;
	uvec4 nodeVar315;
	sl23_light_process_omni_results nodeVar316;
	uint nodeVar317;
	sl5_cluster_get_item_range_results nodeVar318;
	uint nodeVar319;
	uint nodeVar320;
	uint nodeVar321;
	uint nodeVar322;
	uint nodeVar323;
	bool nodeVar324;
	uint nodeVar325;
	uvec4 nodeVar326;
	uint nodeVar327;
	uint nodeVar328;
	uint nodeVar329;
	uint nodeVar330;
	uvec4 nodeVar331;
	uvec4 nodeVar332;
	bool nodeVar333;
	uvec4 nodeVar334;
	uvec4 nodeVar335;
	sl26_light_process_spot_results nodeVar336;

	nodeVar0 = p0;
	nodeVar1 = instance_index_interp;
	nodeVar2 = vertex_interp;
	nodeVar3 = ( - normalize( vertex_interp ) );
	nodeVar4 = vec3( 1.0, 1.0, 1.0 );
	nodeVar5 = 0.0;
	nodeVar6 = 0.5;
	nodeVar7 = vec3( 0.0, 0.0, 0.0 );
	nodeVar8 = 1.0;
	nodeVar9 = vec3( 1.0, 1.0, 1.0 );
	nodeVar10 = vec4( 0.0, 0.0, 0.0, 1.0 );
	nodeVar11 = 1.0;
	nodeVar12 = 0.0;
	int nodeConst0 = ( ( int( nodeVar1 ) * 11 ) + 6 );
	nodeVar13 = texelFetch( nodeUniform20, ivec2( ( nodeConst0 & 1023 ), ( ( nodeConst0 >> 10u ) + 0 ) ), int( 0.0 ) );
	nodeVar14 = ( float( ( nodeVar13.x >> 24u ) ) / 255.0 );
	nodeVar15 = normal_interp;
	uvec4 nodeConst1 = nodeUniform3[ 38 ];
	vec2 nodeConst2 = vec2( uintBitsToFloat( nodeConst1.z ), uintBitsToFloat( nodeConst1.w ) );
	nodeVar16 = ( vec4( vec2( gl_FragCoord.xy.x, nodeUniform21.y - gl_FragCoord.xy.y ), ( godot_clip_position.z / godot_clip_position.w ), ( 1.0 / godot_clip_position.w ) ).xy * nodeConst2 );
	int nodeConst3 = int( nodeVar1 );
	int nodeConst4 = ( nodeConst3 * 11 );
	nodeVar17 = texelFetch( nodeUniform20, ivec2( ( nodeConst4 & 1023 ), ( ( nodeConst4 >> 10u ) + 0 ) ), int( 0.0 ) );
	int nodeConst5 = ( ( nodeConst3 * 11 ) + 1 );
	nodeVar18 = texelFetch( nodeUniform20, ivec2( ( nodeConst5 & 1023 ), ( ( nodeConst5 >> 10u ) + 0 ) ), int( 0.0 ) );
	int nodeConst6 = ( ( nodeConst3 * 11 ) + 2 );
	nodeVar19 = texelFetch( nodeUniform20, ivec2( ( nodeConst6 & 1023 ), ( ( nodeConst6 >> 10u ) + 0 ) ), int( 0.0 ) );
	int nodeConst7 = int( nodeVar1 );
	int nodeConst8 = ( nodeConst7 * 11 );
	nodeVar20 = texelFetch( nodeUniform20, ivec2( ( nodeConst8 & 1023 ), ( ( nodeConst8 >> 10u ) + 0 ) ), int( 0.0 ) );
	int nodeConst9 = ( ( nodeConst7 * 11 ) + 1 );
	nodeVar21 = texelFetch( nodeUniform20, ivec2( ( nodeConst9 & 1023 ), ( ( nodeConst9 >> 10u ) + 0 ) ), int( 0.0 ) );
	int nodeConst10 = ( ( nodeConst7 * 11 ) + 2 );
	nodeVar22 = texelFetch( nodeUniform20, ivec2( ( nodeConst10 & 1023 ), ( ( nodeConst10 >> 10u ) + 0 ) ), int( 0.0 ) );
	int nodeConst11 = int( nodeVar1 );
	int nodeConst12 = ( nodeConst11 * 11 );
	nodeVar23 = texelFetch( nodeUniform20, ivec2( ( nodeConst12 & 1023 ), ( ( nodeConst12 >> 10u ) + 0 ) ), int( 0.0 ) );
	int nodeConst13 = ( ( nodeConst11 * 11 ) + 1 );
	nodeVar24 = texelFetch( nodeUniform20, ivec2( ( nodeConst13 & 1023 ), ( ( nodeConst13 >> 10u ) + 0 ) ), int( 0.0 ) );
	int nodeConst14 = ( ( nodeConst11 * 11 ) + 2 );
	nodeVar25 = texelFetch( nodeUniform20, ivec2( ( nodeConst14 & 1023 ), ( ( nodeConst14 >> 10u ) + 0 ) ), int( 0.0 ) );
	nodeVar26 = transpose( mat4( mat4( vec4( uintBitsToFloat( nodeVar17.x ), uintBitsToFloat( nodeVar17.y ), uintBitsToFloat( nodeVar17.z ), uintBitsToFloat( nodeVar17.w ) ), vec4( uintBitsToFloat( nodeVar18.x ), uintBitsToFloat( nodeVar18.y ), uintBitsToFloat( nodeVar18.z ), uintBitsToFloat( nodeVar18.w ) ), vec4( uintBitsToFloat( nodeVar19.x ), uintBitsToFloat( nodeVar19.y ), uintBitsToFloat( nodeVar19.z ), uintBitsToFloat( nodeVar19.w ) ), vec4( 0.0 ) )[ 0 ], mat4( vec4( uintBitsToFloat( nodeVar20.x ), uintBitsToFloat( nodeVar20.y ), uintBitsToFloat( nodeVar20.z ), uintBitsToFloat( nodeVar20.w ) ), vec4( uintBitsToFloat( nodeVar21.x ), uintBitsToFloat( nodeVar21.y ), uintBitsToFloat( nodeVar21.z ), uintBitsToFloat( nodeVar21.w ) ), vec4( uintBitsToFloat( nodeVar22.x ), uintBitsToFloat( nodeVar22.y ), uintBitsToFloat( nodeVar22.z ), uintBitsToFloat( nodeVar22.w ) ), vec4( 0.0 ) )[ 1 ], mat4( vec4( uintBitsToFloat( nodeVar23.x ), uintBitsToFloat( nodeVar23.y ), uintBitsToFloat( nodeVar23.z ), uintBitsToFloat( nodeVar23.w ) ), vec4( uintBitsToFloat( nodeVar24.x ), uintBitsToFloat( nodeVar24.y ), uintBitsToFloat( nodeVar24.z ), uintBitsToFloat( nodeVar24.w ) ), vec4( uintBitsToFloat( nodeVar25.x ), uintBitsToFloat( nodeVar25.y ), uintBitsToFloat( nodeVar25.z ), uintBitsToFloat( nodeVar25.w ) ), vec4( 0.0 ) )[ 2 ], vec4( 0.0, 0.0, 0.0, 1.0 ) ) );
	int nodeConst15 = ( ( int( nodeVar1 ) * 11 ) + 6 );
	nodeVar27 = texelFetch( nodeUniform20, ivec2( ( nodeConst15 & 1023 ), ( ( nodeConst15 >> 10u ) + 0 ) ), int( 0.0 ) );

	if ( bool( ( nodeVar27.x & 16u ) ) ) {

		nodeVar28 = transpose( inverse( mat3( vec3( nodeVar26[ 0 ][ 0 ], nodeVar26[ 0 ][ 1 ], nodeVar26[ 0 ][ 2 ] ), vec3( nodeVar26[ 1 ][ 0 ], nodeVar26[ 1 ][ 1 ], nodeVar26[ 1 ][ 2 ] ), vec3( nodeVar26[ 2 ][ 0 ], nodeVar26[ 2 ][ 1 ], nodeVar26[ 2 ][ 2 ] ) ) ) );
		

	} else {

		nodeVar28 = mat3( vec3( nodeVar26[ 0 ][ 0 ], nodeVar26[ 0 ][ 1 ], nodeVar26[ 0 ][ 2 ] ), vec3( nodeVar26[ 1 ][ 0 ], nodeVar26[ 1 ][ 1 ], nodeVar26[ 1 ][ 2 ] ), vec3( nodeVar26[ 2 ][ 0 ], nodeVar26[ 2 ][ 1 ], nodeVar26[ 2 ][ 2 ] ) );
		

	}

	nodeVar29 = uv_interp;
	nodeVar30 = nodeVar29;
	nodeVar32 = bool( nodeUniform23 );

	if ( nodeVar32 ) {

		nodeVar33 = nodeVar30;
		nodeVar31 = vec2( nodeVar33.x, 1.0 - nodeVar33.y );

	} else {

		nodeVar31 = nodeVar30;

	}

	nodeVar34 = texture( nodeUniform22, nodeVar31 );
	nodeVar35 = nodeVar34;
	nodeVar4 = ( vec4( uintBitsToFloat( nodeUniform24[ 0u ].x ), uintBitsToFloat( nodeUniform24[ 0u ].y ), uintBitsToFloat( nodeUniform24[ 0u ].z ), uintBitsToFloat( nodeUniform24[ 0u ].w ) ).xyz * nodeVar35.xyz );
	nodeVar36 = nodeVar29;
	nodeVar38 = bool( nodeUniform26 );

	if ( nodeVar38 ) {

		nodeVar39 = nodeVar36;
		nodeVar37 = vec2( nodeVar39.x, 1.0 - nodeVar39.y );

	} else {

		nodeVar37 = nodeVar36;

	}

	nodeVar40 = texture( nodeUniform25, nodeVar37 );
	nodeVar41 = dot( nodeVar40, vec4( uintBitsToFloat( nodeUniform24[ 2u ].x ), uintBitsToFloat( nodeUniform24[ 2u ].y ), uintBitsToFloat( nodeUniform24[ 2u ].z ), uintBitsToFloat( nodeUniform24[ 2u ].w ) ) );
	nodeVar5 = ( nodeVar41 * uintBitsToFloat( nodeUniform24[ 3u ].y ) );
	nodeVar6 = uintBitsToFloat( nodeUniform24[ 3u ].x );
	nodeVar42 = vec4( 1.0, 0.0, 0.0, 0.0 );
	nodeVar43 = nodeVar29;
	nodeVar45 = bool( nodeUniform28 );

	if ( nodeVar45 ) {

		nodeVar46 = nodeVar43;
		nodeVar44 = vec2( nodeVar46.x, 1.0 - nodeVar46.y );

	} else {

		nodeVar44 = nodeVar43;

	}

	nodeVar47 = texture( nodeUniform27, nodeVar44 );
	nodeVar48 = dot( nodeVar47, nodeVar42 );
	nodeVar8 = ( nodeVar48 * uintBitsToFloat( nodeUniform24[ 1u ].w ) );
	nodeVar49 = nodeVar8;
	nodeVar50 = nodeVar5;
	nodeVar51 = nodeVar4;
	nodeVar52 = nodeVar14;
	nodeVar53 = nodeVar15;
	nodeVar54 = nodeVar3;
	nodeVar55 = normalize( nodeVar53 );
	nodeVar53 = nodeVar55;

	if ( bool( ( nodeUniform3[ 170 ].w & 16u ) ) ) {

		nodeVar10 = sl9_fog_process( nodeVar2 );
		nodeVar10.xyz = ( nodeVar10.xyz * vec3( nodeVar10.w ) );
		nodeVar10.w = ( 1.0 - nodeVar10.w );
		

	}

	nodeVar56 = packHalf2x16(nodeVar10.xy);
	nodeVar57 = packHalf2x16(nodeVar10.zw);
	nodeVar58 = ( uvec2( vec4( vec2( gl_FragCoord.xy.x, nodeUniform21.y - gl_FragCoord.xy.y ), ( godot_clip_position.z / godot_clip_position.w ), ( 1.0 / godot_clip_position.w ) ).xy ) >> nodeUniform29[ 0 ].x );
	nodeVar59 = ( ( ( nodeUniform29[ 0 ].y * nodeVar58.y ) + nodeVar58.x ) * ( nodeUniform29[ 0 ].w + 32u ) );
	nodeVar60 = uint( clamp( ( ( ( - nodeVar2.z ) / uintBitsToFloat( nodeUniform3[ 169 ].z ) ) * 32.0 ), 0.0, 31.0 ) );
	nodeVar61 = dFdx( nodeVar2 );
	nodeVar62 = dFdy( nodeVar2 );
	nodeVar63 = ( nodeVar59 + ( nodeUniform29[ 0 ].z * 3u ) );
	nodeVar64 = sl5_cluster_get_item_range( ( ( nodeVar63 + nodeUniform29[ 0 ].w ) + nodeVar60 ) );
	nodeVar65 = nodeVar64.m0;
	nodeVar66 = nodeVar64.m1;
	nodeVar67 = nodeVar64.m2;
	nodeVar68 = nodeVar64.m3;
	nodeVar67 = nodeVar67;
	nodeVar68 = nodeVar68;
	nodeVar69 = nodeVar67;
	nodeVar70 = true;

	while ( true ) {


		if ( ( ! nodeVar70 ) ) {

			nodeVar71 = nodeVar69;
			nodeVar69 = ( nodeVar71 + 1u );
			

		}

		nodeVar70 = false;

		if ( ( ! ( nodeVar69 < nodeVar68 ) ) ) {

			break;
			

		}

		int nodeConst16 = ( 0 + ( int( ( nodeVar63 + nodeVar69 ) ) * 1 ) );
		int nodeConst17 = ( nodeConst16 >> 2u );
		nodeVar72 = texelFetch( nodeUniform7, ivec2( ( nodeConst17 & 1023 ), ( ( nodeConst17 >> 10u ) + nodeUniform8 ) ), int( 0.0 ) );
		nodeVar73 = nodeVar72[ ( nodeConst16 & 3 ) ];
		nodeVar73 = ( nodeVar73 & sl14_cluster_get_range_clip_mask( nodeVar69, nodeVar65, nodeVar66 ) );
		nodeVar74 = nodeVar73;

		while ( true ) {


			if ( ( ! ( nodeVar74 != 0u ) ) ) {

				break;
				

			}

			uint nodeConst18 = nodeVar74;
			uint nodeConst19 = ( nodeConst18 | ( nodeConst18 >> 1u ) );
			uint nodeConst20 = ( nodeConst19 | ( nodeConst19 >> 2u ) );
			uint nodeConst21 = ( nodeConst20 | ( nodeConst20 >> 4u ) );
			uint nodeConst22 = ( nodeConst21 | ( nodeConst21 >> 8u ) );
			uint nodeConst23 = ( nodeConst22 | ( nodeConst22 >> 16u ) );
			uint nodeConst24 = ( nodeConst23 - ( ( nodeConst23 >> 1u ) & 1431655765u ) );
			uint nodeConst25 = ( ( nodeConst24 & 858993459u ) + ( ( nodeConst24 >> 2u ) & 858993459u ) );
			nodeVar75 = uint( ( int( ( ( ( ( nodeConst25 + ( nodeConst25 >> 4u ) ) & 252645135u ) * 16843009u ) >> 24u ) ) - 1 ) );
			nodeVar74 = ( nodeVar74 & ( ~ ( 1u << nodeVar75 ) ) );

			if ( ( ( ( 1u << nodeVar75 ) & nodeVar73 ) == 0u ) ) {

				continue;
				

			}

			nodeVar76 = ( ( 32u * nodeVar69 ) + nodeVar75 );
			int nodeConst26 = ( ( int( nodeVar76 ) * 15 ) + 10 );
			nodeVar77 = texelFetch( nodeUniform7, ivec2( ( nodeConst26 & 1023 ), ( ( nodeConst26 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			int nodeConst27 = ( ( int( nodeVar1 ) * 11 ) + 6 );
			nodeVar78 = texelFetch( nodeUniform20, ivec2( ( nodeConst27 & 1023 ), ( ( nodeConst27 >> 10u ) + 0 ) ), int( 0.0 ) );

			if ( ( ! bool( ( nodeVar77.y & nodeVar78.w ) ) ) ) {

				continue;
				

			}

			int nodeConst28 = int( nodeVar76 );
			int nodeConst29 = ( nodeConst28 * 15 );
			nodeVar79 = texelFetch( nodeUniform7, ivec2( ( nodeConst29 & 1023 ), ( ( nodeConst29 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			int nodeConst30 = ( ( nodeConst28 * 15 ) + 1 );
			nodeVar80 = texelFetch( nodeUniform7, ivec2( ( nodeConst30 & 1023 ), ( ( nodeConst30 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			int nodeConst31 = ( ( nodeConst28 * 15 ) + 2 );
			nodeVar81 = texelFetch( nodeUniform7, ivec2( ( nodeConst31 & 1023 ), ( ( nodeConst31 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			int nodeConst32 = ( ( nodeConst28 * 15 ) + 3 );
			nodeVar82 = texelFetch( nodeUniform7, ivec2( ( nodeConst32 & 1023 ), ( ( nodeConst32 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			nodeVar83 = ( mat4( vec4( uintBitsToFloat( nodeVar79.x ), uintBitsToFloat( nodeVar79.y ), uintBitsToFloat( nodeVar79.z ), uintBitsToFloat( nodeVar79.w ) ), vec4( uintBitsToFloat( nodeVar80.x ), uintBitsToFloat( nodeVar80.y ), uintBitsToFloat( nodeVar80.z ), uintBitsToFloat( nodeVar80.w ) ), vec4( uintBitsToFloat( nodeVar81.x ), uintBitsToFloat( nodeVar81.y ), uintBitsToFloat( nodeVar81.z ), uintBitsToFloat( nodeVar81.w ) ), vec4( uintBitsToFloat( nodeVar82.x ), uintBitsToFloat( nodeVar82.y ), uintBitsToFloat( nodeVar82.z ), uintBitsToFloat( nodeVar82.w ) ) ) * vec4( nodeVar2, 1.0 ) ).xyz;

			if ( any( lessThan( nodeVar83, vec3( 0.0, -1.0, 0.0 ) ) ) ) {

				nodeVar84 = true;

			} else {

				nodeVar84 = any( greaterThan( nodeVar83, vec3( 1.0, 1.0, 1.0 ) ) );

			}


			if ( nodeVar84 ) {

				continue;
				

			}


			if ( ( nodeVar83.y > 0.0 ) ) {

				nodeVar85 = nodeVar83.y;

			} else {

				nodeVar85 = ( - nodeVar83.y );

			}


			if ( ( nodeVar83.y > 0.0 ) ) {

				int nodeConst33 = ( ( int( nodeVar76 ) * 15 ) + 10 );
				nodeVar87 = texelFetch( nodeUniform7, ivec2( ( nodeConst33 & 1023 ), ( ( nodeConst33 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				nodeVar86 = uintBitsToFloat( nodeVar87.z );

			} else {

				int nodeConst34 = ( ( int( nodeVar76 ) * 15 ) + 10 );
				nodeVar88 = texelFetch( nodeUniform7, ivec2( ( nodeConst34 & 1023 ), ( ( nodeConst34 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				nodeVar86 = uintBitsToFloat( nodeVar88.w );

			}

			nodeVar89 = pow( ( 1.0 - nodeVar85 ), nodeVar86 );
			int nodeConst35 = ( ( int( nodeVar76 ) * 15 ) + 14 );
			nodeVar90 = texelFetch( nodeUniform7, ivec2( ( nodeConst35 & 1023 ), ( ( nodeConst35 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );

			if ( ( uintBitsToFloat( nodeVar90.w ) > 0.0 ) ) {

				int nodeConst36 = ( ( int( nodeVar76 ) * 15 ) + 14 );
				nodeVar92 = texelFetch( nodeUniform7, ivec2( ( nodeConst36 & 1023 ), ( ( nodeConst36 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				float nodeConst37 = ( ( dot( nodeVar55, vec3( uintBitsToFloat( nodeVar92.x ), uintBitsToFloat( nodeVar92.y ), uintBitsToFloat( nodeVar92.z ) ) ) * 0.5 ) + 0.5 );
				int nodeConst38 = ( ( int( nodeVar76 ) * 15 ) + 14 );
				nodeVar93 = texelFetch( nodeUniform7, ivec2( ( nodeConst38 & 1023 ), ( ( nodeConst38 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				float nodeConst39 = uintBitsToFloat( nodeVar93.w );
				float nodeConst40 = ( ( nodeConst37 - nodeConst39 ) / ( 1.0 - nodeConst39 ) );

				if ( ( nodeConst40 > 0.0 ) ) {


					if ( ( nodeConst40 < 1.0 ) ) {

						nodeVar94 = smoothstep( nodeConst39, 1.0, nodeConst37 );

					} else {

						nodeVar94 = 1.0;

					}

					nodeVar91 = nodeVar94;

				} else {

					nodeVar91 = 0.0;

				}

				nodeVar89 = ( nodeVar89 * nodeVar91 );
				

			}

			int nodeConst41 = int( nodeVar76 );
			int nodeConst42 = ( nodeConst41 * 15 );
			nodeVar95 = texelFetch( nodeUniform7, ivec2( ( nodeConst42 & 1023 ), ( ( nodeConst42 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			int nodeConst43 = ( ( nodeConst41 * 15 ) + 1 );
			nodeVar96 = texelFetch( nodeUniform7, ivec2( ( nodeConst43 & 1023 ), ( ( nodeConst43 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			int nodeConst44 = ( ( nodeConst41 * 15 ) + 2 );
			nodeVar97 = texelFetch( nodeUniform7, ivec2( ( nodeConst44 & 1023 ), ( ( nodeConst44 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			int nodeConst45 = ( ( nodeConst41 * 15 ) + 3 );
			nodeVar98 = texelFetch( nodeUniform7, ivec2( ( nodeConst45 & 1023 ), ( ( nodeConst45 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			nodeVar99 = ( mat4( vec4( uintBitsToFloat( nodeVar95.x ), uintBitsToFloat( nodeVar95.y ), uintBitsToFloat( nodeVar95.z ), uintBitsToFloat( nodeVar95.w ) ), vec4( uintBitsToFloat( nodeVar96.x ), uintBitsToFloat( nodeVar96.y ), uintBitsToFloat( nodeVar96.z ), uintBitsToFloat( nodeVar96.w ) ), vec4( uintBitsToFloat( nodeVar97.x ), uintBitsToFloat( nodeVar97.y ), uintBitsToFloat( nodeVar97.z ), uintBitsToFloat( nodeVar97.w ) ), vec4( uintBitsToFloat( nodeVar98.x ), uintBitsToFloat( nodeVar98.y ), uintBitsToFloat( nodeVar98.z ), uintBitsToFloat( nodeVar98.w ) ) ) * vec4( nodeVar61, 0.0 ) ).xz;
			int nodeConst46 = int( nodeVar76 );
			int nodeConst47 = ( nodeConst46 * 15 );
			nodeVar100 = texelFetch( nodeUniform7, ivec2( ( nodeConst47 & 1023 ), ( ( nodeConst47 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			int nodeConst48 = ( ( nodeConst46 * 15 ) + 1 );
			nodeVar101 = texelFetch( nodeUniform7, ivec2( ( nodeConst48 & 1023 ), ( ( nodeConst48 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			int nodeConst49 = ( ( nodeConst46 * 15 ) + 2 );
			nodeVar102 = texelFetch( nodeUniform7, ivec2( ( nodeConst49 & 1023 ), ( ( nodeConst49 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			int nodeConst50 = ( ( nodeConst46 * 15 ) + 3 );
			nodeVar103 = texelFetch( nodeUniform7, ivec2( ( nodeConst50 & 1023 ), ( ( nodeConst50 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
			nodeVar104 = ( mat4( vec4( uintBitsToFloat( nodeVar100.x ), uintBitsToFloat( nodeVar100.y ), uintBitsToFloat( nodeVar100.z ), uintBitsToFloat( nodeVar100.w ) ), vec4( uintBitsToFloat( nodeVar101.x ), uintBitsToFloat( nodeVar101.y ), uintBitsToFloat( nodeVar101.z ), uintBitsToFloat( nodeVar101.w ) ), vec4( uintBitsToFloat( nodeVar102.x ), uintBitsToFloat( nodeVar102.y ), uintBitsToFloat( nodeVar102.z ), uintBitsToFloat( nodeVar102.w ) ), vec4( uintBitsToFloat( nodeVar103.x ), uintBitsToFloat( nodeVar103.y ), uintBitsToFloat( nodeVar103.z ), uintBitsToFloat( nodeVar103.w ) ) ) * vec4( nodeVar62, 0.0 ) ).xz;
			int nodeConst51 = ( ( int( nodeVar76 ) * 15 ) + 5 );
			nodeVar105 = texelFetch( nodeUniform7, ivec2( ( nodeConst51 & 1023 ), ( ( nodeConst51 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );

			if ( any( notEqual( vec4( uintBitsToFloat( nodeVar105.x ), uintBitsToFloat( nodeVar105.y ), uintBitsToFloat( nodeVar105.z ), uintBitsToFloat( nodeVar105.w ) ), vec4( 0.0, 0.0, 0.0, 0.0 ) ) ) ) {

				int nodeConst52 = ( ( int( nodeVar76 ) * 15 ) + 5 );
				nodeVar107 = texelFetch( nodeUniform7, ivec2( ( nodeConst52 & 1023 ), ( ( nodeConst52 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				int nodeConst53 = ( ( int( nodeVar76 ) * 15 ) + 5 );
				nodeVar108 = texelFetch( nodeUniform7, ivec2( ( nodeConst53 & 1023 ), ( ( nodeConst53 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				nodeVar109 = ( ( nodeVar83.xz * vec4( uintBitsToFloat( nodeVar107.x ), uintBitsToFloat( nodeVar107.y ), uintBitsToFloat( nodeVar107.z ), uintBitsToFloat( nodeVar107.w ) ).zw ) + vec4( uintBitsToFloat( nodeVar108.x ), uintBitsToFloat( nodeVar108.y ), uintBitsToFloat( nodeVar108.z ), uintBitsToFloat( nodeVar108.w ) ).xy );
				nodeVar111 = bool( nodeUniform32 );

				if ( nodeVar111 ) {

					nodeVar112 = nodeVar109;
					nodeVar110 = vec2( nodeVar112.x, 1.0 - nodeVar112.y );

				} else {

					nodeVar110 = nodeVar109;

				}

				int nodeConst54 = ( ( int( nodeVar76 ) * 15 ) + 5 );
				nodeVar113 = texelFetch( nodeUniform7, ivec2( ( nodeConst54 & 1023 ), ( ( nodeConst54 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				int nodeConst55 = ( ( int( nodeVar76 ) * 15 ) + 5 );
				nodeVar114 = texelFetch( nodeUniform7, ivec2( ( nodeConst55 & 1023 ), ( ( nodeConst55 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				nodeVar115 = textureGrad( nodeUniform31, nodeVar110, ( nodeVar99 * vec4( uintBitsToFloat( nodeVar113.x ), uintBitsToFloat( nodeVar113.y ), uintBitsToFloat( nodeVar113.z ), uintBitsToFloat( nodeVar113.w ) ).zw ), ( nodeVar104 * vec4( uintBitsToFloat( nodeVar114.x ), uintBitsToFloat( nodeVar114.y ), uintBitsToFloat( nodeVar114.z ), uintBitsToFloat( nodeVar114.w ) ).zw ) );
				nodeVar106 = nodeVar115;
				int nodeConst56 = ( ( int( nodeVar76 ) * 15 ) + 9 );
				nodeVar116 = texelFetch( nodeUniform7, ivec2( ( nodeConst56 & 1023 ), ( ( nodeConst56 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				nodeVar106 = ( nodeVar106 * vec4( uintBitsToFloat( nodeVar116.x ), uintBitsToFloat( nodeVar116.y ), uintBitsToFloat( nodeVar116.z ), uintBitsToFloat( nodeVar116.w ) ) );
				nodeVar106.w = ( nodeVar106.w * nodeVar89 );
				int nodeConst57 = ( ( int( nodeVar76 ) * 15 ) + 4 );
				nodeVar117 = texelFetch( nodeUniform7, ivec2( ( nodeConst57 & 1023 ), ( ( nodeConst57 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				nodeVar51 = mix( nodeVar51, nodeVar106.xyz, ( nodeVar106.w * uintBitsToFloat( nodeVar117.w ) ) );
				int nodeConst58 = ( ( int( nodeVar76 ) * 15 ) + 6 );
				nodeVar118 = texelFetch( nodeUniform7, ivec2( ( nodeConst58 & 1023 ), ( ( nodeConst58 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );

				if ( any( notEqual( vec4( uintBitsToFloat( nodeVar118.x ), uintBitsToFloat( nodeVar118.y ), uintBitsToFloat( nodeVar118.z ), uintBitsToFloat( nodeVar118.w ) ), vec4( 0.0, 0.0, 0.0, 0.0 ) ) ) ) {

					int nodeConst59 = ( ( int( nodeVar76 ) * 15 ) + 6 );
					nodeVar120 = texelFetch( nodeUniform7, ivec2( ( nodeConst59 & 1023 ), ( ( nodeConst59 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					int nodeConst60 = ( ( int( nodeVar76 ) * 15 ) + 6 );
					nodeVar121 = texelFetch( nodeUniform7, ivec2( ( nodeConst60 & 1023 ), ( ( nodeConst60 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					nodeVar122 = ( ( nodeVar83.xz * vec4( uintBitsToFloat( nodeVar120.x ), uintBitsToFloat( nodeVar120.y ), uintBitsToFloat( nodeVar120.z ), uintBitsToFloat( nodeVar120.w ) ).zw ) + vec4( uintBitsToFloat( nodeVar121.x ), uintBitsToFloat( nodeVar121.y ), uintBitsToFloat( nodeVar121.z ), uintBitsToFloat( nodeVar121.w ) ).xy );
					nodeVar124 = bool( nodeUniform34 );

					if ( nodeVar124 ) {

						nodeVar125 = nodeVar122;
						nodeVar123 = vec2( nodeVar125.x, 1.0 - nodeVar125.y );

					} else {

						nodeVar123 = nodeVar122;

					}

					int nodeConst61 = ( ( int( nodeVar76 ) * 15 ) + 6 );
					nodeVar126 = texelFetch( nodeUniform7, ivec2( ( nodeConst61 & 1023 ), ( ( nodeConst61 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					int nodeConst62 = ( ( int( nodeVar76 ) * 15 ) + 6 );
					nodeVar127 = texelFetch( nodeUniform7, ivec2( ( nodeConst62 & 1023 ), ( ( nodeConst62 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					nodeVar128 = textureGrad( nodeUniform33, nodeVar123, ( nodeVar99 * vec4( uintBitsToFloat( nodeVar126.x ), uintBitsToFloat( nodeVar126.y ), uintBitsToFloat( nodeVar126.z ), uintBitsToFloat( nodeVar126.w ) ).zw ), ( nodeVar104 * vec4( uintBitsToFloat( nodeVar127.x ), uintBitsToFloat( nodeVar127.y ), uintBitsToFloat( nodeVar127.z ), uintBitsToFloat( nodeVar127.w ) ).zw ) );
					nodeVar119 = nodeVar128.xyz;
					nodeVar119.xy = ( ( nodeVar119.xy * vec2( 2.0, -2.0 ) ) - vec2( 1.0, -1.0 ) );
					nodeVar119.z = sqrt( max( 0.0, ( 1.0 - dot( nodeVar119.xy, nodeVar119.xy ) ) ) );
					int nodeConst63 = int( nodeVar76 );
					int nodeConst64 = ( ( nodeConst63 * 15 ) + 11 );
					nodeVar129 = texelFetch( nodeUniform7, ivec2( ( nodeConst64 & 1023 ), ( ( nodeConst64 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					int nodeConst65 = ( ( nodeConst63 * 15 ) + 12 );
					nodeVar130 = texelFetch( nodeUniform7, ivec2( ( nodeConst65 & 1023 ), ( ( nodeConst65 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					int nodeConst66 = ( ( nodeConst63 * 15 ) + 13 );
					nodeVar131 = texelFetch( nodeUniform7, ivec2( ( nodeConst66 & 1023 ), ( ( nodeConst66 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					nodeVar119 = ( mat4( vec4( uintBitsToFloat( nodeVar129.x ), uintBitsToFloat( nodeVar129.y ), uintBitsToFloat( nodeVar129.z ), uintBitsToFloat( nodeVar129.w ) ), vec4( uintBitsToFloat( nodeVar130.x ), uintBitsToFloat( nodeVar130.y ), uintBitsToFloat( nodeVar130.z ), uintBitsToFloat( nodeVar130.w ) ), vec4( uintBitsToFloat( nodeVar131.x ), uintBitsToFloat( nodeVar131.y ), uintBitsToFloat( nodeVar131.z ), uintBitsToFloat( nodeVar131.w ) ), vec4( 0.0 ) ) * vec4( nodeVar119.xzy, 0.0 ) ).xyz;
					nodeVar53 = normalize( mix( nodeVar53, nodeVar119, nodeVar106.w ) );
					

				}

				int nodeConst67 = ( ( int( nodeVar76 ) * 15 ) + 7 );
				nodeVar132 = texelFetch( nodeUniform7, ivec2( ( nodeConst67 & 1023 ), ( ( nodeConst67 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );

				if ( any( notEqual( vec4( uintBitsToFloat( nodeVar132.x ), uintBitsToFloat( nodeVar132.y ), uintBitsToFloat( nodeVar132.z ), uintBitsToFloat( nodeVar132.w ) ), vec4( 0.0, 0.0, 0.0, 0.0 ) ) ) ) {

					int nodeConst68 = ( ( int( nodeVar76 ) * 15 ) + 7 );
					nodeVar134 = texelFetch( nodeUniform7, ivec2( ( nodeConst68 & 1023 ), ( ( nodeConst68 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					int nodeConst69 = ( ( int( nodeVar76 ) * 15 ) + 7 );
					nodeVar135 = texelFetch( nodeUniform7, ivec2( ( nodeConst69 & 1023 ), ( ( nodeConst69 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					nodeVar136 = ( ( nodeVar83.xz * vec4( uintBitsToFloat( nodeVar134.x ), uintBitsToFloat( nodeVar134.y ), uintBitsToFloat( nodeVar134.z ), uintBitsToFloat( nodeVar134.w ) ).zw ) + vec4( uintBitsToFloat( nodeVar135.x ), uintBitsToFloat( nodeVar135.y ), uintBitsToFloat( nodeVar135.z ), uintBitsToFloat( nodeVar135.w ) ).xy );
					nodeVar124 = bool( nodeUniform34 );

					if ( nodeVar124 ) {

						nodeVar138 = nodeVar136;
						nodeVar137 = vec2( nodeVar138.x, 1.0 - nodeVar138.y );

					} else {

						nodeVar137 = nodeVar136;

					}

					int nodeConst70 = ( ( int( nodeVar76 ) * 15 ) + 7 );
					nodeVar139 = texelFetch( nodeUniform7, ivec2( ( nodeConst70 & 1023 ), ( ( nodeConst70 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					int nodeConst71 = ( ( int( nodeVar76 ) * 15 ) + 7 );
					nodeVar140 = texelFetch( nodeUniform7, ivec2( ( nodeConst71 & 1023 ), ( ( nodeConst71 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
					nodeVar141 = textureGrad( nodeUniform33, nodeVar137, ( nodeVar99 * vec4( uintBitsToFloat( nodeVar139.x ), uintBitsToFloat( nodeVar139.y ), uintBitsToFloat( nodeVar139.z ), uintBitsToFloat( nodeVar139.w ) ).zw ), ( nodeVar104 * vec4( uintBitsToFloat( nodeVar140.x ), uintBitsToFloat( nodeVar140.y ), uintBitsToFloat( nodeVar140.z ), uintBitsToFloat( nodeVar140.w ) ).zw ) );
					nodeVar133 = nodeVar141.xyz;
					nodeVar11 = mix( nodeVar11, nodeVar133.x, nodeVar106.w );
					nodeVar49 = mix( nodeVar49, nodeVar133.y, nodeVar106.w );
					nodeVar50 = mix( nodeVar50, nodeVar133.z, nodeVar106.w );
					

				}

				

			}

			int nodeConst72 = ( ( int( nodeVar76 ) * 15 ) + 8 );
			nodeVar142 = texelFetch( nodeUniform7, ivec2( ( nodeConst72 & 1023 ), ( ( nodeConst72 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );

			if ( any( notEqual( vec4( uintBitsToFloat( nodeVar142.x ), uintBitsToFloat( nodeVar142.y ), uintBitsToFloat( nodeVar142.z ), uintBitsToFloat( nodeVar142.w ) ), vec4( 0.0, 0.0, 0.0, 0.0 ) ) ) ) {

				int nodeConst73 = ( ( int( nodeVar76 ) * 15 ) + 8 );
				nodeVar143 = texelFetch( nodeUniform7, ivec2( ( nodeConst73 & 1023 ), ( ( nodeConst73 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				int nodeConst74 = ( ( int( nodeVar76 ) * 15 ) + 8 );
				nodeVar144 = texelFetch( nodeUniform7, ivec2( ( nodeConst74 & 1023 ), ( ( nodeConst74 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				nodeVar145 = ( ( nodeVar83.xz * vec4( uintBitsToFloat( nodeVar143.x ), uintBitsToFloat( nodeVar143.y ), uintBitsToFloat( nodeVar143.z ), uintBitsToFloat( nodeVar143.w ) ).zw ) + vec4( uintBitsToFloat( nodeVar144.x ), uintBitsToFloat( nodeVar144.y ), uintBitsToFloat( nodeVar144.z ), uintBitsToFloat( nodeVar144.w ) ).xy );
				nodeVar111 = bool( nodeUniform32 );

				if ( nodeVar111 ) {

					nodeVar147 = nodeVar145;
					nodeVar146 = vec2( nodeVar147.x, 1.0 - nodeVar147.y );

				} else {

					nodeVar146 = nodeVar145;

				}

				int nodeConst75 = ( ( int( nodeVar76 ) * 15 ) + 8 );
				nodeVar148 = texelFetch( nodeUniform7, ivec2( ( nodeConst75 & 1023 ), ( ( nodeConst75 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				int nodeConst76 = ( ( int( nodeVar76 ) * 15 ) + 8 );
				nodeVar149 = texelFetch( nodeUniform7, ivec2( ( nodeConst76 & 1023 ), ( ( nodeConst76 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				nodeVar150 = textureGrad( nodeUniform31, nodeVar146, ( nodeVar99 * vec4( uintBitsToFloat( nodeVar148.x ), uintBitsToFloat( nodeVar148.y ), uintBitsToFloat( nodeVar148.z ), uintBitsToFloat( nodeVar148.w ) ).zw ), ( nodeVar104 * vec4( uintBitsToFloat( nodeVar149.x ), uintBitsToFloat( nodeVar149.y ), uintBitsToFloat( nodeVar149.z ), uintBitsToFloat( nodeVar149.w ) ).zw ) );
				int nodeConst77 = ( ( int( nodeVar76 ) * 15 ) + 9 );
				nodeVar151 = texelFetch( nodeUniform7, ivec2( ( nodeConst77 & 1023 ), ( ( nodeConst77 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				int nodeConst78 = ( ( int( nodeVar76 ) * 15 ) + 10 );
				nodeVar152 = texelFetch( nodeUniform7, ivec2( ( nodeConst78 & 1023 ), ( ( nodeConst78 >> 10u ) + nodeUniform30 ) ), int( 0.0 ) );
				nodeVar7 = ( nodeVar7 + ( ( ( nodeVar150.xyz * vec4( uintBitsToFloat( nodeVar151.x ), uintBitsToFloat( nodeVar151.y ), uintBitsToFloat( nodeVar151.z ), uintBitsToFloat( nodeVar151.w ) ).xyz ) * vec3( uintBitsToFloat( nodeVar152.x ) ) ) * vec3( nodeVar89 ) ) );
				

			}


		}


	}


	if ( bool( ( nodeUniform3[ 170 ].w & 8u ) ) ) {

		nodeVar153 = ( nodeVar49 * nodeVar49 );
		nodeVar154 = dFdx( nodeVar53 );
		nodeVar155 = dFdy( nodeVar53 );
		nodeVar156 = ( uintBitsToFloat( nodeUniform3[ 170 ].x ) * ( dot( nodeVar154, nodeVar154 ) + dot( nodeVar155, nodeVar155 ) ) );
		nodeVar157 = min( ( 2.0 * nodeVar156 ), uintBitsToFloat( nodeUniform3[ 170 ].y ) );
		nodeVar158 = min( 1.0, ( nodeVar153 + nodeVar157 ) );
		nodeVar49 = sqrt( nodeVar158 );

		if ( ( nodeVar49 < 9.99999993922529e-9 ) ) {

			nodeVar49 = 0.0;
			

		}

		

	}

	nodeVar159 = vec3( 0.0, 0.0, 0.0 );
	nodeVar160 = vec3( 0.0, 0.0, 0.0 );
	nodeVar161 = vec3( 0.0, 0.0, 0.0 );
	nodeVar162 = vec3( 0.0, 0.0, 0.0 );
	nodeVar7 = ( nodeVar7 * vec3( uintBitsToFloat( nodeUniform3[ 179 ].x ) ) );
	nodeVar163 = nodeVar53;

	if ( bool( ( nodeUniform3[ 170 ].w & 4u ) ) ) {

		nodeVar164 = reflect( ( - nodeVar54 ), nodeVar53 );
		nodeVar164 = mix( nodeVar164, nodeVar53, ( nodeVar49 * nodeVar49 ) );
		nodeVar165 = min( ( 1.0 + dot( nodeVar164, nodeVar53 ) ), 1.0 );
		uvec4 nodeConst79 = nodeUniform3[ 171 ];
		uvec4 nodeConst80 = nodeUniform3[ 172 ];
		uvec4 nodeConst81 = nodeUniform3[ 173 ];
		mat3 nodeConst82 = mat3( vec3( uintBitsToFloat( nodeConst79.x ), uintBitsToFloat( nodeConst79.y ), uintBitsToFloat( nodeConst79.z ) ), vec3( uintBitsToFloat( nodeConst80.x ), uintBitsToFloat( nodeConst80.y ), uintBitsToFloat( nodeConst80.z ) ), vec3( uintBitsToFloat( nodeConst81.x ), uintBitsToFloat( nodeConst81.y ), uintBitsToFloat( nodeConst81.z ) ) );
		nodeVar164 = ( nodeConst82 * nodeVar164 );
		float nodeConst83 = ( sqrt( nodeVar49 ) * 7.0 );
		nodeVar166 = trunc( nodeConst83 );
		float nodeConst84 = ( nodeConst83 - trunc( nodeConst83 ) );

		if ( ( ( nodeConst84 == 0.0 ) || ( abs( nodeConst83 ) == uintBitsToFloat( 2139095040u ) ) ) ) {


			if ( ( ( nodeConst83 < 0.0 ) || ( ( 1.0 / nodeConst83 ) < 0.0 ) ) ) {

				nodeVar169 = uintBitsToFloat( 2147483648u );

			} else {

				nodeVar169 = 0.0;

			}

			nodeVar168 = nodeVar169;

		} else {

			nodeVar168 = nodeConst84;

		}

		nodeVar167 = nodeVar168;
		float nodeConst85 = uintBitsToFloat( nodeUniform3[ 168 ].x );
		nodeVar170 = sl10_vec3_to_oct_lod( dFdx( nodeVar164 ), dFdy( nodeVar164 ), nodeConst85 );
		float nodeConst86 = uintBitsToFloat( nodeUniform3[ 168 ].y );
		nodeVar171 = sl11_vec3_to_oct_with_border( nodeVar164, vec2( nodeConst86, ( 1.0 - ( nodeConst86 * 2.0 ) ) ) );
		vec3 nodeConst87 = vec3( nodeVar171, nodeVar166 );

		if ( ( fract( nodeConst87.z ) == 0.5 ) ) {

			float nodeConst88 = floor( nodeConst87.z );
			nodeVar172 = ( nodeConst88 + mod( nodeConst88, 2.0 ) );

		} else {

			nodeVar172 = round( nodeConst87.z );

		}

		nodeVar173 = textureLod( nodeUniform4, vec3( nodeConst87.xy, int( nodeVar172 ) ), nodeVar170 );

		if ( ( fract( nodeConst87.z ) == 0.5 ) ) {

			float nodeConst89 = floor( nodeConst87.z );
			nodeVar174 = ( nodeConst89 + mod( nodeConst89, 2.0 ) );

		} else {

			nodeVar174 = round( nodeConst87.z );

		}

		nodeVar175 = ( nodeVar173 * vec4( vec3( nodeUniform5[ min( int( nodeVar174 ), 7 ) ].x ), 1.0 ) ).xyz;
		vec3 nodeConst90 = vec3( nodeVar171, ( nodeVar166 + 1.0 ) );

		if ( ( fract( nodeConst90.z ) == 0.5 ) ) {

			float nodeConst91 = floor( nodeConst90.z );
			nodeVar176 = ( nodeConst91 + mod( nodeConst91, 2.0 ) );

		} else {

			nodeVar176 = round( nodeConst90.z );

		}

		nodeVar177 = textureLod( nodeUniform4, vec3( nodeConst90.xy, int( nodeVar176 ) ), nodeVar170 );

		if ( ( fract( nodeConst90.z ) == 0.5 ) ) {

			float nodeConst92 = floor( nodeConst90.z );
			nodeVar178 = ( nodeConst92 + mod( nodeConst92, 2.0 ) );

		} else {

			nodeVar178 = round( nodeConst90.z );

		}

		nodeVar179 = ( nodeVar177 * vec4( vec3( nodeUniform5[ min( int( nodeVar178 ), 7 ) ].x ), 1.0 ) ).xyz;
		nodeVar160 = mix( nodeVar175, nodeVar179, nodeVar167 );
		float nodeConst93 = uintBitsToFloat( nodeUniform3[ 179 ].y );
		nodeVar160 = ( nodeVar160 * vec3( nodeConst93 ) );
		nodeVar160 = ( nodeVar160 * vec3( ( nodeVar165 * nodeVar165 ) ) );
		uvec4 nodeConst94 = nodeUniform3[ 174 ];
		vec4 nodeConst95 = vec4( uintBitsToFloat( nodeConst94.x ), uintBitsToFloat( nodeConst94.y ), uintBitsToFloat( nodeConst94.z ), uintBitsToFloat( nodeConst94.w ) );
		nodeVar160 = ( nodeVar160 * vec3( nodeConst95.w ) );
		

	}


	if ( bool( ( nodeUniform3[ 170 ].w & 1u ) ) ) {

		uvec4 nodeConst94 = nodeUniform3[ 174 ];
		vec4 nodeConst95 = vec4( uintBitsToFloat( nodeConst94.x ), uintBitsToFloat( nodeConst94.y ), uintBitsToFloat( nodeConst94.z ), uintBitsToFloat( nodeConst94.w ) );
		nodeVar162 = nodeConst95.xyz;

		if ( bool( ( nodeUniform3[ 170 ].w & 2u ) ) ) {

			uvec4 nodeConst79 = nodeUniform3[ 171 ];
			uvec4 nodeConst80 = nodeUniform3[ 172 ];
			uvec4 nodeConst81 = nodeUniform3[ 173 ];
			mat3 nodeConst82 = mat3( vec3( uintBitsToFloat( nodeConst79.x ), uintBitsToFloat( nodeConst79.y ), uintBitsToFloat( nodeConst79.z ) ), vec3( uintBitsToFloat( nodeConst80.x ), uintBitsToFloat( nodeConst80.y ), uintBitsToFloat( nodeConst80.z ) ), vec3( uintBitsToFloat( nodeConst81.x ), uintBitsToFloat( nodeConst81.y ), uintBitsToFloat( nodeConst81.z ) ) );
			nodeVar180 = ( nodeConst82 * nodeVar163 );
			float nodeConst85 = uintBitsToFloat( nodeUniform3[ 168 ].x );
			nodeVar181 = sl10_vec3_to_oct_lod( dFdx( nodeVar180 ), dFdy( nodeVar180 ), nodeConst85 );
			float nodeConst86 = uintBitsToFloat( nodeUniform3[ 168 ].y );
			nodeVar182 = sl11_vec3_to_oct_with_border( nodeVar180, vec2( nodeConst86, ( 1.0 - ( nodeConst86 * 2.0 ) ) ) );
			vec3 nodeConst96 = vec3( nodeVar182, 7.0 );

			if ( ( fract( nodeConst96.z ) == 0.5 ) ) {

				float nodeConst97 = floor( nodeConst96.z );
				nodeVar183 = ( nodeConst97 + mod( nodeConst97, 2.0 ) );

			} else {

				nodeVar183 = round( nodeConst96.z );

			}

			nodeVar184 = textureLod( nodeUniform4, vec3( nodeConst96.xy, int( nodeVar183 ) ), nodeVar181 );

			if ( ( fract( nodeConst96.z ) == 0.5 ) ) {

				float nodeConst98 = floor( nodeConst96.z );
				nodeVar185 = ( nodeConst98 + mod( nodeConst98, 2.0 ) );

			} else {

				nodeVar185 = round( nodeConst96.z );

			}

			nodeVar186 = ( nodeVar184 * vec4( vec3( nodeUniform5[ min( int( nodeVar185 ), 7 ) ].x ), 1.0 ) ).xyz;
			float nodeConst93 = uintBitsToFloat( nodeUniform3[ 179 ].y );
			nodeVar186 = ( nodeVar186 * vec3( nodeConst93 ) );
			nodeVar162 = mix( nodeVar162, ( nodeVar186 * vec3( nodeConst95.w ) ), uintBitsToFloat( nodeUniform3[ 175 ].x ) );
			

		}

		

	}


	if ( ( ! false ) ) {

		int nodeConst99 = ( ( int( nodeVar1 ) * 11 ) + 6 );
		nodeVar188 = texelFetch( nodeUniform20, ivec2( ( nodeConst99 & 1023 ), ( ( nodeConst99 >> 10u ) + 0 ) ), int( 0.0 ) );
		nodeVar187 = bool( ( nodeVar188.x & 32u ) );

	} else {

		nodeVar187 = false;

	}


	if ( nodeVar187 ) {


		if ( ( nodeUniform29[ 7 ].w != 0u ) ) {

			nodeVar189 = nodeVar16;
			nodeVar190 = nodeVar189;
			nodeVar191 = nodeVar189;
			nodeVar193 = bool( nodeUniform36 );

			if ( nodeVar193 ) {

				nodeVar194 = nodeVar191;
				nodeVar192 = vec2( nodeVar194.x, 1.0 - nodeVar194.y );

			} else {

				nodeVar192 = nodeVar191;

			}

			nodeVar195 = textureLod( nodeUniform35, nodeVar192, 0.0 );
			nodeVar196 = dot( nodeVar163, normalize( ( ( nodeVar195.xyz * vec3( 2.0 ) ) - vec3( 1.0 ) ) ) );
			nodeVar197 = 0;
			nodeVar198 = true;

			while ( true ) {


				if ( ( ! nodeVar198 ) ) {

					nodeVar199 = nodeVar197;
					nodeVar197 = ( nodeVar199 + 1 );
					

				}

				nodeVar198 = false;

				if ( ( ! ( nodeVar197 < 4 ) ) ) {

					break;
					

				}

				nodeVar200 = vec2[ 4 ]( vec2( 0.0, 0.0 ), vec2( 0.0, 0.0 ), vec2( 0.0, 0.0 ), vec2( 0.0, 0.0 ) );
				nodeVar200[ 0 ] = vec2( -1.0, 0.0 );
				nodeVar200[ 1 ] = vec2( 1.0, 0.0 );
				nodeVar200[ 2 ] = vec2( 0.0, -1.0 );
				nodeVar200[ 3 ] = vec2( 0.0, 1.0 );
				nodeVar201 = ( nodeVar189 + ( nodeVar200[ nodeVar197 ] * nodeConst2 ) );
				nodeVar202 = nodeVar201;

				if ( nodeVar193 ) {

					nodeVar204 = nodeVar202;
					nodeVar203 = vec2( nodeVar204.x, 1.0 - nodeVar204.y );

				} else {

					nodeVar203 = nodeVar202;

				}

				nodeVar205 = textureLod( nodeUniform35, nodeVar203, 0.0 );
				nodeVar206 = dot( nodeVar163, normalize( ( ( nodeVar205.xyz * vec3( 2.0 ) ) - vec3( 1.0 ) ) ) );

				if ( ( nodeVar206 > nodeVar196 ) ) {

					nodeVar196 = nodeVar206;
					nodeVar190 = nodeVar201;
					

				}


			}

			nodeVar207 = nodeVar190;
			

		} else {

			nodeVar207 = nodeVar16;
			

		}

		nodeVar208 = nodeVar207;
		nodeVar210 = bool( nodeUniform38 );

		if ( nodeVar210 ) {

			nodeVar211 = nodeVar208;
			nodeVar209 = vec2( nodeVar211.x, 1.0 - nodeVar211.y );

		} else {

			nodeVar209 = nodeVar208;

		}

		nodeVar212 = textureLod( nodeUniform37, nodeVar209, 0.0 );
		nodeVar213 = nodeVar212;
		nodeVar214 = nodeVar207;
		nodeVar216 = bool( nodeUniform40 );

		if ( nodeVar216 ) {

			nodeVar217 = nodeVar214;
			nodeVar215 = vec2( nodeVar217.x, 1.0 - nodeVar217.y );

		} else {

			nodeVar215 = nodeVar214;

		}

		nodeVar218 = textureLod( nodeUniform39, nodeVar215, 0.0 );
		nodeVar219 = nodeVar218;
		nodeVar162 = mix( nodeVar162, nodeVar213.xyz, nodeVar213.w );
		nodeVar160 = mix( nodeVar160, nodeVar219.xyz, nodeVar219.w );
		

	}

	nodeVar220 = vec4( 0.0, 0.0, 0.0, 0.0 );
	nodeVar221 = vec4( 0.0, 0.0, 0.0, 0.0 );
	nodeVar222 = ( nodeVar59 + ( nodeUniform29[ 0 ].z * 4u ) );
	nodeVar223 = sl5_cluster_get_item_range( ( ( nodeVar222 + nodeUniform29[ 0 ].w ) + nodeVar60 ) );
	nodeVar224 = nodeVar223.m0;
	nodeVar225 = nodeVar223.m1;
	nodeVar226 = nodeVar223.m2;
	nodeVar227 = nodeVar223.m3;
	nodeVar226 = nodeVar226;
	nodeVar227 = nodeVar227;
	nodeVar228 = nodeVar53;
	nodeVar229 = normalize( reflect( ( - nodeVar54 ), nodeVar228 ) );
	nodeVar229 = mix( nodeVar229, nodeVar228, ( ( ( nodeVar49 * nodeVar49 ) * nodeVar49 ) * nodeVar49 ) );
	nodeVar230 = nodeVar226;
	nodeVar231 = true;

	while ( true ) {


		if ( ( ! nodeVar231 ) ) {

			nodeVar232 = nodeVar230;
			nodeVar230 = ( nodeVar232 + 1u );
			

		}

		nodeVar231 = false;

		if ( ( ! ( nodeVar230 < nodeVar227 ) ) ) {

			break;
			

		}

		int nodeConst100 = ( 0 + ( int( ( nodeVar222 + nodeVar230 ) ) * 1 ) );
		int nodeConst101 = ( nodeConst100 >> 2u );
		nodeVar233 = texelFetch( nodeUniform7, ivec2( ( nodeConst101 & 1023 ), ( ( nodeConst101 >> 10u ) + nodeUniform8 ) ), int( 0.0 ) );
		nodeVar234 = nodeVar233[ ( nodeConst100 & 3 ) ];
		nodeVar234 = ( nodeVar234 & sl14_cluster_get_range_clip_mask( nodeVar230, nodeVar224, nodeVar225 ) );
		nodeVar235 = nodeVar234;

		while ( true ) {


			if ( ( ! ( nodeVar235 != 0u ) ) ) {

				break;
				

			}

			uint nodeConst102 = nodeVar235;
			uint nodeConst103 = ( nodeConst102 | ( nodeConst102 >> 1u ) );
			uint nodeConst104 = ( nodeConst103 | ( nodeConst103 >> 2u ) );
			uint nodeConst105 = ( nodeConst104 | ( nodeConst104 >> 4u ) );
			uint nodeConst106 = ( nodeConst105 | ( nodeConst105 >> 8u ) );
			uint nodeConst107 = ( nodeConst106 | ( nodeConst106 >> 16u ) );
			uint nodeConst108 = ( nodeConst107 - ( ( nodeConst107 >> 1u ) & 1431655765u ) );
			uint nodeConst109 = ( ( nodeConst108 & 858993459u ) + ( ( nodeConst108 >> 2u ) & 858993459u ) );
			nodeVar236 = uint( ( int( ( ( ( ( nodeConst109 + ( nodeConst109 >> 4u ) ) & 252645135u ) * 16843009u ) >> 24u ) ) - 1 ) );
			nodeVar235 = ( nodeVar235 & ( ~ ( 1u << nodeVar236 ) ) );

			if ( ( ( ( 1u << nodeVar236 ) & nodeVar234 ) == 0u ) ) {

				continue;
				

			}

			nodeVar237 = ( ( 32u * nodeVar230 ) + nodeVar236 );
			int nodeConst110 = ( ( int( nodeVar237 ) * 9 ) + 1 );
			nodeVar238 = texelFetch( nodeUniform7, ivec2( ( nodeConst110 & 1023 ), ( ( nodeConst110 >> 10u ) + nodeUniform9 ) ), int( 0.0 ) );
			int nodeConst111 = ( ( int( nodeVar1 ) * 11 ) + 6 );
			nodeVar239 = texelFetch( nodeUniform20, ivec2( ( nodeConst111 & 1023 ), ( ( nodeConst111 >> 10u ) + 0 ) ), int( 0.0 ) );

			if ( ( ! bool( ( nodeVar238.w & nodeVar239.w ) ) ) ) {

				continue;
				

			}


			if ( ( nodeVar220.w >= 1.0 ) ) {

				nodeVar240 = ( nodeVar221.w >= 1.0 );

			} else {

				nodeVar240 = false;

			}


			if ( nodeVar240 ) {

				break;
				

			}

			nodeVar241 = sl15_reflection_process( nodeVar237, nodeVar2, nodeVar229, nodeVar53, nodeVar49, nodeVar162, nodeVar160, nodeVar221, nodeVar220 );
			nodeVar221 = nodeVar241.m0;
			nodeVar220 = nodeVar241.m1;

		}


	}


	if ( ( nodeVar221.w < 1.0 ) ) {

		nodeVar221.xyz = ( ( nodeVar162 * vec3( ( 1.0 - nodeVar221.w ) ) ) + nodeVar221.xyz );
		

	}


	if ( ( nodeVar220.w < 1.0 ) ) {

		nodeVar220.xyz = ( ( nodeVar160 * vec3( ( 1.0 - nodeVar220.w ) ) ) + nodeVar220.xyz );
		

	}


	if ( ( nodeVar220.w > 0.0 ) ) {

		nodeVar160 = nodeVar220.xyz;
		

	}


	if ( ( nodeVar221.w > 0.0 ) ) {

		nodeVar162 = nodeVar221.xyz;
		

	}

	nodeVar162 = ( nodeVar162 * vec3( nodeVar11 ) );
	nodeVar242 = ( ( ( ( nodeVar162.x * 0.30000001192092896 ) + ( nodeVar162.y * 0.5899999737739563 ) ) + ( nodeVar162.z * 0.10999999940395355 ) ) * 2.0 );
	nodeVar242 = min( ( nodeVar242 * 4.0 ), 1.0 );
	nodeVar243 = ( ( 1.0 - nodeVar49 ) * nodeVar50 );
	nodeVar242 = max( min( ( ( nodeVar243 * nodeVar242 ) * 10.0 ), 1.0 ), nodeVar242 );
	nodeVar160 = ( nodeVar160 * vec3( nodeVar242 ) );
	nodeVar162 = ( nodeVar162 * nodeVar51 );
	nodeVar11 = mix( 1.0, nodeVar11, nodeVar12 );
	nodeVar244 = sl6_F0( nodeVar50, nodeVar6, nodeVar51 );
	nodeVar245 = clamp( dot( nodeVar53, nodeVar54 ), 0.00009999999747378752, 1.0 );
	nodeVar246 = sl7_prefiltered_dfg( nodeVar49, nodeVar245 ).xy;
	nodeVar9 = sl8_get_energy_compensation( nodeVar244, nodeVar246.y );
	nodeVar247 = clamp( ( 50.0 * nodeVar244.y ), nodeVar50, 1.0 );
	nodeVar160 = ( nodeVar160 * ( nodeVar9 * ( ( ( vec3( nodeVar247 ) - nodeVar244 ) * vec3( nodeVar246.x ) ) + ( nodeVar244 * vec3( nodeVar246.y ) ) ) ) );
	nodeVar248 = 0u;
	nodeVar249 = 0u;
	nodeVar250 = 0u;
	nodeVar251 = true;

	while ( true ) {


		if ( ( ! nodeVar251 ) ) {

			nodeVar252 = nodeVar250;
			nodeVar250 = ( nodeVar252 + 1u );
			

		}

		nodeVar251 = false;

		if ( ( ! ( nodeVar250 < 8u ) ) ) {

			break;
			

		}


		if ( ( nodeVar250 >= nodeUniform3[ 169 ].x ) ) {

			break;
			

		}

		int nodeConst112 = ( ( int( nodeVar1 ) * 11 ) + 6 );
		nodeVar253 = texelFetch( nodeUniform20, ivec2( ( nodeConst112 & 1023 ), ( ( nodeConst112 >> 10u ) + 0 ) ), int( 0.0 ) );

		if ( ( ! bool( ( nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 2 ) ].y & nodeVar253.w ) ) ) ) {

			continue;
			

		}


		if ( ( nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 4 ) ].z == 1u ) ) {

			int nodeConst113 = ( ( int( nodeVar1 ) * 11 ) + 6 );
			nodeVar255 = texelFetch( nodeUniform20, ivec2( ( nodeConst113 & 1023 ), ( ( nodeConst113 >> 10u ) + 0 ) ), int( 0.0 ) );
			nodeVar254 = bool( ( nodeVar255.x & 256u ) );

		} else {

			nodeVar254 = false;

		}


		if ( nodeVar254 ) {

			continue;
			

		}

		nodeVar256 = 1.0;

		if ( ( uintBitsToFloat( nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 3 ) ].y ) > 0.0010000000474974513 ) ) {

			nodeVar257 = ( - nodeVar2.z );
			uvec4 nodeConst114 = nodeUniform6[ ( int( nodeVar250 ) * 29 ) ];
			nodeVar258 = vec3( uintBitsToFloat( nodeConst114.x ), uintBitsToFloat( nodeConst114.y ), uintBitsToFloat( nodeConst114.z ) );
			nodeVar259 = ( nodeVar55 * vec3( ( 1.0 - max( 0.0, dot( nodeVar258, ( - nodeVar55 ) ) ) ) ) );
			uvec4 nodeConst115 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];

			if ( ( nodeVar257 < vec4( uintBitsToFloat( nodeConst115.x ), uintBitsToFloat( nodeConst115.y ), uintBitsToFloat( nodeConst115.z ), uintBitsToFloat( nodeConst115.w ) ).x ) ) {

				nodeVar260 = vec4( nodeVar2, 1.0 );
				uvec4 nodeConst116 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 5 ) ];
				nodeVar260.xyz = ( nodeVar260.xyz + ( nodeVar258 * vec3( vec4( uintBitsToFloat( nodeConst116.x ), uintBitsToFloat( nodeConst116.y ), uintBitsToFloat( nodeConst116.z ), uintBitsToFloat( nodeConst116.w ) )[ 0 ] ) ) );
				uvec4 nodeConst117 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 6 ) ];
				nodeVar261 = ( nodeVar259 * vec3( vec4( uintBitsToFloat( nodeConst117.x ), uintBitsToFloat( nodeConst117.y ), uintBitsToFloat( nodeConst117.z ), uintBitsToFloat( nodeConst117.w ) )[ 0 ] ) );
				nodeVar261 = ( nodeVar261 - ( nodeVar258 * vec3( dot( nodeVar258, nodeVar261 ) ) ) );
				nodeVar260.xyz = ( nodeVar260.xyz + nodeVar261 );
				int nodeConst118 = int( nodeVar250 );
				uvec4 nodeConst119 = nodeUniform6[ ( ( nodeConst118 * 29 ) + 11 ) ];
				uvec4 nodeConst120 = nodeUniform6[ ( ( nodeConst118 * 29 ) + 12 ) ];
				uvec4 nodeConst121 = nodeUniform6[ ( ( nodeConst118 * 29 ) + 13 ) ];
				uvec4 nodeConst122 = nodeUniform6[ ( ( nodeConst118 * 29 ) + 14 ) ];
				nodeVar262 = ( mat4( vec4( uintBitsToFloat( nodeConst119.x ), uintBitsToFloat( nodeConst119.y ), uintBitsToFloat( nodeConst119.z ), uintBitsToFloat( nodeConst119.w ) ), vec4( uintBitsToFloat( nodeConst120.x ), uintBitsToFloat( nodeConst120.y ), uintBitsToFloat( nodeConst120.z ), uintBitsToFloat( nodeConst120.w ) ), vec4( uintBitsToFloat( nodeConst121.x ), uintBitsToFloat( nodeConst121.y ), uintBitsToFloat( nodeConst121.z ), uintBitsToFloat( nodeConst121.w ) ), vec4( uintBitsToFloat( nodeConst122.x ), uintBitsToFloat( nodeConst122.y ), uintBitsToFloat( nodeConst122.z ), uintBitsToFloat( nodeConst122.w ) ) ) * nodeVar260 );
				nodeVar263 = 1.0;
				

			} else {

				uvec4 nodeConst123 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];

				if ( ( nodeVar257 < vec4( uintBitsToFloat( nodeConst123.x ), uintBitsToFloat( nodeConst123.y ), uintBitsToFloat( nodeConst123.z ), uintBitsToFloat( nodeConst123.w ) ).y ) ) {

					nodeVar264 = vec4( nodeVar2, 1.0 );
					uvec4 nodeConst124 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 5 ) ];
					nodeVar264.xyz = ( nodeVar264.xyz + ( nodeVar258 * vec3( vec4( uintBitsToFloat( nodeConst124.x ), uintBitsToFloat( nodeConst124.y ), uintBitsToFloat( nodeConst124.z ), uintBitsToFloat( nodeConst124.w ) )[ 1 ] ) ) );
					uvec4 nodeConst125 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 6 ) ];
					nodeVar265 = ( nodeVar259 * vec3( vec4( uintBitsToFloat( nodeConst125.x ), uintBitsToFloat( nodeConst125.y ), uintBitsToFloat( nodeConst125.z ), uintBitsToFloat( nodeConst125.w ) )[ 1 ] ) );
					nodeVar265 = ( nodeVar265 - ( nodeVar258 * vec3( dot( nodeVar258, nodeVar265 ) ) ) );
					nodeVar264.xyz = ( nodeVar264.xyz + nodeVar265 );
					int nodeConst126 = int( nodeVar250 );
					uvec4 nodeConst127 = nodeUniform6[ ( ( nodeConst126 * 29 ) + 15 ) ];
					uvec4 nodeConst128 = nodeUniform6[ ( ( nodeConst126 * 29 ) + 16 ) ];
					uvec4 nodeConst129 = nodeUniform6[ ( ( nodeConst126 * 29 ) + 17 ) ];
					uvec4 nodeConst130 = nodeUniform6[ ( ( nodeConst126 * 29 ) + 18 ) ];
					nodeVar262 = ( mat4( vec4( uintBitsToFloat( nodeConst127.x ), uintBitsToFloat( nodeConst127.y ), uintBitsToFloat( nodeConst127.z ), uintBitsToFloat( nodeConst127.w ) ), vec4( uintBitsToFloat( nodeConst128.x ), uintBitsToFloat( nodeConst128.y ), uintBitsToFloat( nodeConst128.z ), uintBitsToFloat( nodeConst128.w ) ), vec4( uintBitsToFloat( nodeConst129.x ), uintBitsToFloat( nodeConst129.y ), uintBitsToFloat( nodeConst129.z ), uintBitsToFloat( nodeConst129.w ) ), vec4( uintBitsToFloat( nodeConst130.x ), uintBitsToFloat( nodeConst130.y ), uintBitsToFloat( nodeConst130.z ), uintBitsToFloat( nodeConst130.w ) ) ) * nodeVar264 );
					uvec4 nodeConst131 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
					uvec4 nodeConst132 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
					nodeVar263 = ( vec4( uintBitsToFloat( nodeConst131.x ), uintBitsToFloat( nodeConst131.y ), uintBitsToFloat( nodeConst131.z ), uintBitsToFloat( nodeConst131.w ) ).x / vec4( uintBitsToFloat( nodeConst132.x ), uintBitsToFloat( nodeConst132.y ), uintBitsToFloat( nodeConst132.z ), uintBitsToFloat( nodeConst132.w ) ).y );
					

				} else {

					uvec4 nodeConst133 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];

					if ( ( nodeVar257 < vec4( uintBitsToFloat( nodeConst133.x ), uintBitsToFloat( nodeConst133.y ), uintBitsToFloat( nodeConst133.z ), uintBitsToFloat( nodeConst133.w ) ).z ) ) {

						nodeVar266 = vec4( nodeVar2, 1.0 );
						uvec4 nodeConst134 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 5 ) ];
						nodeVar266.xyz = ( nodeVar266.xyz + ( nodeVar258 * vec3( vec4( uintBitsToFloat( nodeConst134.x ), uintBitsToFloat( nodeConst134.y ), uintBitsToFloat( nodeConst134.z ), uintBitsToFloat( nodeConst134.w ) )[ 2 ] ) ) );
						uvec4 nodeConst135 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 6 ) ];
						nodeVar267 = ( nodeVar259 * vec3( vec4( uintBitsToFloat( nodeConst135.x ), uintBitsToFloat( nodeConst135.y ), uintBitsToFloat( nodeConst135.z ), uintBitsToFloat( nodeConst135.w ) )[ 2 ] ) );
						nodeVar267 = ( nodeVar267 - ( nodeVar258 * vec3( dot( nodeVar258, nodeVar267 ) ) ) );
						nodeVar266.xyz = ( nodeVar266.xyz + nodeVar267 );
						int nodeConst136 = int( nodeVar250 );
						uvec4 nodeConst137 = nodeUniform6[ ( ( nodeConst136 * 29 ) + 19 ) ];
						uvec4 nodeConst138 = nodeUniform6[ ( ( nodeConst136 * 29 ) + 20 ) ];
						uvec4 nodeConst139 = nodeUniform6[ ( ( nodeConst136 * 29 ) + 21 ) ];
						uvec4 nodeConst140 = nodeUniform6[ ( ( nodeConst136 * 29 ) + 22 ) ];
						nodeVar262 = ( mat4( vec4( uintBitsToFloat( nodeConst137.x ), uintBitsToFloat( nodeConst137.y ), uintBitsToFloat( nodeConst137.z ), uintBitsToFloat( nodeConst137.w ) ), vec4( uintBitsToFloat( nodeConst138.x ), uintBitsToFloat( nodeConst138.y ), uintBitsToFloat( nodeConst138.z ), uintBitsToFloat( nodeConst138.w ) ), vec4( uintBitsToFloat( nodeConst139.x ), uintBitsToFloat( nodeConst139.y ), uintBitsToFloat( nodeConst139.z ), uintBitsToFloat( nodeConst139.w ) ), vec4( uintBitsToFloat( nodeConst140.x ), uintBitsToFloat( nodeConst140.y ), uintBitsToFloat( nodeConst140.z ), uintBitsToFloat( nodeConst140.w ) ) ) * nodeVar266 );
						uvec4 nodeConst141 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
						uvec4 nodeConst142 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
						nodeVar263 = ( vec4( uintBitsToFloat( nodeConst141.x ), uintBitsToFloat( nodeConst141.y ), uintBitsToFloat( nodeConst141.z ), uintBitsToFloat( nodeConst141.w ) ).x / vec4( uintBitsToFloat( nodeConst142.x ), uintBitsToFloat( nodeConst142.y ), uintBitsToFloat( nodeConst142.z ), uintBitsToFloat( nodeConst142.w ) ).z );
						

					} else {

						nodeVar268 = vec4( nodeVar2, 1.0 );
						uvec4 nodeConst143 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 5 ) ];
						nodeVar268.xyz = ( nodeVar268.xyz + ( nodeVar258 * vec3( vec4( uintBitsToFloat( nodeConst143.x ), uintBitsToFloat( nodeConst143.y ), uintBitsToFloat( nodeConst143.z ), uintBitsToFloat( nodeConst143.w ) )[ 3 ] ) ) );
						uvec4 nodeConst144 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 6 ) ];
						nodeVar269 = ( nodeVar259 * vec3( vec4( uintBitsToFloat( nodeConst144.x ), uintBitsToFloat( nodeConst144.y ), uintBitsToFloat( nodeConst144.z ), uintBitsToFloat( nodeConst144.w ) )[ 3 ] ) );
						nodeVar269 = ( nodeVar269 - ( nodeVar258 * vec3( dot( nodeVar258, nodeVar269 ) ) ) );
						nodeVar268.xyz = ( nodeVar268.xyz + nodeVar269 );
						int nodeConst145 = int( nodeVar250 );
						uvec4 nodeConst146 = nodeUniform6[ ( ( nodeConst145 * 29 ) + 23 ) ];
						uvec4 nodeConst147 = nodeUniform6[ ( ( nodeConst145 * 29 ) + 24 ) ];
						uvec4 nodeConst148 = nodeUniform6[ ( ( nodeConst145 * 29 ) + 25 ) ];
						uvec4 nodeConst149 = nodeUniform6[ ( ( nodeConst145 * 29 ) + 26 ) ];
						nodeVar262 = ( mat4( vec4( uintBitsToFloat( nodeConst146.x ), uintBitsToFloat( nodeConst146.y ), uintBitsToFloat( nodeConst146.z ), uintBitsToFloat( nodeConst146.w ) ), vec4( uintBitsToFloat( nodeConst147.x ), uintBitsToFloat( nodeConst147.y ), uintBitsToFloat( nodeConst147.z ), uintBitsToFloat( nodeConst147.w ) ), vec4( uintBitsToFloat( nodeConst148.x ), uintBitsToFloat( nodeConst148.y ), uintBitsToFloat( nodeConst148.z ), uintBitsToFloat( nodeConst148.w ) ), vec4( uintBitsToFloat( nodeConst149.x ), uintBitsToFloat( nodeConst149.y ), uintBitsToFloat( nodeConst149.z ), uintBitsToFloat( nodeConst149.w ) ) ) * nodeVar268 );
						uvec4 nodeConst150 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
						uvec4 nodeConst151 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
						nodeVar263 = ( vec4( uintBitsToFloat( nodeConst150.x ), uintBitsToFloat( nodeConst150.y ), uintBitsToFloat( nodeConst150.z ), uintBitsToFloat( nodeConst150.w ) ).x / vec4( uintBitsToFloat( nodeConst151.x ), uintBitsToFloat( nodeConst151.y ), uintBitsToFloat( nodeConst151.z ), uintBitsToFloat( nodeConst151.w ) ).w );
						

					}

					

				}

				

			}

			nodeVar262 = ( nodeVar262 / vec4( nodeVar262.w ) );
			uvec4 nodeConst152 = nodeUniform3[ 167 ];
			vec2 nodeConst153 = vec2( uintBitsToFloat( nodeConst152.z ), uintBitsToFloat( nodeConst152.w ) );
			float nodeConst154 = uintBitsToFloat( nodeUniform3[ 178 ].y );
			nodeVar256 = sl16_sample_directional_pcf_shadow( ( ( nodeConst153 * vec2( uintBitsToFloat( nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 2 ) ].w ) ) ) * vec2( ( nodeVar263 + ( ( 1.0 - nodeVar263 ) * float( ( nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 3 ) ].x != 0u ) ) ) ) ) ), nodeVar262, nodeConst154 );

			if ( ( nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 3 ) ].x != 0u ) ) {

				uvec4 nodeConst155 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];

				if ( ( nodeVar257 < vec4( uintBitsToFloat( nodeConst155.x ), uintBitsToFloat( nodeConst155.y ), uintBitsToFloat( nodeConst155.z ), uintBitsToFloat( nodeConst155.w ) ).x ) ) {

					nodeVar270 = vec4( nodeVar2, 1.0 );
					uvec4 nodeConst156 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 5 ) ];
					nodeVar270.xyz = ( nodeVar270.xyz + ( nodeVar258 * vec3( vec4( uintBitsToFloat( nodeConst156.x ), uintBitsToFloat( nodeConst156.y ), uintBitsToFloat( nodeConst156.z ), uintBitsToFloat( nodeConst156.w ) )[ 1 ] ) ) );
					uvec4 nodeConst157 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 6 ) ];
					nodeVar271 = ( nodeVar259 * vec3( vec4( uintBitsToFloat( nodeConst157.x ), uintBitsToFloat( nodeConst157.y ), uintBitsToFloat( nodeConst157.z ), uintBitsToFloat( nodeConst157.w ) )[ 1 ] ) );
					nodeVar271 = ( nodeVar271 - ( nodeVar258 * vec3( dot( nodeVar258, nodeVar271 ) ) ) );
					nodeVar270.xyz = ( nodeVar270.xyz + nodeVar271 );
					int nodeConst158 = int( nodeVar250 );
					uvec4 nodeConst159 = nodeUniform6[ ( ( nodeConst158 * 29 ) + 15 ) ];
					uvec4 nodeConst160 = nodeUniform6[ ( ( nodeConst158 * 29 ) + 16 ) ];
					uvec4 nodeConst161 = nodeUniform6[ ( ( nodeConst158 * 29 ) + 17 ) ];
					uvec4 nodeConst162 = nodeUniform6[ ( ( nodeConst158 * 29 ) + 18 ) ];
					nodeVar262 = ( mat4( vec4( uintBitsToFloat( nodeConst159.x ), uintBitsToFloat( nodeConst159.y ), uintBitsToFloat( nodeConst159.z ), uintBitsToFloat( nodeConst159.w ) ), vec4( uintBitsToFloat( nodeConst160.x ), uintBitsToFloat( nodeConst160.y ), uintBitsToFloat( nodeConst160.z ), uintBitsToFloat( nodeConst160.w ) ), vec4( uintBitsToFloat( nodeConst161.x ), uintBitsToFloat( nodeConst161.y ), uintBitsToFloat( nodeConst161.z ), uintBitsToFloat( nodeConst161.w ) ), vec4( uintBitsToFloat( nodeConst162.x ), uintBitsToFloat( nodeConst162.y ), uintBitsToFloat( nodeConst162.z ), uintBitsToFloat( nodeConst162.w ) ) ) * nodeVar270 );
					uvec4 nodeConst163 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
					uvec4 nodeConst164 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
					float nodeConst165 = ( vec4( uintBitsToFloat( nodeConst163.x ), uintBitsToFloat( nodeConst163.y ), uintBitsToFloat( nodeConst163.z ), uintBitsToFloat( nodeConst163.w ) ).x - ( vec4( uintBitsToFloat( nodeConst164.x ), uintBitsToFloat( nodeConst164.y ), uintBitsToFloat( nodeConst164.z ), uintBitsToFloat( nodeConst164.w ) ).x * 0.10000000149011612 ) );
					uvec4 nodeConst166 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
					float nodeConst167 = ( ( nodeVar257 - nodeConst165 ) / ( vec4( uintBitsToFloat( nodeConst166.x ), uintBitsToFloat( nodeConst166.y ), uintBitsToFloat( nodeConst166.z ), uintBitsToFloat( nodeConst166.w ) ).x - nodeConst165 ) );

					if ( ( nodeConst167 > 0.0 ) ) {


						if ( ( nodeConst167 < 1.0 ) ) {

							nodeVar274 = smoothstep( nodeConst165, vec4( uintBitsToFloat( nodeConst166.x ), uintBitsToFloat( nodeConst166.y ), uintBitsToFloat( nodeConst166.z ), uintBitsToFloat( nodeConst166.w ) ).x, nodeVar257 );

						} else {

							nodeVar274 = 1.0;

						}

						nodeVar273 = nodeVar274;

					} else {

						nodeVar273 = 0.0;

					}

					nodeVar272 = nodeVar273;
					uvec4 nodeConst168 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
					uvec4 nodeConst169 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
					nodeVar275 = ( vec4( uintBitsToFloat( nodeConst168.x ), uintBitsToFloat( nodeConst168.y ), uintBitsToFloat( nodeConst168.z ), uintBitsToFloat( nodeConst168.w ) ).x / vec4( uintBitsToFloat( nodeConst169.x ), uintBitsToFloat( nodeConst169.y ), uintBitsToFloat( nodeConst169.z ), uintBitsToFloat( nodeConst169.w ) ).y );
					

				} else {

					uvec4 nodeConst170 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];

					if ( ( nodeVar257 < vec4( uintBitsToFloat( nodeConst170.x ), uintBitsToFloat( nodeConst170.y ), uintBitsToFloat( nodeConst170.z ), uintBitsToFloat( nodeConst170.w ) ).y ) ) {

						nodeVar276 = vec4( nodeVar2, 1.0 );
						uvec4 nodeConst171 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 5 ) ];
						nodeVar276.xyz = ( nodeVar276.xyz + ( nodeVar258 * vec3( vec4( uintBitsToFloat( nodeConst171.x ), uintBitsToFloat( nodeConst171.y ), uintBitsToFloat( nodeConst171.z ), uintBitsToFloat( nodeConst171.w ) )[ 2 ] ) ) );
						uvec4 nodeConst172 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 6 ) ];
						nodeVar277 = ( nodeVar259 * vec3( vec4( uintBitsToFloat( nodeConst172.x ), uintBitsToFloat( nodeConst172.y ), uintBitsToFloat( nodeConst172.z ), uintBitsToFloat( nodeConst172.w ) )[ 2 ] ) );
						nodeVar277 = ( nodeVar277 - ( nodeVar258 * vec3( dot( nodeVar258, nodeVar277 ) ) ) );
						nodeVar276.xyz = ( nodeVar276.xyz + nodeVar277 );
						int nodeConst173 = int( nodeVar250 );
						uvec4 nodeConst174 = nodeUniform6[ ( ( nodeConst173 * 29 ) + 19 ) ];
						uvec4 nodeConst175 = nodeUniform6[ ( ( nodeConst173 * 29 ) + 20 ) ];
						uvec4 nodeConst176 = nodeUniform6[ ( ( nodeConst173 * 29 ) + 21 ) ];
						uvec4 nodeConst177 = nodeUniform6[ ( ( nodeConst173 * 29 ) + 22 ) ];
						nodeVar262 = ( mat4( vec4( uintBitsToFloat( nodeConst174.x ), uintBitsToFloat( nodeConst174.y ), uintBitsToFloat( nodeConst174.z ), uintBitsToFloat( nodeConst174.w ) ), vec4( uintBitsToFloat( nodeConst175.x ), uintBitsToFloat( nodeConst175.y ), uintBitsToFloat( nodeConst175.z ), uintBitsToFloat( nodeConst175.w ) ), vec4( uintBitsToFloat( nodeConst176.x ), uintBitsToFloat( nodeConst176.y ), uintBitsToFloat( nodeConst176.z ), uintBitsToFloat( nodeConst176.w ) ), vec4( uintBitsToFloat( nodeConst177.x ), uintBitsToFloat( nodeConst177.y ), uintBitsToFloat( nodeConst177.z ), uintBitsToFloat( nodeConst177.w ) ) ) * nodeVar276 );
						uvec4 nodeConst178 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
						uvec4 nodeConst179 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
						float nodeConst180 = ( vec4( uintBitsToFloat( nodeConst178.x ), uintBitsToFloat( nodeConst178.y ), uintBitsToFloat( nodeConst178.z ), uintBitsToFloat( nodeConst178.w ) ).y - ( vec4( uintBitsToFloat( nodeConst179.x ), uintBitsToFloat( nodeConst179.y ), uintBitsToFloat( nodeConst179.z ), uintBitsToFloat( nodeConst179.w ) ).y * 0.10000000149011612 ) );
						uvec4 nodeConst181 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
						float nodeConst182 = ( ( nodeVar257 - nodeConst180 ) / ( vec4( uintBitsToFloat( nodeConst181.x ), uintBitsToFloat( nodeConst181.y ), uintBitsToFloat( nodeConst181.z ), uintBitsToFloat( nodeConst181.w ) ).y - nodeConst180 ) );

						if ( ( nodeConst182 > 0.0 ) ) {


							if ( ( nodeConst182 < 1.0 ) ) {

								nodeVar279 = smoothstep( nodeConst180, vec4( uintBitsToFloat( nodeConst181.x ), uintBitsToFloat( nodeConst181.y ), uintBitsToFloat( nodeConst181.z ), uintBitsToFloat( nodeConst181.w ) ).y, nodeVar257 );

							} else {

								nodeVar279 = 1.0;

							}

							nodeVar278 = nodeVar279;

						} else {

							nodeVar278 = 0.0;

						}

						nodeVar272 = nodeVar278;
						uvec4 nodeConst183 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
						uvec4 nodeConst184 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
						nodeVar275 = ( vec4( uintBitsToFloat( nodeConst183.x ), uintBitsToFloat( nodeConst183.y ), uintBitsToFloat( nodeConst183.z ), uintBitsToFloat( nodeConst183.w ) ).x / vec4( uintBitsToFloat( nodeConst184.x ), uintBitsToFloat( nodeConst184.y ), uintBitsToFloat( nodeConst184.z ), uintBitsToFloat( nodeConst184.w ) ).z );
						

					} else {

						uvec4 nodeConst185 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];

						if ( ( nodeVar257 < vec4( uintBitsToFloat( nodeConst185.x ), uintBitsToFloat( nodeConst185.y ), uintBitsToFloat( nodeConst185.z ), uintBitsToFloat( nodeConst185.w ) ).z ) ) {

							nodeVar280 = vec4( nodeVar2, 1.0 );
							uvec4 nodeConst186 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 5 ) ];
							nodeVar280.xyz = ( nodeVar280.xyz + ( nodeVar258 * vec3( vec4( uintBitsToFloat( nodeConst186.x ), uintBitsToFloat( nodeConst186.y ), uintBitsToFloat( nodeConst186.z ), uintBitsToFloat( nodeConst186.w ) )[ 3 ] ) ) );
							uvec4 nodeConst187 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 6 ) ];
							nodeVar281 = ( nodeVar259 * vec3( vec4( uintBitsToFloat( nodeConst187.x ), uintBitsToFloat( nodeConst187.y ), uintBitsToFloat( nodeConst187.z ), uintBitsToFloat( nodeConst187.w ) )[ 3 ] ) );
							nodeVar281 = ( nodeVar281 - ( nodeVar258 * vec3( dot( nodeVar258, nodeVar281 ) ) ) );
							nodeVar280.xyz = ( nodeVar280.xyz + nodeVar281 );
							int nodeConst188 = int( nodeVar250 );
							uvec4 nodeConst189 = nodeUniform6[ ( ( nodeConst188 * 29 ) + 23 ) ];
							uvec4 nodeConst190 = nodeUniform6[ ( ( nodeConst188 * 29 ) + 24 ) ];
							uvec4 nodeConst191 = nodeUniform6[ ( ( nodeConst188 * 29 ) + 25 ) ];
							uvec4 nodeConst192 = nodeUniform6[ ( ( nodeConst188 * 29 ) + 26 ) ];
							nodeVar262 = ( mat4( vec4( uintBitsToFloat( nodeConst189.x ), uintBitsToFloat( nodeConst189.y ), uintBitsToFloat( nodeConst189.z ), uintBitsToFloat( nodeConst189.w ) ), vec4( uintBitsToFloat( nodeConst190.x ), uintBitsToFloat( nodeConst190.y ), uintBitsToFloat( nodeConst190.z ), uintBitsToFloat( nodeConst190.w ) ), vec4( uintBitsToFloat( nodeConst191.x ), uintBitsToFloat( nodeConst191.y ), uintBitsToFloat( nodeConst191.z ), uintBitsToFloat( nodeConst191.w ) ), vec4( uintBitsToFloat( nodeConst192.x ), uintBitsToFloat( nodeConst192.y ), uintBitsToFloat( nodeConst192.z ), uintBitsToFloat( nodeConst192.w ) ) ) * nodeVar280 );
							uvec4 nodeConst193 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
							uvec4 nodeConst194 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
							float nodeConst195 = ( vec4( uintBitsToFloat( nodeConst193.x ), uintBitsToFloat( nodeConst193.y ), uintBitsToFloat( nodeConst193.z ), uintBitsToFloat( nodeConst193.w ) ).z - ( vec4( uintBitsToFloat( nodeConst194.x ), uintBitsToFloat( nodeConst194.y ), uintBitsToFloat( nodeConst194.z ), uintBitsToFloat( nodeConst194.w ) ).z * 0.10000000149011612 ) );
							uvec4 nodeConst196 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
							float nodeConst197 = ( ( nodeVar257 - nodeConst195 ) / ( vec4( uintBitsToFloat( nodeConst196.x ), uintBitsToFloat( nodeConst196.y ), uintBitsToFloat( nodeConst196.z ), uintBitsToFloat( nodeConst196.w ) ).z - nodeConst195 ) );

							if ( ( nodeConst197 > 0.0 ) ) {


								if ( ( nodeConst197 < 1.0 ) ) {

									nodeVar283 = smoothstep( nodeConst195, vec4( uintBitsToFloat( nodeConst196.x ), uintBitsToFloat( nodeConst196.y ), uintBitsToFloat( nodeConst196.z ), uintBitsToFloat( nodeConst196.w ) ).z, nodeVar257 );

								} else {

									nodeVar283 = 1.0;

								}

								nodeVar282 = nodeVar283;

							} else {

								nodeVar282 = 0.0;

							}

							nodeVar272 = nodeVar282;
							uvec4 nodeConst198 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
							uvec4 nodeConst199 = nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 10 ) ];
							nodeVar275 = ( vec4( uintBitsToFloat( nodeConst198.x ), uintBitsToFloat( nodeConst198.y ), uintBitsToFloat( nodeConst198.z ), uintBitsToFloat( nodeConst198.w ) ).x / vec4( uintBitsToFloat( nodeConst199.x ), uintBitsToFloat( nodeConst199.y ), uintBitsToFloat( nodeConst199.z ), uintBitsToFloat( nodeConst199.w ) ).w );
							

						} else {

							nodeVar272 = 0.0;
							nodeVar275 = 1.0;
							

						}

						

					}

					

				}

				nodeVar262 = ( nodeVar262 / vec4( nodeVar262.w ) );
				nodeVar284 = sl16_sample_directional_pcf_shadow( ( ( nodeConst153 * vec2( uintBitsToFloat( nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 2 ) ].w ) ) ) * vec2( ( nodeVar275 + ( ( 1.0 - nodeVar275 ) * float( ( nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 3 ) ].x != 0u ) ) ) ) ) ), nodeVar262, nodeConst154 );
				nodeVar256 = mix( nodeVar256, nodeVar284, nodeVar272 );
				

			}

			float nodeConst200 = uintBitsToFloat( nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 3 ) ].z );
			float nodeConst201 = uintBitsToFloat( nodeUniform6[ ( ( int( nodeVar250 ) * 29 ) + 3 ) ].w );
			float nodeConst202 = ( ( nodeVar2.z - nodeConst200 ) / ( nodeConst201 - nodeConst200 ) );

			if ( ( nodeConst202 > 0.0 ) ) {


				if ( ( nodeConst202 < 1.0 ) ) {

					nodeVar286 = smoothstep( nodeConst200, nodeConst201, nodeVar2.z );

				} else {

					nodeVar286 = 1.0;

				}

				nodeVar285 = nodeVar286;

			} else {

				nodeVar285 = 0.0;

			}

			nodeVar256 = mix( nodeVar256, 1.0, nodeVar285 );
			

		}


		if ( ( nodeVar250 < 4u ) ) {

			nodeVar248 = ( nodeVar248 | ( uint( clamp( ( nodeVar256 * 255.0 ), 0.0, 255.0 ) ) << ( nodeVar250 * 8u ) ) );
			

		} else {

			nodeVar249 = ( nodeVar249 | ( uint( clamp( ( nodeVar256 * 255.0 ), 0.0, 255.0 ) ) << ( ( nodeVar250 - 4u ) * 8u ) ) );
			

		}


	}

	nodeVar287 = 0u;
	nodeVar288 = true;

	while ( true ) {


		if ( ( ! nodeVar288 ) ) {

			nodeVar289 = nodeVar287;
			nodeVar287 = ( nodeVar289 + 1u );
			

		}

		nodeVar288 = false;

		if ( ( ! ( nodeVar287 < 8u ) ) ) {

			break;
			

		}


		if ( ( nodeVar287 >= nodeUniform3[ 169 ].x ) ) {

			break;
			

		}

		int nodeConst203 = ( ( int( nodeVar1 ) * 11 ) + 6 );
		nodeVar290 = texelFetch( nodeUniform20, ivec2( ( nodeConst203 & 1023 ), ( ( nodeConst203 >> 10u ) + 0 ) ), int( 0.0 ) );

		if ( ( ! bool( ( nodeUniform6[ ( ( int( nodeVar287 ) * 29 ) + 2 ) ].y & nodeVar290.w ) ) ) ) {

			continue;
			

		}


		if ( ( nodeUniform6[ ( ( int( nodeVar287 ) * 29 ) + 4 ) ].z == 1u ) ) {

			int nodeConst204 = ( ( int( nodeVar1 ) * 11 ) + 6 );
			nodeVar292 = texelFetch( nodeUniform20, ivec2( ( nodeConst204 & 1023 ), ( ( nodeConst204 >> 10u ) + 0 ) ), int( 0.0 ) );
			nodeVar291 = bool( ( nodeVar292.x & 256u ) );

		} else {

			nodeVar291 = false;

		}


		if ( nodeVar291 ) {

			continue;
			

		}

		nodeVar293 = 1.0;

		if ( ( nodeVar287 < 4u ) ) {

			nodeVar293 = ( float( ( ( nodeVar248 >> ( nodeVar287 * 8u ) ) & 255u ) ) / 255.0 );
			

		} else {

			nodeVar293 = ( float( ( ( nodeVar249 >> ( ( nodeVar287 - 4u ) * 8u ) ) & 255u ) ) / 255.0 );
			

		}

		nodeVar293 = mix( 1.0, nodeVar293, uintBitsToFloat( nodeUniform6[ ( ( int( nodeVar287 ) * 29 ) + 3 ) ].y ) );
		nodeVar294 = sl18_blur_shadow( nodeVar293 );
		nodeVar295 = 0.0;
		uvec4 nodeConst205 = nodeUniform6[ ( int( nodeVar287 ) * 29 ) ];
		uvec4 nodeConst206 = nodeUniform6[ ( ( int( nodeVar287 ) * 29 ) + 1 ) ];
		nodeVar296 = sl19_light_compute( nodeVar53, vec3( uintBitsToFloat( nodeConst205.x ), uintBitsToFloat( nodeConst205.y ), uintBitsToFloat( nodeConst205.z ) ), normalize( nodeVar54 ), nodeVar295, ( vec3( uintBitsToFloat( nodeConst206.x ), uintBitsToFloat( nodeConst206.y ), uintBitsToFloat( nodeConst206.z ) ) * vec3( uintBitsToFloat( nodeUniform6[ ( int( nodeVar287 ) * 29 ) ].w ) ) ), true, nodeVar293, nodeVar244, nodeVar49, nodeVar50, uintBitsToFloat( nodeUniform6[ ( ( int( nodeVar287 ) * 29 ) + 2 ) ].x ), nodeVar51, nodeVar52, nodeVar16, nodeVar9, nodeVar161, nodeVar159 );
		nodeVar52 = nodeVar296.m0;
		nodeVar161 = nodeVar296.m1;
		nodeVar159 = nodeVar296.m2;

	}

	nodeVar297 = nodeVar59;
	nodeVar298 = sl5_cluster_get_item_range( ( ( nodeVar297 + nodeUniform29[ 0 ].w ) + nodeVar60 ) );
	nodeVar299 = nodeVar298.m0;
	nodeVar300 = nodeVar298.m1;
	nodeVar301 = nodeVar298.m2;
	nodeVar302 = nodeVar298.m3;
	nodeVar301 = nodeVar301;
	nodeVar302 = nodeVar302;
	nodeVar303 = nodeVar301;
	nodeVar304 = true;

	while ( true ) {


		if ( ( ! nodeVar304 ) ) {

			nodeVar305 = nodeVar303;
			nodeVar303 = ( nodeVar305 + 1u );
			

		}

		nodeVar304 = false;

		if ( ( ! ( nodeVar303 < nodeVar302 ) ) ) {

			break;
			

		}

		int nodeConst207 = ( 0 + ( int( ( nodeVar297 + nodeVar303 ) ) * 1 ) );
		int nodeConst208 = ( nodeConst207 >> 2u );
		nodeVar306 = texelFetch( nodeUniform7, ivec2( ( nodeConst208 & 1023 ), ( ( nodeConst208 >> 10u ) + nodeUniform8 ) ), int( 0.0 ) );
		nodeVar307 = nodeVar306[ ( nodeConst207 & 3 ) ];
		nodeVar307 = ( nodeVar307 & sl14_cluster_get_range_clip_mask( nodeVar303, nodeVar299, nodeVar300 ) );
		nodeVar308 = nodeVar307;

		while ( true ) {


			if ( ( ! ( nodeVar308 != 0u ) ) ) {

				break;
				

			}

			uint nodeConst209 = nodeVar308;
			uint nodeConst210 = ( nodeConst209 | ( nodeConst209 >> 1u ) );
			uint nodeConst211 = ( nodeConst210 | ( nodeConst210 >> 2u ) );
			uint nodeConst212 = ( nodeConst211 | ( nodeConst211 >> 4u ) );
			uint nodeConst213 = ( nodeConst212 | ( nodeConst212 >> 8u ) );
			uint nodeConst214 = ( nodeConst213 | ( nodeConst213 >> 16u ) );
			uint nodeConst215 = ( nodeConst214 - ( ( nodeConst214 >> 1u ) & 1431655765u ) );
			uint nodeConst216 = ( ( nodeConst215 & 858993459u ) + ( ( nodeConst215 >> 2u ) & 858993459u ) );
			nodeVar309 = uint( ( int( ( ( ( ( nodeConst216 + ( nodeConst216 >> 4u ) ) & 252645135u ) * 16843009u ) >> 24u ) ) - 1 ) );
			nodeVar308 = ( nodeVar308 & ( ~ ( 1u << nodeVar309 ) ) );

			if ( ( ( ( 1u << nodeVar309 ) & nodeVar307 ) == 0u ) ) {

				continue;
				

			}

			nodeVar310 = ( ( 32u * nodeVar303 ) + nodeVar309 );
			int nodeConst217 = ( ( int( nodeVar310 ) * 14 ) + 12 );
			nodeVar311 = texelFetch( nodeUniform7, ivec2( ( nodeConst217 & 1023 ), ( ( nodeConst217 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );
			int nodeConst218 = ( ( int( nodeVar1 ) * 11 ) + 6 );
			nodeVar312 = texelFetch( nodeUniform20, ivec2( ( nodeConst218 & 1023 ), ( ( nodeConst218 >> 10u ) + 0 ) ), int( 0.0 ) );

			if ( ( ! bool( ( nodeVar311.y & nodeVar312.w ) ) ) ) {

				continue;
				

			}

			int nodeConst219 = ( ( int( nodeVar310 ) * 14 ) + 12 );
			nodeVar314 = texelFetch( nodeUniform7, ivec2( ( nodeConst219 & 1023 ), ( ( nodeConst219 >> 10u ) + nodeUniform17 ) ), int( 0.0 ) );

			if ( ( nodeVar314.w == 1u ) ) {

				int nodeConst220 = ( ( int( nodeVar1 ) * 11 ) + 6 );
				nodeVar315 = texelFetch( nodeUniform20, ivec2( ( nodeConst220 & 1023 ), ( ( nodeConst220 >> 10u ) + 0 ) ), int( 0.0 ) );
				nodeVar313 = bool( ( nodeVar315.x & 256u ) );

			} else {

				nodeVar313 = false;

			}


			if ( nodeVar313 ) {

				continue;
				

			}

			float nodeConst154 = uintBitsToFloat( nodeUniform3[ 178 ].y );
			nodeVar316 = sl23_light_process_omni( nodeVar310, nodeVar2, nodeVar54, nodeVar53, nodeVar61, nodeVar62, nodeVar244, nodeVar49, nodeVar50, nodeConst154, nodeVar51, nodeVar52, nodeVar16, nodeVar9, nodeVar161, nodeVar159 );
			nodeVar52 = nodeVar316.m0;
			nodeVar161 = nodeVar316.m1;
			nodeVar159 = nodeVar316.m2;

		}


	}

	nodeVar317 = ( nodeVar59 + nodeUniform29[ 0 ].z );
	nodeVar318 = sl5_cluster_get_item_range( ( ( nodeVar317 + nodeUniform29[ 0 ].w ) + nodeVar60 ) );
	nodeVar319 = nodeVar318.m0;
	nodeVar320 = nodeVar318.m1;
	nodeVar321 = nodeVar318.m2;
	nodeVar322 = nodeVar318.m3;
	nodeVar321 = nodeVar321;
	nodeVar322 = nodeVar322;
	nodeVar323 = nodeVar321;
	nodeVar324 = true;

	while ( true ) {


		if ( ( ! nodeVar324 ) ) {

			nodeVar325 = nodeVar323;
			nodeVar323 = ( nodeVar325 + 1u );
			

		}

		nodeVar324 = false;

		if ( ( ! ( nodeVar323 < nodeVar322 ) ) ) {

			break;
			

		}

		int nodeConst221 = ( 0 + ( int( ( nodeVar317 + nodeVar323 ) ) * 1 ) );
		int nodeConst222 = ( nodeConst221 >> 2u );
		nodeVar326 = texelFetch( nodeUniform7, ivec2( ( nodeConst222 & 1023 ), ( ( nodeConst222 >> 10u ) + nodeUniform8 ) ), int( 0.0 ) );
		nodeVar327 = nodeVar326[ ( nodeConst221 & 3 ) ];
		nodeVar327 = ( nodeVar327 & sl14_cluster_get_range_clip_mask( nodeVar323, nodeVar319, nodeVar320 ) );
		nodeVar328 = nodeVar327;

		while ( true ) {


			if ( ( ! ( nodeVar328 != 0u ) ) ) {

				break;
				

			}

			uint nodeConst223 = nodeVar328;
			uint nodeConst224 = ( nodeConst223 | ( nodeConst223 >> 1u ) );
			uint nodeConst225 = ( nodeConst224 | ( nodeConst224 >> 2u ) );
			uint nodeConst226 = ( nodeConst225 | ( nodeConst225 >> 4u ) );
			uint nodeConst227 = ( nodeConst226 | ( nodeConst226 >> 8u ) );
			uint nodeConst228 = ( nodeConst227 | ( nodeConst227 >> 16u ) );
			uint nodeConst229 = ( nodeConst228 - ( ( nodeConst228 >> 1u ) & 1431655765u ) );
			uint nodeConst230 = ( ( nodeConst229 & 858993459u ) + ( ( nodeConst229 >> 2u ) & 858993459u ) );
			nodeVar329 = uint( ( int( ( ( ( ( nodeConst230 + ( nodeConst230 >> 4u ) ) & 252645135u ) * 16843009u ) >> 24u ) ) - 1 ) );
			nodeVar328 = ( nodeVar328 & ( ~ ( 1u << nodeVar329 ) ) );

			if ( ( ( ( 1u << nodeVar329 ) & nodeVar327 ) == 0u ) ) {

				continue;
				

			}

			nodeVar330 = ( ( 32u * nodeVar323 ) + nodeVar329 );
			int nodeConst231 = ( ( int( nodeVar330 ) * 14 ) + 12 );
			nodeVar331 = texelFetch( nodeUniform7, ivec2( ( nodeConst231 & 1023 ), ( ( nodeConst231 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );
			int nodeConst232 = ( ( int( nodeVar1 ) * 11 ) + 6 );
			nodeVar332 = texelFetch( nodeUniform20, ivec2( ( nodeConst232 & 1023 ), ( ( nodeConst232 >> 10u ) + 0 ) ), int( 0.0 ) );

			if ( ( ! bool( ( nodeVar331.y & nodeVar332.w ) ) ) ) {

				continue;
				

			}

			int nodeConst233 = ( ( int( nodeVar330 ) * 14 ) + 12 );
			nodeVar334 = texelFetch( nodeUniform7, ivec2( ( nodeConst233 & 1023 ), ( ( nodeConst233 >> 10u ) + nodeUniform19 ) ), int( 0.0 ) );

			if ( ( nodeVar334.w == 1u ) ) {

				int nodeConst234 = ( ( int( nodeVar1 ) * 11 ) + 6 );
				nodeVar335 = texelFetch( nodeUniform20, ivec2( ( nodeConst234 & 1023 ), ( ( nodeConst234 >> 10u ) + 0 ) ), int( 0.0 ) );
				nodeVar333 = bool( ( nodeVar335.x & 256u ) );

			} else {

				nodeVar333 = false;

			}


			if ( nodeVar333 ) {

				continue;
				

			}

			float nodeConst154 = uintBitsToFloat( nodeUniform3[ 178 ].y );
			nodeVar336 = sl26_light_process_spot( nodeVar330, nodeVar2, nodeVar54, nodeVar53, nodeVar61, nodeVar62, nodeVar244, nodeVar49, nodeVar50, nodeConst154, nodeVar51, nodeVar52, nodeVar16, nodeVar9, nodeVar161, nodeVar159 );
			nodeVar52 = nodeVar336.m0;
			nodeVar161 = nodeVar336.m1;
			nodeVar159 = nodeVar336.m2;

		}


	}

	nodeVar161 = ( nodeVar161 * nodeVar51 );
	nodeVar161 = ( nodeVar161 * vec3( nodeVar11 ) );
	nodeVar159 = ( nodeVar159 * vec3( nodeVar11 ) );
	nodeVar161 = ( nodeVar161 * vec3( ( 1.0 - nodeVar50 ) ) );
	nodeVar162 = ( nodeVar162 * vec3( ( 1.0 - nodeVar50 ) ) );
	nodeVar10 = vec4( unpackHalf2x16(nodeVar56), unpackHalf2x16(nodeVar57) );
	nodeVar52 = ( nodeVar52 * uintBitsToFloat( nodeUniform3[ 179 ].w ) );
	nodeVar0 = vec4( ( ( ( ( nodeVar7 + nodeVar162 ) + nodeVar161 ) + nodeVar159 ) + nodeVar160 ), nodeVar52 );
	nodeVar0.xyz = ( ( nodeVar0.xyz * vec3( nodeVar10.w ) ) + nodeVar10.xyz );

	return nodeVar0;

}



void main() {

	// flow
	// code

	nodeVar1 = sl4_fragment_shader( nodeVar0 );
	nodeVar0 = nodeVar1;

	// result
	fragColor = nodeVar0;

}
