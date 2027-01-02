import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { INSTANCES_PER_DRAW } from '../../shaders/spatial/instanceData.js';
import { SHADOW_TRANSFORMS } from '../../shaders/shadows/shadowRecords.js';
import {
  DIRECTIONAL_SHADOW_ATLAS_DEPTH_BITS,
  DIRECTIONAL_SHADOW_PANCAKE_DEPTH,
} from '../../godot/rendering/lights/directionalShadow.js';
import { composeInjections, injectProgram, type ProgramInjection } from '../materialProgramInputs.js';
import { editedProgram } from '../programEdit/chunkPatch.js';
import { sunCasterBias, type AtlasDepthKind } from '../../shaders/shadows/positional/atlasDepthKinds.js';

/** The 16-bit depth as a colour, because a lit draw compares the depth texture and cannot read it raw. */
const PACK_ATLAS_DEPTH = /* glsl */ `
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

// scene_forward_clustered.glsl:503-521, :3020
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

class InjectedDepthMaterial extends THREE.MeshDepthMaterial {
  constructor(readonly depthInjection: ProgramInjection) {
    super();
    injectProgram(this, depthInjection);
  }
}

// One class per depth, each built with no argument: three's `clone` builds the copy so.
class AtlasDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(ATLAS_DEPTH);
  }
}

class SunAtlasDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([BIAS_CASTERS, ATLAS_DEPTH])!);
  }
}

class FlattenedAtlasDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([FLATTEN_NEAR_CASTERS, BIAS_CASTERS, ATLAS_DEPTH])!);
  }
}

class FloatAtlasDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([BIAS_CASTERS, FLOAT_ATLAS_DEPTH])!);
  }
}

class FlattenedFloatAtlasDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([FLATTEN_NEAR_CASTERS, BIAS_CASTERS, FLOAT_ATLAS_DEPTH])!);
  }
}

class ParaboloidDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([paraboloidBend(1), ATLAS_DEPTH])!);
  }
}

/** The second pass of a Dual Paraboloid omni light, which bends the light's +Z half. */
class MirroredParaboloidDepthMaterial extends InjectedDepthMaterial {
  constructor() {
    super(composeInjections([paraboloidBend(-1), ATLAS_DEPTH])!);
  }
}

/** The depth three's own lit materials cast with, in each pass of the atlases. */
export const CLASSIC_ATLAS_DEPTHS: Readonly<Record<AtlasDepthKind, THREE.MeshDepthMaterial>> = {
  spot: new AtlasDepthMaterial(),
  sun: new SunAtlasDepthMaterial(),
  flattenedSun: new FlattenedAtlasDepthMaterial(),
  floatSun: new FloatAtlasDepthMaterial(),
  flattenedFloatSun: new FlattenedFloatAtlasDepthMaterial(),
  paraboloid: new ParaboloidDepthMaterial(),
  mirroredParaboloid: new MirroredParaboloidDepthMaterial(),
};

/** The CPU product used by a single draw, including its rounding. A cube also stores world distance. */
function shadowTransforms(cube: boolean): ProgramInjection {
  const world = cube ? 'mat4 world;' : '';
  const model = cube ? '#define modelMatrix casterTransforms[gl_InstanceID].world' : '';
  const members = /* glsl */ `struct CasterTransform { mat4 view; ${world} };
layout(std140) uniform ${SHADOW_TRANSFORMS} { CasterTransform casterTransforms[${INSTANCES_PER_DRAW}]; };
#define modelViewMatrix casterTransforms[gl_InstanceID].view
${model}`;
  return {
    cacheKey: 'godot-shadow-transforms',
    onBeforeCompile(shader) {
      editedProgram(
        shader,
        {
          vertex: [{ three: 'void main() {', godot: `${members}\nvoid main() {` }],
        },
        'shadow transforms'
      );
    },
  };
}

const TRANSFORMS = shadowTransforms(false);
const CUBE_TRANSFORMS = shadowTransforms(true);

/** A separate program so a skin or a MultiMesh never changes its attributes. */
export const repeatedDepth = perObject((depth: THREE.Material): THREE.Material => {
  if (depth instanceof InjectedDepthMaterial)
    return new InjectedDepthMaterial(composeInjections([depth.depthInjection, TRANSFORMS])!);
  if ((depth as THREE.MeshDistanceMaterial).isMeshDistanceMaterial) {
    const distance = new THREE.MeshDistanceMaterial();
    injectProgram(distance, CUBE_TRANSFORMS);
    return distance;
  }
  // Three can also draw a spot with its own depth before the atlas pass on an explicit update.
  const plain = new THREE.MeshDepthMaterial({
    depthPacking: (depth as THREE.MeshDepthMaterial).depthPacking,
  });
  injectProgram(plain, TRANSFORMS);
  return plain;
});
