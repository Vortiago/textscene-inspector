import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  drawFullScreen,
  FULL_SCREEN_VERTEX,
  fullScreenPass,
  drawPass,
  namedUniformPass,
} from './fullScreenPass';
import { testRenderer } from '../../testing/recordingWebGL';

const FRAGMENT = 'void main() { gl_FragColor = vec4(1.0); }';

describe('fullScreenPass', () => {
  it('builds a pass that overwrites its target with the fragment shader', () => {
    const pass = fullScreenPass('Copy', FRAGMENT, { source: { value: null } });

    expect([pass.name, pass.vertexShader, pass.fragmentShader, pass.blending]).toEqual([
      'Copy',
      FULL_SCREEN_VERTEX,
      FRAGMENT,
      THREE.NoBlending,
    ]);
  });

  it('neither reads nor writes depth, nor tone maps', () => {
    const pass = fullScreenPass('Copy', FRAGMENT, {});

    expect([pass.depthTest, pass.depthWrite, pass.toneMapped]).toEqual([false, false, false]);
  });

  it('hands the fragment shader the target uv as vUv', () => {
    expect(fullScreenPass('Copy', FRAGMENT, {}).vertexShader).toContain('vUv = position.xy + 0.5;');
  });

  it('keeps the uniform objects it is given, so a caller can hold one (edge case)', () => {
    const source = { value: null };

    expect(fullScreenPass('Copy', FRAGMENT, { source }).uniforms['source']).toBe(source);
  });
});

describe('drawFullScreen', () => {
  it('draws the pass into the target', async () => {
    const { renderer } = await testRenderer();
    const pass = fullScreenPass('Copy', FRAGMENT, {});
    const target = new THREE.WebGLRenderTarget(4, 4);
    const targets: (THREE.WebGLRenderTarget | null)[] = [];
    pass.onBeforeRender = (gl) => {
      targets.push(gl.getRenderTarget());
    };

    drawFullScreen(renderer, pass, target);

    expect(targets).toHaveLength(1);
    expect(targets[0]).toBe(target);
  });

  it('draws into the layer and the mip it names', async () => {
    const { renderer } = await testRenderer();
    const target = new THREE.WebGLCubeRenderTarget(4);
    target.texture.mipmaps = [{}, {}, {}] as unknown as THREE.Texture['mipmaps'];

    const pass = fullScreenPass('Copy', FRAGMENT, {});
    const places: number[][] = [];
    pass.onBeforeRender = (gl) => {
      places.push([gl.getActiveCubeFace(), gl.getActiveMipmapLevel()]);
    };

    drawFullScreen(renderer, pass, target, 3, 1);

    expect(places).toEqual([[3, 1]]);
  });

  it('draws each pass with its own material when passes alternate (edge case)', async () => {
    const { renderer } = await testRenderer();
    const first = fullScreenPass('First', FRAGMENT, {});
    const second = fullScreenPass('Second', FRAGMENT, {});
    const target = new THREE.WebGLRenderTarget(4, 4);
    const drawn: THREE.Material[] = [];
    for (const pass of [first, second]) {
      pass.onBeforeRender = () => {
        drawn.push(pass);
      };
    }

    drawFullScreen(renderer, first, target);
    drawFullScreen(renderer, second, target);

    expect(drawn).toEqual([first, second]);
  });

  it('draws each renderer on a quad of its own (edge case)', async () => {
    const drawnQuads = await Promise.all([quadDrawnBy(), quadDrawnBy()]);

    expect(drawnQuads[0]).not.toBe(drawnQuads[1]);
    expect(drawnQuads[0]!.geometry).not.toBe(drawnQuads[1]!.geometry);
  });
});

/**
 * The quad a new renderer draws a pass on. three leaves a dispose listener that closes over the
 * renderer on each drawn geometry and material (r187 `WebGLGeometries.js:62`, `WebGLRenderer.js:2239`),
 * so a quad two renderers share would keep both alive.
 */
async function quadDrawnBy(): Promise<THREE.Mesh> {
  const { renderer } = await testRenderer();
  const pass = fullScreenPass('Copy', FRAGMENT, {});
  const draws: THREE.Mesh[] = [];
  pass.onBeforeRender = (_renderer, _scene, _camera, _geometry, mesh) => {
    draws.push(mesh as THREE.Mesh);
  };
  drawFullScreen(renderer, pass, null);
  expect(draws).toHaveLength(1);
  return draws[0]!;
}

describe('namedUniformPass', () => {
  it('declares each named uniform, empty until a draw sets it', () => {
    const pass = namedUniformPass('Pass', FRAGMENT, ['source', 'size']);

    expect(Object.keys(pass.uniforms)).toEqual(['source', 'size']);
    expect(pass.uniforms.size!.value).toBeNull();
  });
});

describe('drawPass', () => {
  /** The uniform values `pass` held at its draw. */
  function valuesAtDraw(pass: THREE.ShaderMaterial): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    pass.onBeforeRender = () => {
      for (const [name, uniform] of Object.entries(pass.uniforms)) values[name] = uniform.value;
    };
    return values;
  }

  it('draws with each named uniform set', async () => {
    const { renderer } = await testRenderer();
    const pass = namedUniformPass('Pass', FRAGMENT, ['size', 'borderSize']);
    const atDraw = valuesAtDraw(pass);

    drawPass(renderer, pass, { size: 640, borderSize: 0.8 }, new THREE.WebGLRenderTarget(4, 4));

    expect(atDraw).toEqual({ size: 640, borderSize: 0.8 });
  });

  it('refuses a name the pass does not declare (error case)', async () => {
    const { renderer } = await testRenderer();
    const pass = namedUniformPass('Pass', FRAGMENT, ['size']);

    expect(() => drawPass(renderer, pass, { sise: 640 }, new THREE.WebGLRenderTarget(4, 4))).toThrow(
      'expected a uniform of the pass, got sise'
    );
  });

  it('lets go of a texture it set before it refused a name (error case)', async () => {
    const { renderer } = await testRenderer();
    const pass = namedUniformPass('Pass', FRAGMENT, ['source']);

    expect(() =>
      drawPass(renderer, pass, { source: new THREE.Texture(), sise: 640 }, new THREE.WebGLRenderTarget(4, 4))
    ).toThrow('got sise');
    expect(pass.uniforms.source!.value).toBeNull();
  });

  it('lets go of each texture it read after the draw, render targets too, and keeps the rest', async () => {
    const { renderer } = await testRenderer();
    const pass = namedUniformPass('Pass', FRAGMENT, ['source', 'chain', 'size']);
    const values = {
      source: new THREE.Texture(),
      chain: new THREE.WebGLRenderTarget(4, 4).texture,
      size: 640,
    };

    drawPass(renderer, pass, values, new THREE.WebGLRenderTarget(4, 4));

    expect(Object.values(pass.uniforms).map((uniform) => uniform.value)).toEqual([null, null, 640]);
  });
});
