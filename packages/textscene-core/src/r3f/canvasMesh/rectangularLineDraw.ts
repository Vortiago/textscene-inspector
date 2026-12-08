import { useMemo } from 'react';
import * as THREE from 'three';
import type { ProgramInjection } from '../materialProgramInputs';
import { afterInclude, editedProgram } from '../shaderPatch/chunkPatch';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import { LIGHT_POINT } from '../lighting2d/canvasItemLighting';
import {
  LINE_SIDE_ATTRIBUTE,
  rectangularLines,
  towardAttribute,
} from '../../shaders/canvas/rectangularLines';
import { targetViewportInto } from '../canvasShader/canvasTransforms';
import type { TargetViewport } from '../../shaders/canvas/canvasBindings';

const VIEWPORT_UNIFORM = 'godotLineViewport';
const SCALE_UNIFORM = 'godotLineScale';
const TOWARD_POSITION = towardAttribute('position');

/** Written by `writeLineViewport` before each line draw, which uploads them within the same render. */
const lineViewport: THREE.IUniform<THREE.Vector4> = { value: new THREE.Vector4(0, 0, 1, 1) };
const lineScale: THREE.IUniform<number> = { value: 1 };

/** Scratch for `writeLineViewport`. */
const godotViewport: TargetViewport = { x: 0, y: 0, width: 0, height: 0, scale: 1 };

const LINE_POINT_VARYING = 'vGodotLinePoint';

const DECLARATIONS = `attribute vec3 ${TOWARD_POSITION};
attribute float ${LINE_SIDE_ATTRIBUTE};
uniform vec4 ${VIEWPORT_UNIFORM};
uniform float ${SCALE_UNIFORM};
varying vec2 ${LINE_POINT_VARYING};`;

// The light buffers hold each pixel centre's light: a linear read at the line's point stands in for its own.
const FRAGMENT_LIGHT_POINT = `varying vec2 ${LINE_POINT_VARYING};
#define ${LIGHT_POINT} ${LINE_POINT_VARYING}
`;

// After every other varying: the fragment reads the attributes of the point on the line, as Vulkan's do.
const EXTRUSION = `vec4 godotToward = projectionMatrix * (modelViewMatrix * vec4(${TOWARD_POSITION}, 1.0));
${LINE_POINT_VARYING} = (gl_Position.xy / gl_Position.w * 0.5 + 0.5) * ${VIEWPORT_UNIFORM}.zw + ${VIEWPORT_UNIFORM}.xy;
vec2 godotPixels = ${VIEWPORT_UNIFORM}.zw / ${SCALE_UNIFORM};
vec2 godotAlong = (godotToward.xy / godotToward.w - gl_Position.xy / gl_Position.w) * godotPixels;
vec2 godotAcross = vec2(-godotAlong.y, godotAlong.x) / max(length(godotAlong), 1e-6);
gl_Position.xy += godotAcross * ${LINE_SIDE_ATTRIBUTE} / godotPixels * gl_Position.w;`;

/** Moves each corner of a `rectangularLines` quad half a pixel of Godot's viewport across its line. */
export const RECTANGULAR_LINES: ProgramInjection = {
  cacheKey: 'godot-rectangular-lines',
  onBeforeCompile(shader) {
    shader.uniforms[VIEWPORT_UNIFORM] = lineViewport;
    shader.uniforms[SCALE_UNIFORM] = lineScale;
    editedProgram(
      shader,
      {
        vertex: [
          afterInclude('#include <common>', DECLARATIONS),
          afterInclude('#include <project_vertex>', EXTRUSION),
        ],
      },
      'rectangular line draw'
    );
    shader.fragmentShader = FRAGMENT_LIGHT_POINT + shader.fragmentShader;
  },
};

/**
 * Writes the viewport of the target the line draws into, and its pixels per pixel of Godot's viewport.
 * @perFrame
 */
export function writeLineViewport(
  renderer: THREE.WebGLRenderer,
  _scene: THREE.Scene,
  camera: THREE.Camera
): void {
  const { z: width, w: height } = renderer.getCurrentViewport(lineViewport.value);
  lineScale.value = targetViewportInto(godotViewport, camera, { width, height })?.scale ?? 1;
}

/** The rectangles of the segments of `lines`, a geometry in three's frame, made once and released with it. */
export function useRectangularLines(lines: THREE.BufferGeometry): THREE.BufferGeometry {
  const quads = useMemo(() => rectangularLines(lines), [lines]);
  useDisposeOnRelease(quads);
  return quads;
}
