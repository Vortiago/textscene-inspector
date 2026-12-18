import { useMemo } from 'react';
import * as THREE from 'three';
import type { ProgramInjection } from '../materialProgramInputs';
import { afterInclude, editedProgram } from '../programEdit/chunkPatch';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import { LIGHT_POINT } from '../lighting2d/canvasItemLighting';
import {
  LINE_SIDE_ATTRIBUTE,
  rectangularLines,
  rewriteRectangularLines,
  towardAttribute,
} from '../../shaders/canvas/rectangularLines';

const VIEWPORT_UNIFORM = 'godotLineViewport';
const TOWARD_POSITION = towardAttribute('position');

/** Written by `writeLineViewport` before each line draw, which uploads it within the same render. */
const lineViewport: THREE.IUniform<THREE.Vector4> = { value: new THREE.Vector4(0, 0, 1, 1) };

const LINE_POINT_VARYING = 'vGodotLinePoint';

const DECLARATIONS = `attribute vec3 ${TOWARD_POSITION};
attribute float ${LINE_SIDE_ATTRIBUTE};
uniform vec4 ${VIEWPORT_UNIFORM};
varying vec2 ${LINE_POINT_VARYING};`;

// The light buffers hold each pixel centre's light: a linear read at the line's point stands in for its own.
const FRAGMENT_LIGHT_POINT = `varying vec2 ${LINE_POINT_VARYING};
#define ${LIGHT_POINT} ${LINE_POINT_VARYING}
`;

// After every other varying: the fragment reads the attributes of the point on the line, as Vulkan's do.
const EXTRUSION = `vec4 godotToward = projectionMatrix * (modelViewMatrix * vec4(${TOWARD_POSITION}, 1.0));
${LINE_POINT_VARYING} = (gl_Position.xy / gl_Position.w * 0.5 + 0.5) * ${VIEWPORT_UNIFORM}.zw + ${VIEWPORT_UNIFORM}.xy;
vec2 godotPixels = ${VIEWPORT_UNIFORM}.zw;
vec2 godotAlong = (godotToward.xy / godotToward.w - gl_Position.xy / gl_Position.w) * godotPixels;
vec2 godotAcross = vec2(-godotAlong.y, godotAlong.x) / max(length(godotAlong), 1e-6);
gl_Position.xy += godotAcross * ${LINE_SIDE_ATTRIBUTE} / godotPixels * gl_Position.w;`;

/** Moves each corner of a `rectangularLines` quad half a target pixel across its line. */
export const RECTANGULAR_LINES: ProgramInjection = {
  cacheKey: 'godot-rectangular-lines',
  onBeforeCompile(shader) {
    shader.uniforms[VIEWPORT_UNIFORM] = lineViewport;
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
 * Writes the viewport of the target the line draws into.
 * @perFrame
 */
export function writeLineViewport(renderer: THREE.WebGLRenderer): void {
  renderer.getCurrentViewport(lineViewport.value);
}

/** The rectangles of the segments of `lines`, a geometry in three's frame, made once and released with it. */
export function useRectangularLines(lines: THREE.BufferGeometry): THREE.BufferGeometry {
  const quads = useMemo(() => rectangularLines(lines), [lines]);
  useDisposeOnRelease(quads);
  return quads;
}

type DrawHook = (renderer: THREE.WebGLRenderer) => void;

/** The draw hook of line quads over `lines`, which `beforeDraw` may move in place before each draw. */
export class LineDraw {
  private writtenVersion: number;

  constructor(
    private readonly lines: THREE.BufferGeometry,
    private readonly quads: THREE.BufferGeometry,
    private readonly beforeDraw: () => void
  ) {
    this.writtenVersion = positionVersion(lines);
    // Unbounded like the lines: their vertices move after the cull.
    quads.boundingSphere = lines.boundingSphere && lines.boundingSphere.clone();
  }

  /**
   * A kept function, as a draw hook takes it.
   * @perFrame
   */
  readonly draw = (renderer: THREE.WebGLRenderer): void => {
    this.beforeDraw();
    const version = positionVersion(this.lines);
    if (version !== this.writtenVersion) {
      this.writtenVersion = version;
      rewriteRectangularLines(this.lines, this.quads);
    }
    writeLineViewport(renderer);
  };
}

/** @perFrame */
function positionVersion(lines: THREE.BufferGeometry): number {
  const position = lines.getAttribute('position');
  return position instanceof THREE.InterleavedBufferAttribute ? position.data.version : position.version;
}

/** The draw hook of line quads: `writeLineViewport`, after `beforeDraw` and a quad rewrite when it is set. */
export function useLineDraw(
  lines: THREE.BufferGeometry,
  quads: THREE.BufferGeometry,
  beforeDraw: (() => void) | undefined
): DrawHook {
  return useMemo(
    () => (beforeDraw ? new LineDraw(lines, quads, beforeDraw).draw : writeLineViewport),
    [lines, quads, beforeDraw]
  );
}
