import * as THREE from 'three';
import type { Vector2 } from '../../../godot/math/vector';
import { AxisStretchMode } from '../../../godot/scene/gui';
import type { ProgramInjection } from '../../materialProgramInputs';
import { afterInclude, editedProgram } from '../../programEdit/chunkPatch';
import { ninePatchGeometry, type NinePatchInput } from './ninePatchGeometry';

const TILE_VARYINGS = `varying vec2 vPatchPixel;
flat varying vec4 vPatchX;
flat varying vec4 vPatchY;
flat varying vec4 vPatchRegion;
flat varying vec3 vPatchModes;`;

// canvas.glsl:435-467,583-596
const TILE_UV = `${TILE_VARYINGS}
uniform mat3 mapTransform;
uniform bool patchNearest;

float patchAxis(float pixel, vec4 axis, float mode, inout int center) {
  float drawSize = axis.x;
  float pixelSize = axis.y;
  float beginMargin = axis.z;
  float endMargin = axis.w;
  if (pixelSize == 0.0) {
    center++;
    return 0.0;
  }
  float size = 1.0 / pixelSize;
  if (pixel < beginMargin) return pixel * pixelSize;
  if (pixel >= drawSize - endMargin) return (size - (drawSize - pixel)) * pixelSize;
  center++;
  float lengthPx = drawSize - beginMargin - endMargin;
  float period = size - beginMargin - endMargin;
  // GLSL leaves mod(x, 0) undefined.
  if (period == 0.0) return beginMargin * pixelSize;
  if (mode == ${AxisStretchMode.TILE}.0) return (beginMargin + mod(pixel - beginMargin, period)) * pixelSize;
  float ratio = (pixel - beginMargin) / lengthPx;
  if (mode == ${AxisStretchMode.TILE_FIT}.0) {
    float scale = max(1.0, floor(lengthPx / max(period, 0.0000001) + 0.5));
    ratio = mod(ratio * scale, 1.0);
  }
  return (beginMargin + ratio * period) * pixelSize;
}

vec2 ninePatchUv() {
  int center = 0;
  float x = patchAxis(vPatchPixel.x, vPatchX, vPatchModes.x, center);
  float y = patchAxis(vPatchPixel.y, vPatchY, vPatchModes.y, center);
  if (center == 2 && vPatchModes.z == 0.0) discard;
  vec2 source = vec2(x,y) * vPatchRegion.zw + vPatchRegion.xy;
  vec2 mapped = (mapTransform * vec3(source.x, 1.0 - source.y, 1.0)).xy;
  if (patchNearest) {
    float height = float(textureSize(map, 0).y);
    if (fract(mapped.y * height) == 0.0) mapped.y -= 0.5 / height;
  }
  return mapped;
}
#define vMapUv ninePatchUv()`;

const TILED_PATCH: ProgramInjection = {
  cacheKey: 'godot-nine-patch-tile',
  onBeforeCompile(shader) {
    const material = this as THREE.MeshBasicMaterial;
    // A reversed row puts an exact nearest boundary on the opposite texel.
    shader.uniforms.patchNearest = {
      get value() {
        return (
          material.map?.magFilter === THREE.NearestFilter && material.map.minFilter === THREE.NearestFilter
        );
      },
    };
    editedProgram(
      shader,
      {
        vertex: [
          afterInclude(
            '#include <uv_pars_vertex>',
            `attribute vec4 patchX;
attribute vec4 patchY;
attribute vec4 patchRegion;
attribute vec3 patchModes;
${TILE_VARYINGS}`
          ),
          afterInclude(
            '#include <uv_vertex>',
            `vPatchPixel = vec2(uv.x, 1.0 - uv.y) * vec2(patchX.x, patchY.x);
vPatchX = patchX;
vPatchY = patchY;
vPatchRegion = patchRegion;
vPatchModes = patchModes;`
          ),
        ],
        // Share the transformed UV with the canvas lighting and three's colour-space chunks.
        fragment: [afterInclude('#include <map_pars_fragment>', TILE_UV)],
      },
      'tiled nine-patch'
    );
  },
};

interface TexturedTriangles {
  positions: number[];
  uvs: number[];
  indices: number[];
}

function constantAttribute(...values: number[]) {
  return new THREE.Float32BufferAttribute([...values, ...values, ...values, ...values], values.length);
}

/** @canonical The buffers of textured triangles */
export function texturedGeometry({ positions, uvs, indices }: TexturedTriangles): THREE.BufferGeometry {
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    .setIndex(indices);
}

/** @canonical Build native nine-patch buffers and the matching texture sampling program */
export function ninePatchMesh(input: NinePatchInput, offset?: Vector2) {
  const { positions, uvs, indices, tiled } = ninePatchGeometry(input);
  if (positions.length === 0) return null;
  if (offset) {
    for (let i = 0; i < positions.length; i += 3) {
      positions[i]! += offset.x;
      positions[i + 1]! += offset.y;
    }
  }
  const geometry = texturedGeometry({ positions, uvs, indices });
  if (tiled) {
    const { rectSize, regionSize, regionOffset, textureSize, margin, axisH, axisV, drawCenter } = tiled;
    const { x: w, y: h } = regionSize;
    geometry.setAttribute('patchX', constantAttribute(rectSize.x, w ? 1 / w : 0, margin.left, margin.right));
    geometry.setAttribute('patchY', constantAttribute(rectSize.y, h ? 1 / h : 0, margin.top, margin.bottom));
    geometry.setAttribute(
      'patchRegion',
      constantAttribute(
        regionOffset.x / textureSize.x,
        regionOffset.y / textureSize.y,
        w / textureSize.x,
        h / textureSize.y
      )
    );
    geometry.setAttribute('patchModes', constantAttribute(axisH, axisV, Number(drawCenter)));
  }
  return { geometry, injection: tiled ? TILED_PATCH : undefined };
}
