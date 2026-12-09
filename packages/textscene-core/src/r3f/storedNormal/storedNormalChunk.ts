import { installChunkEdits, type ChunkEdit } from '../shaderPatch/chunkPatch.js';

// `vector3.cpp:90`, the truncating store (`rendering_server.cpp:617`) and `oct_inc.glsl:2`.
const STORED_NORMAL_FUNCTIONS = /* glsl */ `
vec2 godotOctahedronEncode( vec3 v ) {
	vec3 n = v / ( abs( v.x ) + abs( v.y ) + abs( v.z ) );
	vec2 folded = ( 1.0 - abs( n.yx ) ) * vec2( n.x >= 0.0 ? 1.0 : - 1.0, n.y >= 0.0 ? 1.0 : - 1.0 );
	return ( n.z >= 0.0 ? n.xy : folded ) * 0.5 + 0.5;
}
vec2 godotStoredLanes( vec2 lanes ) {
	return floor( clamp( lanes * 65535.0, 0.0, 65535.0 ) ) / 65535.0;
}
vec3 godotOctahedronDecode( vec2 e ) {
	vec3 v = vec3( e.xy, 1.0 - abs( e.x ) - abs( e.y ) );
	float t = max( - v.z, 0.0 );
	v.xy += t * - sign( v.xy );
	return normalize( v );
}
vec3 godotStoredNormal( vec3 normal ) {
	return godotOctahedronDecode( godotStoredLanes( godotOctahedronEncode( normal ) ) * 2.0 - 1.0 );
}
vec3 godotStoredTangent( vec4 tangent ) {
	vec2 lanes = godotOctahedronEncode( tangent.xyz );
	lanes.y = max( lanes.y, 1.0 / 32767.0 ) * 0.5 + 0.5;
	lanes.y = tangent.w >= 0.0 ? lanes.y : 1.0 - lanes.y;
	vec2 stored = godotStoredLanes( lanes ) * 2.0 - 1.0;
	return godotOctahedronDecode( vec2( stored.x, abs( stored.y ) * 2.0 - 1.0 ) );
}
`;

// The binormal sign rides the y lane (`vector3.cpp:115`), as it rides three's `tangent.w`.
const STORED_NORMAL_EDITS: readonly ChunkEdit<'beginnormal_vertex'>[] = [
  {
    chunk: 'beginnormal_vertex',
    three: 'vec3 objectNormal = vec3( normal );',
    godot: 'vec3 objectNormal = godotStoredNormal( vec3( normal ) );',
  },
  {
    chunk: 'beginnormal_vertex',
    three: 'vec3 objectTangent = vec3( tangent.xyz );',
    godot: 'vec3 objectTangent = godotStoredTangent( tangent );',
  },
];

/** Reads each normal and tangent as Godot's vertex stage does (`scene_forward_clustered.glsl:742`). */
export function installGodotStoredNormal(): boolean {
  return installChunkEdits({
    edits: STORED_NORMAL_EDITS,
    append: { common: STORED_NORMAL_FUNCTIONS },
    mark: STORED_NORMAL_FUNCTIONS,
    patch: 'stored normal',
  });
}
