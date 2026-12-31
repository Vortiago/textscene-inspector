import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { PassView } from '../../testing/spatialPass.testkit.js';
import { registerNodesHandler } from './nodeObject.js';
import { transpileSpatial } from '../spatial/transpileSpatial.js';
import { scopeToDraw } from './drawScope.js';
import {
  CASTER_SCOPE,
  castCullOf,
  casterScreenNow,
  casterViewportNow,
  drawShadowCaster,
  drawsInGodotRows,
  setPassCast,
  shadowInputsOf,
  surfaceCasterOf,
  type ShadowCast,
} from './shadowCasters.js';

/** A renderer whose viewport starts at `start` and whose draw and render read the caster viewport. */
function viewportRenderer(start: readonly number[], onDraw = () => {}) {
  const seen: (readonly number[] | null)[] = [];
  const state = { viewport: (_viewport: THREE.Vector4) => {} };
  const renderer = {
    state,
    getContext: () => ({ VIEWPORT: 0x0ba2, getParameter: () => Int32Array.from(start) }),
    getRenderTarget: () => ({ width: 4096, height: 2048 }),
    render: () => seen.push(casterViewportNow()?.toArray() ?? null),
    renderBufferDirect: () => {
      onDraw();
      seen.push(casterViewportNow()?.toArray() ?? null);
    },
  } as unknown as THREE.WebGLRenderer;
  return { renderer, seen, state };
}

function drawCaster(renderer: THREE.WebGLRenderer, camera = new THREE.Camera()): void {
  const caster = new THREE.MeshBasicMaterial();
  const geometry = new THREE.BufferGeometry();
  const group = null as unknown as THREE.GeometryGroup;
  drawShadowCaster(renderer, camera, geometry, caster, new THREE.Mesh(geometry), group);
}

describe('shadowInputsOf', () => {
  it('tracks the shader that draws a deformed surface and ignores shared depth draws', () => {
    const moving = transpileSpatial('shader_type spatial; void vertex(){ VERTEX.x += sin(TIME); }');
    const colour = transpileSpatial('shader_type spatial; void fragment(){ ALBEDO.r = sin(TIME); }');
    expect(shadowInputsOf(moving.material)?.animated).toBe(true);
    expect(shadowInputsOf(colour.material)?.drawsOwnDepth).toBe(false);
  });
});

describe('casterViewportNow', () => {
  it.each(['cube', 'dual paraboloid'])(
    'starts each %s view with fresh words even at the same viewport on the same camera',
    (projection) => {
      const view = new PassView();
      const spatial = view.surface();
      const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 20);
      const viewport = new THREE.Vector4(0, 0, 64, 64);
      const cast: ShadowCast = { atlasColour: 'float', paraboloidSide: 0, usesPancake: false };
      let caster = surfaceCasterOf(spatial.material, cast)!;
      const faces: Uint32Array[] = [];
      const { renderer } = viewportRenderer(viewport.toArray(), () => {
        faces.push(view.draw(spatial, caster).words);
      });
      registerNodesHandler(renderer, view.handler);
      view.render(() => {
        for (const side of [1, -1] as const) {
          if (projection === 'dual paraboloid') {
            caster = surfaceCasterOf(spatial.material, { ...cast, paraboloidSide: side })!;
          } else {
            camera.lookAt(side, 0, 0);
          }
          renderer.state.viewport(viewport);
          drawCaster(renderer, camera);
          drawCaster(renderer, camera);
        }
      });
      expect(faces[1]).toBe(faces[0]);
      expect(faces[3]).toBe(faces[2]);
      expect(faces[2]).not.toEqual(faces[0]);
    }
  );

  it('is the size of the viewport three set before the caster draw', () => {
    const { renderer, seen } = viewportRenderer([0, 0, 4096, 4096]);
    drawCaster(renderer);
    renderer.state.viewport(new THREE.Vector4(2048, 0, 2048, 2048));
    drawCaster(renderer);
    expect(seen).toEqual([
      [4096, 4096],
      [2048, 2048],
    ]);
  });

  it('is null for a render inside a caster draw, which keeps its own after it', () => {
    const { renderer, seen } = viewportRenderer([0, 0, 64, 64], () =>
      renderer.render(new THREE.Scene(), new THREE.Camera())
    );
    scopeToDraw(renderer, CASTER_SCOPE);
    drawCaster(renderer);
    expect(seen).toEqual([null, [64, 64]]);
  });

  it('is null outside a caster draw', () => {
    const { renderer } = viewportRenderer([0, 0, 64, 64]);
    drawCaster(renderer);
    expect(casterViewportNow()).toBeNull();
  });
});

describe('casterScreenNow', () => {
  it('is the size of the render target the caster draw fills, as Godot sizes its screen there', () => {
    const { renderer } = viewportRenderer([0, 0, 64, 64]);
    let screen: number[] | null = null;
    renderer.renderBufferDirect = () => void (screen = casterScreenNow()?.toArray() ?? null);
    drawCaster(renderer);
    expect(screen).toEqual([4096, 2048]);
  });

  it('is null outside a caster draw', () => {
    const { renderer } = viewportRenderer([0, 0, 64, 64]);
    drawCaster(renderer);
    expect(casterScreenNow()).toBeNull();
  });
});

describe('castCullOf', () => {
  const MIRRORED: ShadowCast = { atlasColour: 'bytes', paraboloidSide: -1, usesPancake: false };

  afterEach(() => setPassCast(null));

  it("keeps the material's shadow side, else its side", () => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
    const ownSide = castCullOf(material);
    material.shadowSide = THREE.BackSide;
    expect([ownSide, castCullOf(material)]).toEqual([THREE.FrontSide, THREE.BackSide]);
  });

  it('turns the face over in the pass that mirrors z, and leaves both faces', () => {
    setPassCast(MIRRORED);
    const front = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
    const both = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    expect([castCullOf(front), castCullOf(both)]).toEqual([THREE.BackSide, THREE.DoubleSide]);
  });
});

describe('drawsInGodotRows', () => {
  /** A camera whose clip y is turned, as a render in Godot's rows turns it. */
  function godotRowsCamera(): THREE.Camera {
    const camera = new THREE.PerspectiveCamera();
    camera.projectionMatrix.elements[5] = -camera.projectionMatrix.elements[5]!;
    return camera;
  }

  it("is true for a draw through a camera in Godot's rows", () => {
    expect(drawsInGodotRows(godotRowsCamera())).toBe(true);
  });

  it("reads the light's camera in a caster draw, not the outer render's camera in Godot's rows", () => {
    const { renderer } = viewportRenderer([0, 0, 64, 64]);
    let drawsGodotRows: boolean | null = null;
    renderer.renderBufferDirect = () => void (drawsGodotRows = drawsInGodotRows(godotRowsCamera()));
    drawCaster(renderer);

    expect(drawsGodotRows).toBe(false);
  });
});
