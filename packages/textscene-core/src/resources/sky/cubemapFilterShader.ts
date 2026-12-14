/**
 * Portions ported from Godot Engine, used under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import { COMPATIBILITY_GGX_SAMPLES } from '../../godot/rendering/environment/cubemapFilter.js';

/** `vertex` of `drivers/gles3/shaders/effects/cubemap_filter.glsl`, on three's `position`. */
const VERTEX_SHADER = /* glsl */ `
precision highp float;
in vec3 position;
out highp vec2 uv_interp;
void main() {
  uv_interp = position.xy;
  gl_Position = vec4(uv_interp, 0.0, 1.0);
}
`;

/** `fragment` of `cubemap_filter.glsl` verbatim, but for its texunit comments. */
const FRAGMENT_SHADER = /* glsl */ `
precision highp float;
precision highp int;
precision highp samplerCube;
#define M_PI 3.14159265359
uniform samplerCube source_cube;
uniform int face_id;
#ifndef MODE_DIRECT_WRITE
uniform uint sample_count;
uniform vec4 sample_directions_mip[MAX_SAMPLE_COUNT];
uniform float weight;
#endif
in highp vec2 uv_interp;
layout(location = 0) out vec4 frag_color;

vec3 linear_to_srgb(vec3 color) {
  return max(vec3(1.055) * pow(color, vec3(0.416666667)) - vec3(0.055), vec3(0.0));
}

vec3 srgb_to_linear(vec3 color) {
  return color * (color * (color * 0.305306011 + 0.682171111) + 0.012522878);
}

vec3 texelCoordToVec(vec2 uv, int faceID) {
  mat3 faceUvVectors[6];
  faceUvVectors[1][0] = vec3(0.0, 0.0, 1.0);
  faceUvVectors[1][1] = vec3(0.0, -1.0, 0.0);
  faceUvVectors[1][2] = vec3(-1.0, 0.0, 0.0);
  faceUvVectors[0][0] = vec3(0.0, 0.0, -1.0);
  faceUvVectors[0][1] = vec3(0.0, -1.0, 0.0);
  faceUvVectors[0][2] = vec3(1.0, 0.0, 0.0);
  faceUvVectors[3][0] = vec3(1.0, 0.0, 0.0);
  faceUvVectors[3][1] = vec3(0.0, 0.0, -1.0);
  faceUvVectors[3][2] = vec3(0.0, -1.0, 0.0);
  faceUvVectors[2][0] = vec3(1.0, 0.0, 0.0);
  faceUvVectors[2][1] = vec3(0.0, 0.0, 1.0);
  faceUvVectors[2][2] = vec3(0.0, 1.0, 0.0);
  faceUvVectors[5][0] = vec3(-1.0, 0.0, 0.0);
  faceUvVectors[5][1] = vec3(0.0, -1.0, 0.0);
  faceUvVectors[5][2] = vec3(0.0, 0.0, -1.0);
  faceUvVectors[4][0] = vec3(1.0, 0.0, 0.0);
  faceUvVectors[4][1] = vec3(0.0, -1.0, 0.0);
  faceUvVectors[4][2] = vec3(0.0, 0.0, 1.0);
  vec3 result = (faceUvVectors[faceID][0] * uv.x) + (faceUvVectors[faceID][1] * uv.y) + faceUvVectors[faceID][2];
  return normalize(result);
}

void main() {
  vec2 uv = uv_interp;
  vec3 N = texelCoordToVec(uv, face_id);
#ifdef MODE_DIRECT_WRITE
  frag_color = vec4(textureLod(source_cube, N, 0.0).rgb, 1.0);
#else
  vec4 sum = vec4(0.0);
  vec3 UpVector = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  mat3 T;
  T[0] = normalize(cross(UpVector, N));
  T[1] = cross(N, T[0]);
  T[2] = N;
  for (uint sample_num = 0u; sample_num < sample_count; sample_num++) {
    vec4 sample_direction_mip = sample_directions_mip[sample_num];
    vec3 L = T * sample_direction_mip.xyz;
    vec3 val = textureLod(source_cube, L, sample_direction_mip.w).rgb;
    val = srgb_to_linear(val);
    sum.rgb += val * sample_direction_mip.z;
  }
  sum /= weight;
  sum.rgb = linear_to_srgb(sum.rgb);
  frag_color = vec4(sum.rgb, 1.0);
#endif
  // The radiance cube is RGB10_A2, which stores 0 to 1 (rasterizer_scene_gles3.cpp:604).
  frag_color = clamp(frag_color, 0.0, 1.0);
}
`;

/** `mode_copy` or `mode_default` of the filter, which reads `source_cube` at `face_id`. */
export function cubemapFilterMaterial(isCopy: boolean): THREE.RawShaderMaterial {
  return new THREE.RawShaderMaterial({
    name: isCopy ? 'CubemapCopy' : 'CubemapFilter',
    glslVersion: THREE.GLSL3,
    defines: isCopy ? { MODE_DIRECT_WRITE: '' } : { MAX_SAMPLE_COUNT: COMPATIBILITY_GGX_SAMPLES },
    uniforms: {
      source_cube: { value: null },
      face_id: { value: 0 },
      sample_count: { value: 0 },
      sample_directions_mip: { value: new Float32Array(4 * COMPATIBILITY_GGX_SAMPLES) },
      weight: { value: 1 },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
  });
}
