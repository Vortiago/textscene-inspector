/**
 * The depth materials the positional shadows draw their casters into the atlas with: three's depth
 * program, which also writes the depth into the atlas's colour for the blocker search. A spot light
 * draws with it as three projects, and an area light bends each vertex onto one paraboloid facing
 * the light's -Z, as Godot's depth pass does (4.7.2 `scene_forward_clustered.glsl:503-518`, `:3127`).
 */

import * as THREE from 'three';
import {
  DIRECTIONAL_SHADOW_ATLAS_DEPTH_BITS,
  DIRECTIONAL_SHADOW_PANCAKE_DEPTH,
} from '../../godot/rendering/lights/directionalShadow.js';
import { composeInjections, injectProgram, type ProgramInjection } from '../materialProgramInputs.js';
import { editedProgram } from '../shaderPatch/chunkPatch.js';
import type { ShadowCast } from '../../shaders/pipeline/shadowCasters.js';

/**
 * The window depth as the atlas's 16-bit depth stores it, clamped as the depth buffer clamps it,
 * high byte in red and low byte in green. A lit draw compares the depth texture, so it reads the
 * raw depth for its blocker search from this colour (`positionalShadowLookup.ts`).
 */
export const PACK_ATLAS_DEPTH = /* glsl */ `
vec2 packAtlasDepth( float depth ) {
	float bits = floor( clamp( depth, 0.0, 1.0 ) * 65535.0 + 0.5 );
	float high = floor( bits / 256.0 );
	return vec2( high, bits - high * 256.0 ) / 255.0;
}`;

/** Writes the atlas colour of each caster fragment as `colourOf`, a GLSL expression after `helpers`. */
function atlasDepthInjection(cacheKey: string, helpers: string, colourOf: string): ProgramInjection {
  return {
    cacheKey,
    onBeforeCompile(shader) {
      editedProgram(
        shader,
        {
          fragment: [
            { three: 'void main() {', godot: `${helpers}\nvoid main() {` },
            // The last `#endif` of three's depth packing ends `main`, where the atlas colour is written.
            { three: '#endif\n}', godot: `#endif\n\tgl_FragColor = ${colourOf};\n}\n` },
          ],
        },
        'atlas depth'
      );
    },
  };
}

const ATLAS_DEPTH = atlasDepthInjection(
  'godot-atlas-depth',
  PACK_ATLAS_DEPTH,
  'vec4( packAtlasDepth( gl_FragCoord.z ), 0.0, 1.0 )'
);

const DIRECTIONAL_DEPTH_STEPS = (2 ** DIRECTIONAL_SHADOW_ATLAS_DEPTH_BITS - 1).toFixed(1);

/** The atlas's depth, rounded to its bits, as a float in red, for a GPU that filters the float exactly. */
const FLOAT_ATLAS_DEPTH = atlasDepthInjection(
  'godot-float-atlas-depth',
  '',
  `vec4( floor( clamp( gl_FragCoord.z, 0.0, 1.0 ) * ${DIRECTIONAL_DEPTH_STEPS} + 0.5 ) / ${DIRECTIONAL_DEPTH_STEPS}, 0.0, 0.0, 1.0 )`
);

/** The drawn sun's caster bias. Written only by `drawProjectedShadows`, and zero outside it. */
export const sunCasterBias: THREE.IUniform<number> = { value: 0 };

/** `scene.glsl:794-797`, from the shadow camera at the box's light side (`renderer_scene_cull.cpp:2337`). */
const CASTER_BIAS_OFFSET = /* glsl */ `uniform float godotCasterBias;
vec3 godotCasterBiasOffset( vec3 vertex ) {
#ifdef USE_REVERSED_DEPTH_BUFFER
	vec2 depthNdc = vec2( 1.0, 0.0 );
#else
	vec2 depthNdc = vec2( -1.0, 1.0 );
#endif
	mat4 p = projectionMatrix;
	vec3 lightSide = vec3( - p[ 3 ][ 0 ] / p[ 0 ][ 0 ], - p[ 3 ][ 1 ] / p[ 1 ][ 1 ], ( depthNdc.x - p[ 3 ][ 2 ] ) / p[ 2 ][ 2 ] );
	float depthRange = abs( ( depthNdc.y - depthNdc.x ) / p[ 2 ][ 2 ] );
	vec3 fromLightSide = vertex - lightSide;
	return fromLightSide * godotCasterBias * depthRange / dot( fromLightSide, fromLightSide );
}`;

// A guard, not a zero offset: a caster at the light side would divide zero by zero.
const BIASED_VERTEX = /* glsl */ `#include <project_vertex>
if ( godotCasterBias != 0.0 ) {
	mvPosition.xyz += godotCasterBiasOffset( mvPosition.xyz );
	gl_Position = projectionMatrix * mvPosition;
}`;

const BIAS_CASTERS: ProgramInjection = {
  cacheKey: 'godot-caster-bias',
  onBeforeCompile(shader) {
    shader.uniforms['godotCasterBias'] = sunCasterBias;
    editedProgram(
      shader,
      {
        vertex: [
          { three: 'void main() {', godot: `${CASTER_BIAS_OFFSET}\nvoid main() {` },
          { three: '#include <project_vertex>', godot: BIASED_VERTEX },
        ],
      },
      'caster bias'
    );
  },
};

/** Godot's reversed pancake depth, and the same stop in three's forward clip space. */
const PANCAKE_REVERSED_Z = DIRECTIONAL_SHADOW_PANCAKE_DEPTH.toFixed(4);
const PANCAKE_FORWARD_Z = (1 - 2 * DIRECTIONAL_SHADOW_PANCAKE_DEPTH).toFixed(4);

const FLATTENED_VERTEX = /* glsl */ `#include <project_vertex>
#ifdef USE_REVERSED_DEPTH_BUFFER
gl_Position.z = min( gl_Position.z, ${PANCAKE_REVERSED_Z} * gl_Position.w );
#else
gl_Position.z = max( gl_Position.z, ${PANCAKE_FORWARD_Z} * gl_Position.w );
#endif`;

const FLATTEN_NEAR_CASTERS: ProgramInjection = {
  cacheKey: 'godot-flattened-depth',
  onBeforeCompile(shader) {
    editedProgram(
      shader,
      { vertex: [{ three: '#include <project_vertex>', godot: FLATTENED_VERTEX }] },
      'flattened depth'
    );
  },
};

/**
 * Godot's bend, in the light's view space, turned over in z for the +Z half. `paraboloidSide` keeps
 * the unbent z, so a triangle behind the paraboloid draws nothing (`scene_forward_clustered.glsl:503-521`).
 * The camera's projection then maps the distance to the light onto the depth range (`ParaboloidCamera`).
 */
const paraboloidVertex = (side: ParaboloidSide) => /* glsl */ `#include <project_vertex>
vec3 paraboloidVertex = mvPosition.xyz;${side < 0 ? '\nparaboloidVertex.z = - paraboloidVertex.z;' : ''}
paraboloidSide = paraboloidVertex.z;
float paraboloidDistance = length( paraboloidVertex );
paraboloidVertex = normalize( paraboloidVertex );
paraboloidVertex.xy /= 1.0 - paraboloidVertex.z;
gl_Position = projectionMatrix * vec4( paraboloidVertex.xy, paraboloidDistance, 1.0 );`;

/** Godot's `dual_paraboloid_side`: 1 bends the light's -Z half, and -1 its +Z half. */
type ParaboloidSide = 1 | -1;

const paraboloidBend = (side: ParaboloidSide): ProgramInjection => ({
  cacheKey: side < 0 ? 'godot-paraboloid-depth-mirrored' : 'godot-paraboloid-depth',
  onBeforeCompile(shader) {
    const declareSide = { three: 'void main() {', godot: 'varying float paraboloidSide;\nvoid main() {' };
    editedProgram(
      shader,
      {
        vertex: [declareSide, { three: '#include <project_vertex>', godot: paraboloidVertex(side) }],
        fragment: [
          declareSide,
          {
            three: '#include <clipping_planes_fragment>',
            godot: '#include <clipping_planes_fragment>\n\tif ( paraboloidSide > 0.0 ) discard;',
          },
        ],
      },
      'paraboloid depth'
    );
  },
});

/**
 * A depth material whose program a copy that cuts a surface's alpha keeps (`surfaceDepthMaterial.ts`),
 * and the cast a transpiled surface draws in its place.
 */
abstract class InjectedDepthMaterial extends THREE.MeshDepthMaterial {
  constructor(
    readonly depthInjection: ProgramInjection,
    readonly shadowCast: ShadowCast
  ) {
    super();
    injectProgram(this, depthInjection);
  }
}

const PROJECTED: ShadowCast = { atlasColour: 'bytes', paraboloidSide: 0, usesPancake: false };
const FLATTENED: ShadowCast = { ...PROJECTED, usesPancake: true };
const FLOAT: ShadowCast = { ...PROJECTED, atlasColour: 'float' };
const FLATTENED_FLOAT: ShadowCast = { ...FLOAT, usesPancake: true };

/** The cast of an omni light's cube face, whose copy reads the cube's depth and none of its colour. */
export const CUBE_FACE_CAST = PROJECTED;

export class AtlasDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(ATLAS_DEPTH, PROJECTED);
  }
}

export class SunAtlasDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([BIAS_CASTERS, ATLAS_DEPTH])!, PROJECTED);
  }
}

export class FlattenedAtlasDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([FLATTEN_NEAR_CASTERS, BIAS_CASTERS, ATLAS_DEPTH])!, FLATTENED);
  }
}

export class FloatAtlasDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([BIAS_CASTERS, FLOAT_ATLAS_DEPTH])!, FLOAT);
  }
}

export class FlattenedFloatAtlasDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([FLATTEN_NEAR_CASTERS, BIAS_CASTERS, FLOAT_ATLAS_DEPTH])!, FLATTENED_FLOAT);
  }
}

export class ParaboloidDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([paraboloidBend(1), ATLAS_DEPTH])!, { ...PROJECTED, paraboloidSide: 1 });
  }
}

/** The second pass of a Dual Paraboloid omni light, which bends the light's +Z half. */
export class MirroredParaboloidDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([paraboloidBend(-1), ATLAS_DEPTH])!, { ...PROJECTED, paraboloidSide: -1 });
  }
}

/** The cast a transpiled caster draws in a pass of `depth`, undefined for a pass of three's own. */
export function shadowCastOfDepth(depth: THREE.Material): ShadowCast | undefined {
  return depth instanceof InjectedDepthMaterial ? depth.shadowCast : undefined;
}
