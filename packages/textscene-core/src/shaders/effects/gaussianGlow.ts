/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import type { ChainSource } from './effectDispatch.js';

/** The bright pass of the first level, from the environment (`renderer_scene_render_rd.cpp:606`). */
export interface GlowFirstPass {
  readonly luminanceCap: number;
  readonly exposure: number;
  readonly bloom: number;
  readonly hdrBleedThreshold: number;
  readonly hdrBleedScale: number;
  /** The one-texel luminance of an auto exposure, and its scale, or nothing without one. */
  readonly autoExposure?: { readonly luminance: THREE.Texture; readonly scale: number };
}

/** One level of Godot's glow: `CopyEffects::gaussian_glow` (`copy_effects.cpp:812-853`). */
export interface GlowLevel {
  readonly source: ChainSource;
  readonly dest: THREE.WebGLRenderTarget;
  /** The horizontal blur of each row, as big as `dest`: 32-bit, as Godot's shared `temp_cache` is. */
  readonly rows: THREE.WebGLRenderTarget;
  readonly strength: number;
  /** The first level's bright pass, or nothing for a later level. */
  readonly firstPass?: GlowFirstPass;
}

const VERTEX_SHADER = /* glsl */ `
in vec3 position;
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** `copy.glsl:98-105`: a cache pair shares one clamped centre, so past an edge reads alternate two texels. */
const SHARED_GLSL = /* glsl */ `
precision highp float;
precision highp int;
const float kernel[5] = float[5](0.2024, 0.1790, 0.1240, 0.0672, 0.0285);
uniform ivec2 section;
uniform float luminance_cap;
int glow_edge(int texel, int size) {
  return clamp(texel - (texel & 1), 0, max(size - 2, 0)) + (texel & 1);
}
vec3 firefly_weights() {
  return vec3(0.299, 0.587, 0.114) / max(luminance_cap, 6.0);
}
layout(location = 0) out vec4 frag_color;
`;

/** `copy.glsl:99-152`: the cache load and the horizontal pass, one row a fragment. */
const ROWS_SHADER = /* glsl */ `${SHARED_GLSL}
uniform sampler2D source_color;
uniform bool is_drawn;
vec4 cache_entry(int x, int y) {
  vec2 uv = (vec2(glow_edge(x, section.x), y) + 0.5) / vec2(section);
  vec4 color = textureLod(source_color, vec2(uv.x, is_drawn ? 1.0 - uv.y : uv.y), 0.0);
#ifdef FIRST_PASS
  color /= 1.0 + dot(color.rgb, firefly_weights());
#endif
  return color;
}
void main() {
  ivec2 pos = ivec2(gl_FragCoord.xy);
  vec4 color = cache_entry(pos.x, pos.y) * kernel[0];
  for (int tap = 1; tap <= 4; tap++) {
    color += cache_entry(pos.x + tap, pos.y) * kernel[tap];
    color += cache_entry(pos.x - tap, pos.y) * kernel[tap];
  }
  frag_color = color;
}
`;

/** `copy.glsl:163-198`: the vertical pass over the rows, then the glow's strength and bright pass. */
const LEVEL_SHADER = /* glsl */ `${SHARED_GLSL}
uniform sampler2D rows;
uniform float glow_strength;
uniform float glow_exposure;
uniform float glow_bloom;
uniform float glow_hdr_threshold;
uniform float glow_hdr_scale;
uniform sampler2D source_auto_exposure;
uniform float glow_auto_exposure_scale;
vec4 row_at(int x, int y) {
  return texelFetch(rows, ivec2(x, min(glow_edge(y, section.y), section.y - 1)), 0);
}
// Vulkan saturates the step, so a NaN from equal edges is 0 where GLSL leaves it undefined.
float saturated_smoothstep(float low, float high, float x) {
  float ramp = (x - low) / (high - low);
  float saturated = ramp > 0.0 ? min(ramp, 1.0) : 0.0;
  return saturated * saturated * (3.0 - 2.0 * saturated);
}
void main() {
  ivec2 pos = ivec2(gl_FragCoord.xy);
  vec4 color = row_at(pos.x, pos.y) * kernel[0];
  for (int tap = 1; tap <= 4; tap++) {
    color += row_at(pos.x, pos.y + tap) * kernel[tap];
    color += row_at(pos.x, pos.y - tap) * kernel[tap];
  }
#ifdef FIRST_PASS
  color /= 1.0 - dot(color.rgb, firefly_weights());
#endif
  color *= glow_strength;
#ifdef FIRST_PASS
#ifdef GLOW_USE_AUTO_EXPOSURE
  color /= texelFetch(source_auto_exposure, ivec2(0, 0), 0).r / glow_auto_exposure_scale;
#endif
  color *= glow_exposure;
  float luminance = max(color.r, max(color.g, color.b));
  float feedback = max(saturated_smoothstep(glow_hdr_threshold, glow_hdr_threshold + glow_hdr_scale, luminance), glow_bloom);
  color = min(color * feedback, vec4(luminance_cap));
#endif
  frag_color = color;
}
`;

function passMaterial(fragmentShader: string, defines: Record<string, string>): THREE.RawShaderMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    defines,
    uniforms: {
      section: { value: new THREE.Vector2() },
      luminance_cap: { value: 0 },
      source_color: { value: null },
      is_drawn: { value: false },
      rows: { value: null },
      glow_strength: { value: 1 },
      glow_exposure: { value: 1 },
      glow_bloom: { value: 0 },
      glow_hdr_threshold: { value: 1 },
      glow_hdr_scale: { value: 1 },
      source_auto_exposure: { value: null },
      glow_auto_exposure_scale: { value: 1 },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
}

/** Two passes give `copy.glsl`'s sums: emulating its shared memory cost 433 ms a frame on SwiftShader. */
const MATERIALS = {
  rows: passMaterial(ROWS_SHADER, {}),
  firstRows: passMaterial(ROWS_SHADER, { FIRST_PASS: '' }),
  level: passMaterial(LEVEL_SHADER, {}),
  firstLevel: passMaterial(LEVEL_SHADER, { FIRST_PASS: '' }),
  autoExposedFirstLevel: passMaterial(LEVEL_SHADER, { FIRST_PASS: '', GLOW_USE_AUTO_EXPOSURE: '' }),
};

/** Its material is written only by `drawQuad`, before each draw. */
const QUAD = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
QUAD.frustumCulled = false;
const CAMERA = new THREE.Camera();

/**
 * Blurs `level.source` into `level.dest` as `copy.glsl`'s glow mode does.
 * @perFrame
 */
export function drawGlowLevel(gl: THREE.WebGLRenderer, level: GlowLevel): void {
  const firstPass = level.firstPass;
  const rows = firstPass ? MATERIALS.firstRows : MATERIALS.rows;
  setShared(rows, level);
  rows.uniforms.source_color!.value = level.source.texture;
  rows.uniforms.is_drawn!.value = !level.source.isTopFirst;
  drawQuad(gl, rows, level.rows);

  const blurred = firstPass
    ? firstPass.autoExposure
      ? MATERIALS.autoExposedFirstLevel
      : MATERIALS.firstLevel
    : MATERIALS.level;
  setShared(blurred, level);
  setLevelUniforms(blurred, level);
  drawQuad(gl, blurred, level.dest);
}

/** @perFrame */
function setShared(material: THREE.RawShaderMaterial, { dest, firstPass }: GlowLevel): void {
  (material.uniforms.section!.value as THREE.Vector2).set(dest.width, dest.height);
  material.uniforms.luminance_cap!.value = firstPass?.luminanceCap ?? 0;
}

/** @perFrame */
function setLevelUniforms(material: THREE.RawShaderMaterial, { rows, strength, firstPass }: GlowLevel): void {
  const uniforms = material.uniforms;
  uniforms.rows!.value = rows.texture;
  uniforms.glow_strength!.value = strength;
  if (!firstPass) return;
  uniforms.glow_exposure!.value = firstPass.exposure;
  uniforms.glow_bloom!.value = firstPass.bloom;
  uniforms.glow_hdr_threshold!.value = firstPass.hdrBleedThreshold;
  uniforms.glow_hdr_scale!.value = firstPass.hdrBleedScale;
  const autoExposure = firstPass.autoExposure;
  if (!autoExposure) return;
  uniforms.source_auto_exposure!.value = autoExposure.luminance;
  uniforms.glow_auto_exposure_scale!.value = autoExposure.scale;
}

/** @perFrame */
function drawQuad(
  gl: THREE.WebGLRenderer,
  material: THREE.RawShaderMaterial,
  target: THREE.WebGLRenderTarget
): void {
  QUAD.material = material;
  gl.setRenderTarget(target);
  gl.render(QUAD, CAMERA);
}
