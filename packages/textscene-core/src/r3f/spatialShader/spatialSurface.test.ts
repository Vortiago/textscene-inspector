import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import {
  disposeSpatial,
  drawnMaterialsOf,
  spatialSurfaceOf,
  surfaceAtlasInputs,
  withGodotSurface,
} from './spatialSurface';
import { surfaceShaderOf, type SurfaceShaderSource } from './surfaceShader';
import { DEFAULT_MATERIAL_SHADER } from '../../godot/rendering/materials/defaultMaterial';
import { projectLightProjectorFilter, projectRoughnessLimiter } from '../../parser/projectSettingsParser';
import { godotTextureFilterState } from '../../resources/textures/godotTextureFilter';
import { drawRepeatsThroughSources, RepeatedDraw } from '../../shaders/pipeline/repeats/repeatedDraw';
import { ShadowCastingSetting } from '../../godot/rendering/rendering.js';
import { applyShadowCasting, rangedShadowCastingEffects } from '../shadowCasting.js';
import { SkinnedBounds } from '../sceneCull/skinnedBounds.js';
import { CulledInstance } from '../visibilityRange/culledInstance.js';
import { partsPlacement } from '../visibilityRange/placements.js';
import { setRepeatInstance, type RepeatInstance } from '../../shaders/pipeline/repeats/repeatSources';
import { drawSortDepth, measurePosedInstances } from '../../shaders/pipeline/drawDepth';
import { RepeatView } from '../../shaders/pipeline/repeats/surfaceRepeat';
import { drawPoints } from './pointSurface';
import { setVisualLayers } from '../visualLayers';
import { markTopDownUv } from '../../resources/meshes/topDownUv';
import { specialiseSpatial } from '../../shaders/spatial/spatialBindings';
import { MIN_SAMPLERS } from '../../shaders/template/programLimits.testkit';
import type { TranspiledSpatial } from '../../shaders/spatial/transpileSpatial';
import { GODOT_SHADER_QUALITY } from '../../shaders/spatial/packedSpecialisation';

vi.mock('../directionalShadow/storedDepthRead.js', () => ({
  decideStoredDepthRead: () => 'fetched',
}));

/** A triangle whose first UV set holds `v` at each corner, from the bottom row as the previewer stores it. */
function triangleWithV(...v: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(v.flatMap((y) => [0.25, y])), 2));
  geometry.setAttribute('uv1', new THREE.BufferAttribute(Float32Array.from(v.flatMap((y) => [0.5, y])), 2));
  return geometry;
}

describe('withGodotSurface', () => {
  it("hands the shader's UV the first UV set from the top row, as Godot stores it", () => {
    const geometry = triangleWithV(0, 0.25, 1);
    withGodotSurface(geometry);
    const uv = geometry.getAttribute('uv_attrib');

    expect([0, 1, 2].map((i) => [uv.getX(i), uv.getY(i)])).toEqual([
      [0.25, 1],
      [0.25, 0.75],
      [0.25, 0],
    ]);
  });

  it('hands on a top-down first UV set as it is, as a glTF surface keeps it', () => {
    const geometry = triangleWithV(0, 0.25, 1);
    markTopDownUv(geometry);
    withGodotSurface(geometry);

    expect(geometry.getAttribute('uv_attrib')).toBe(geometry.getAttribute('uv'));
  });

  it('flips a first UV set once, however many passes of the surface attach it', () => {
    const geometry = triangleWithV(0, 0.25, 1);
    withGodotSurface(geometry);
    const first = geometry.getAttribute('uv_attrib');
    withGodotSurface(geometry);

    expect(geometry.getAttribute('uv_attrib')).toBe(first);
    expect(first.getY(0)).toBe(1);
  });

  it('flips the first UV set again when its values change in place, as a sprite frame does', () => {
    const geometry = triangleWithV(0, 0.25, 1);
    withGodotSurface(geometry);
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
    uv.setY(0, 0.5);
    uv.needsUpdate = true;
    withGodotSurface(geometry);

    expect(geometry.getAttribute('uv_attrib').getY(0)).toBe(0.5);
  });

  it('writes the attributes again for a UV set that replaces the first', () => {
    const geometry = triangleWithV(0, 0.25, 1);
    withGodotSurface(geometry);
    geometry.setAttribute('uv', new THREE.BufferAttribute(Float32Array.of(0, 0.75, 0, 0, 0, 0), 2));
    withGodotSurface(geometry);

    expect(geometry.getAttribute('uv_attrib').getY(0)).toBe(0.25);
  });

  it('hands on the second UV set as it is, which the previewer already stores from the top row', () => {
    const geometry = triangleWithV(0, 0.25, 1);
    withGodotSurface(geometry);
    const uv2 = geometry.getAttribute('uv2_attrib');

    expect([0, 1, 2].map((i) => uv2.getY(i))).toEqual([0, 0.25, 1]);
  });
});

describe('drawnMaterialsOf', () => {
  it("lists a surface's material and its next pass, which read the instance's GI (render_forward_clustered.cpp:983-1019)", () => {
    const material = new THREE.MeshBasicMaterial();
    const addedPassMaterial = new THREE.MeshBasicMaterial();
    const spatial = { material, addedPassMaterial } as unknown as TranspiledSpatial;

    expect(drawnMaterialsOf(spatial)).toEqual([material, addedPassMaterial]);
  });

  it('lists the material alone for a surface with no next pass', () => {
    const material = new THREE.MeshBasicMaterial();

    expect(drawnMaterialsOf({ material } as unknown as TranspiledSpatial)).toEqual([material]);
  });
});

// A source of its own: a surface shader warns once, and `surfaceShaderOf` keeps one for each source.
const freshDefaultSource = (): SurfaceShaderSource => ({
  defaultMaterial: {
    code: DEFAULT_MATERIAL_SHADER,
    file: 'the default 3D material',
    parameters: {},
    textures: {},
  },
});

describe('spatialSurfaceOf', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('warns of the features that the fit of its program drops', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const surface = spatialSurfaceOf({} as THREE.WebGLRenderer, surfaceShaderOf(freshDefaultSource()), {
      roughnessLimiter: projectRoughnessLimiter(null),
      quality: GODOT_SHADER_QUALITY,
      projectorFilter: godotTextureFilterState(projectLightProjectorFilter(null)),
    });
    if (!('spatial' in surface)) throw new Error(surface.refusal);
    specialiseSpatial(surface.spatial, {
      drawsDirectionalSoftShadows: true,
      holdsReflectionProbes: false,
      directionalLights: [],
    });

    surface.spatial.material.onOverTextureUnits?.(MIN_SAMPLERS + 1, MIN_SAMPLERS, () => MIN_SAMPLERS);
    disposeSpatial(surface.spatial);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('without directional soft shadows:'));
  });
});

describe('surfaceAtlasInputs', () => {
  /** What `read` gives of the members while a run of boxes at `places` draws, as three keys its program. */
  function readWhileDrawing<T>(places: number[], read: (members: THREE.Mesh[]) => T): T {
    const geometry = new THREE.BoxGeometry();
    const members = places.map((x) => {
      const mesh = new THREE.Mesh(geometry);
      mesh.position.x = x;
      mesh.updateMatrixWorld();
      return mesh;
    });
    const run = new RepeatedDraw(geometry);
    run.start(members[0]!, 0);
    for (const member of members.slice(1)) run.add(member);
    let seen!: T;
    const renderer = {
      renderBufferDirect: () => void (seen = read(members)),
    } as unknown as THREE.WebGLRenderer;
    drawRepeatsThroughSources(renderer);
    renderer.renderBufferDirect(null!, null!, run.geometry, null!, members[0]!, null!);
    return seen;
  }

  it("bounds a repeated draw by every member's box", () => {
    const box = readWhileDrawing([0, 10], ([first]) => surfaceAtlasInputs.bounds(first!)!.clone());

    expect([box.min.x, box.max.x]).toEqual([-0.5, 10.5]);
  });

  /** A unit box drawn by an instance that covers `instanceBox`. */
  function drawnByInstance(instanceBox: THREE.Box3): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry());
    mesh.onBeforeRender = () => {};
    setRepeatInstance(mesh.onBeforeRender, {
      isDrawn: () => true,
      lodIndex: () => 0,
      worldBox: (target) => void target.copy(instanceBox),
    });
    return mesh;
  }

  it('bounds a draw by its whole instance, which can draw more than one surface', () => {
    const instanceBox = new THREE.Box3(new THREE.Vector3(-3, 0, -1), new THREE.Vector3(5, 2, 1));

    expect(surfaceAtlasInputs.bounds(drawnByInstance(instanceBox))).toEqual(instanceBox);
  });

  /** A triangle whose one bone shifts its unit box by 7 along x. */
  function posedMesh(instance?: Partial<RepeatInstance>): THREE.SkinnedMesh {
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.5, -0.5, -0.5),
      new THREE.Vector3(0.5, -0.5, 0.5),
      new THREE.Vector3(0.5, 0.5, -0.5),
    ]);
    const vertices = geometry.getAttribute('position').count;
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(vertices * 4), 4));
    const weights = Float32Array.from({ length: vertices * 4 }, (_, lane) => Number(lane % 4 === 0));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    const mesh = new THREE.SkinnedMesh(geometry);
    if (instance) {
      mesh.onBeforeRender = () => {};
      setRepeatInstance(mesh.onBeforeRender, {
        isDrawn: () => true,
        lodIndex: () => 0,
        worldBox: (target) => void target.set(new THREE.Vector3(), new THREE.Vector3()),
        ...instance,
      });
    }
    const bone = new THREE.Bone();
    bone.matrixWorld.makeTranslation(7, 0, 0);
    mesh.bind(new THREE.Skeleton([bone], [new THREE.Matrix4()]), new THREE.Matrix4());
    mesh.skeleton.update();
    return mesh;
  }

  it('bounds a skinned draw by its pose, which its instance does not follow', () => {
    const box = surfaceAtlasInputs.bounds(posedMesh({}))!;

    expect([box.min.x, box.max.x]).toEqual([6.5, 7.5]);
  });

  it('bounds a skinned draw by the pose of every skinned surface of its instance', () => {
    const drawnSurfaces: THREE.Object3D[] = [];
    const [drawn, sibling] = [posedMesh({ drawnSurfaces: () => drawnSurfaces }), posedMesh()];
    sibling.onBeforeRender = drawn.onBeforeRender;
    sibling.skeleton.bones[0]!.matrixWorld.makeTranslation(-7, 0, 0);
    sibling.skeleton.update();
    drawnSurfaces.push(drawn, sibling);
    measurePosedInstances({ opaque: [{ object: drawn }], transparent: [], transmissive: [] });
    const box = surfaceAtlasInputs.bounds(drawn)!;

    expect([box.min.x, box.max.x]).toEqual([-7.5, 7.5]);
  });

  it('lets the instance change the box of the pose, as custom_aabb does', () => {
    const custom = new THREE.Box3(new THREE.Vector3(-9, -9, -9), new THREE.Vector3(9, 9, 9));
    const mesh = posedMesh({ boundPose: (target) => void target.copy(custom) });

    expect(surfaceAtlasInputs.bounds(mesh)).toEqual(custom);
  });

  function placedSkin() {
    const mesh = posedMesh();
    const instance = new CulledInstance();
    const node = new THREE.Group();
    const placement: { current: THREE.Group | null } = { current: node };
    const skin = new SkinnedBounds(mesh.geometry, mesh.skeleton, 1);
    instance.placement = partsPlacement(placement, [mesh.geometry], skin);
    applyShadowCasting(mesh, rangedShadowCastingEffects(ShadowCastingSetting.ON, instance));
    return { mesh, instance, node, placement };
  }

  it('bounds the draw by its pose before its node mounts', () => {
    const { mesh, placement, instance } = placedSkin();
    placement.current = null;
    instance.extraCullMargin = 1;
    const box = surfaceAtlasInputs.bounds(mesh)!;

    expect([box.min.x, box.max.x]).toEqual([6.5, 7.5]);
  });

  it('takes custom_aabb instead of the pose and follows the latest bone after clearing it', () => {
    const { mesh, instance } = placedSkin();
    instance.customAabb = { position: { x: -9, y: -9, z: -9 }, size: { x: 18, y: 18, z: 18 } };
    const custom = new THREE.Box3(new THREE.Vector3(-9, -9, -9), new THREE.Vector3(9, 9, 9));
    expect(surfaceAtlasInputs.bounds(mesh)).toEqual(custom);

    mesh.skeleton.bones[0]!.matrixWorld.makeTranslation(-2, 0, 0);
    mesh.skeleton.update();
    instance.customAabb = null;
    const box = surfaceAtlasInputs.bounds(mesh)!;
    expect([box.min.x, box.max.x]).toEqual([-2.5, -1.5]);
  });

  it('sorts a skin by the same custom box as lamp pairing and follows edits to its pose and sorting', () => {
    const { mesh, instance, node } = placedSkin();
    const view = new RepeatView();
    const depth = () => {
      measurePosedInstances({ opaque: [], transparent: [{ object: mesh }], transmissive: [] });
      return drawSortDepth(mesh, mesh.geometry, view);
    };
    node.matrixWorld.makeTranslation(2, 0, 0);
    instance.customAabb = { position: { x: 1, y: -1, z: -1 }, size: { x: 2, y: 2, z: 2 } };
    expect(depth()).toBeCloseTo(4);
    expect(surfaceAtlasInputs.bounds(mesh)!.getCenter(new THREE.Vector3()).x).toBeCloseTo(4);
    instance.customAabb = null;
    expect(depth()).toBeCloseTo(9);
    mesh.skeleton.bones[0]!.matrixWorld.makeTranslation(3, 0, 0);
    mesh.skeleton.update();
    expect(depth()).toBeCloseTo(5);
    instance.sorting = { usesAabbCenter: false, offset: 0.5 };
    expect(depth()).toBeCloseTo(1.5);
  });

  it('grows the posed box by the margin in node space before it pairs with lamps', () => {
    const { mesh, instance, node } = placedSkin();
    node.matrixWorld.makeScale(3, 2, 1).setPosition(9, 0, 0);
    instance.extraCullMargin = 1;
    const box = surfaceAtlasInputs.bounds(mesh)!;
    expect(box.min.toArray()).toEqual([25.5, -3, -1.5]);
    expect(box.max.toArray()).toEqual([34.5, 3, 1.5]);
  });

  it('pairs both parts by their shared box when only one follows the bone', () => {
    const { mesh, instance, node } = placedSkin();
    const rigid = new THREE.Mesh(new THREE.BoxGeometry());
    const parts = [mesh, rigid].map(({ geometry }, i) => ({
      geometry,
      surfaceIndices: [i],
      materials: [undefined],
    }));
    instance.placement = partsPlacement(
      { current: node },
      [mesh.geometry, rigid.geometry],
      new SkinnedBounds(parts, mesh.skeleton, 1)
    );
    applyShadowCasting(rigid, rangedShadowCastingEffects(ShadowCastingSetting.ON, instance));
    for (const draw of [mesh, rigid]) {
      const box = surfaceAtlasInputs.bounds(draw)!;
      expect([box.min.x, box.max.x]).toEqual([-0.5, 7.5]);
    }
    mesh.skeleton.bones[0]!.matrixWorld.makeTranslation(-3, 0, 0);
    mesh.skeleton.update();
    for (const draw of [mesh, rigid]) {
      const box = surfaceAtlasInputs.bounds(draw)!;
      expect([box.min.x, box.max.x]).toEqual([-3.5, 0.5]);
    }
  });

  it('bounds the emulated points of a skinned host by the pose of the host', () => {
    const host = posedMesh();
    drawPoints(host, null, new THREE.MeshBasicMaterial(), 'emulated', new THREE.Scene(), () => true);
    const box = surfaceAtlasInputs.bounds(host.children[0]!)!;

    expect([box.min.x, box.max.x]).toEqual([6.5, 7.5]);
  });

  it('bounds a draw by its own geometry while its instance has no box', () => {
    const box = surfaceAtlasInputs.bounds(drawnByInstance(new THREE.Box3()))!;

    expect([box.min.x, box.max.x]).toEqual([-0.5, 0.5]);
  });

  it("gives a repeated draw every member's layers", () => {
    const layers = readWhileDrawing([0, 10], ([first, second]) => {
      setVisualLayers(first!, 1);
      setVisualLayers(second!, 4);
      return surfaceAtlasInputs.layers(first!);
    });

    expect(layers).toBe(5);
  });
});
