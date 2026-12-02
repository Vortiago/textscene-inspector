import * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { writeSpatialBindings, type BackBufferTextures } from './spatialBindings.js';
import { transpileSpatial, type TranspiledSpatial } from './transpileSpatial.js';

/** A shader whose uniform `buffer` carries `hint`, read in `fragment()`. */
const readingWith = (hint: string) =>
  `shader_type spatial;\nrender_mode unshaded;\nuniform sampler2D buffer : ${hint};\nvoid fragment() {\n\tALBEDO = texture(buffer, SCREEN_UV).rgb;\n}\n`;

function bind(spatial: TranspiledSpatial, backBuffers?: BackBufferTextures): void {
  writeSpatialBindings(spatial, {
    camera: new THREE.PerspectiveCamera(),
    width: 64,
    height: 32,
    time: 0,
    ambientLight: new THREE.Color(),
    emissiveExposure: 1,
    hasEnvironment: false,
    directionalLights: [],
    ...(backBuffers && { backBuffers }),
  });
}

/** The texture node the uniform `buffer` of `spatial` reads. */
const bufferNodeOf = (spatial: TranspiledSpatial) =>
  (spatial.parameters.get('buffer') as unknown as { value: TextureNode }).value;

const BUFFERS = [
  ['hint_screen_texture', 'color'],
  ['hint_depth_texture', 'depth'],
  ['hint_normal_roughness_texture', 'normalRoughness'],
] as const;

describe('a spatial uniform of a back buffer hint', () => {
  it.each(BUFFERS)('%s reads the %s buffer of the frame', (hint, buffer) => {
    const spatial = transpileSpatial(readingWith(hint));
    const texture = new THREE.Texture();

    bind(spatial, { color: null, depth: null, normalRoughness: null, [buffer]: texture });

    expect(bufferNodeOf(spatial).value).toBe(texture);
  });
});
