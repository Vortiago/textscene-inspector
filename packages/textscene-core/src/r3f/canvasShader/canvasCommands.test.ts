import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { withGodotAttributes } from '../../shaders/spatial/meshAttributes';
import { canvasInstances, type CanvasInstances } from '../../shaders/canvas/canvasMultiMesh';
import { mutableCanvasRect } from '../../shaders/canvas/canvasRect';
import { emulatedPointGeometry } from '../../shaders/template/emulatedPoints';
import {
  VERTEX_STAGE_BONES_ATTRIBUTE,
  VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
} from '../../shaders/spatial/meshAttributes';
import { canvasSurfaceGeometry } from '../canvasMesh/canvasSurface';
import { canvasMeshGeometry } from '../meshes/canvasMeshGeometry';
import {
  atlasRectRegion,
  boundByItem,
  meshCommands,
  multiMeshCommands,
  instancedCommands,
  sameCommandLayout,
  surfaceCommands,
  writeRectRun,
  type CanvasShaderCommand,
} from './canvasCommands';

/** A 16 by 8 cell at (32, 16) of its atlas, with a 2 px margin left and top around a 14 by 6 region. */
const CELL = {
  sheetSize: { width: 64, height: 64 },
  cell: { x: 32, y: 16, w: 16, h: 8 },
  region: { x: 2, y: 2, w: 14, h: 6 },
  filterClip: true,
};

describe('atlasRectRegion', () => {
  it('reads the cell in the atlas, and draws only the region past the margin', () => {
    const region = {
      rect: { x: -8, y: -4, w: 16, h: 8 },
      source: { x: 0, y: 0, w: 16, h: 8 },
      clipUv: false,
    };

    expect(atlasRectRegion(region, CELL)).toEqual({
      rect: { x: -6, y: -2, w: 14, h: 6 },
      source: { x: 34, y: 18, w: 14, h: 6 },
      clipUv: true,
    });
  });

  it('keeps the margin on the far side of a flipped rect', () => {
    const region = {
      rect: { x: 8, y: -4, w: -16, h: 8 },
      source: { x: 0, y: 0, w: 16, h: 8 },
      clipUv: false,
    };

    expect(atlasRectRegion(region, CELL)?.rect).toEqual({ x: 8, y: -2, w: -14, h: 6 });
  });

  it('scales with the rect, as a magnified sprite does', () => {
    const region = { rect: { x: 0, y: 0, w: 32, h: 16 }, source: { x: 4, y: 0, w: 8, h: 8 }, clipUv: false };

    expect(atlasRectRegion(region, CELL)).toMatchObject({
      rect: { x: 0, y: 4, w: 32, h: 12 },
      source: { x: 36, y: 18, w: 8, h: 6 },
    });
  });

  it('draws nothing for a source wholly in the margin', () => {
    const region = { rect: { x: 0, y: 0, w: 2, h: 2 }, source: { x: 0, y: 0, w: 2, h: 2 }, clipUv: false };

    expect(atlasRectRegion(region, CELL)).toBeNull();
  });

  it.each([
    [0, 1],
    [1, 0],
  ])('rejects a %i × %i request inside the cell before scaling', (w, h) => {
    const source = { x: 4, y: 4, w, h };
    expect(atlasRectRegion({ rect: CELL.cell, source, clipUv: false }, CELL)).toBeNull();
  });
});

/** A triangle in Godot's frame, as a drawer hands it to `canvasSurfaceGeometry`. */
const TRIANGLE = {
  positions: Float32Array.from([0, 0, 8, 0, 0, 4]),
  uvs: [0, 0, 1, 0, 0, 0.25],
  colors: Float32Array.from([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0.5]),
  indices: [0, 1, 2],
};

describe('surfaceCommands', () => {
  it("reads a surface's vertices back in Godot's frame: y down, and v down from the top", () => {
    const [command] = surfaceCommands([{ geometry: canvasSurfaceGeometry(TRIANGLE) }])!;

    expect(command).toEqual({
      kind: 'mesh',
      arrays: {
        primitive: 'triangles',
        indices: [0, 1, 2],
        points: [
          { x: 0, y: 0 },
          { x: 8, y: 0 },
          { x: 0, y: 4 },
        ],
        colors: [
          { r: 1, g: 0, b: 0, a: 1 },
          { r: 0, g: 1, b: 0, a: 1 },
          { r: 0, g: 0, b: 1, a: 0.5 },
        ],
        uvs: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 0, y: 0.25 },
        ],
      },
    });
  });

  it('gives the array colour as the one colour of every vertex', () => {
    const geometry = canvasSurfaceGeometry({ positions: TRIANGLE.positions, indices: [0, 1, 2] });
    const arrayColor = { r: 0.5, g: 0.25, b: 1, a: 1 };

    const [command] = surfaceCommands([{ geometry, arrayColor }])!;

    expect(command?.kind === 'mesh' && [command.arrays.colors, command.arrays.uvs]).toEqual([
      [arrayColor],
      [],
    ]);
  });

  it('draws a points surface as points', () => {
    const geometry = canvasSurfaceGeometry({ positions: TRIANGLE.positions });
    geometry.userData.godotPrimitive = 'points';

    const [command] = surfaceCommands([{ geometry }])!;

    expect(command?.kind === 'mesh' && command.arrays.primitive).toBe('points');
  });

  it('hands the object that draws a surface to its receiver, which a skin deforms', () => {
    const meshRef = () => {};
    const [command] = surfaceCommands([{ geometry: canvasSurfaceGeometry(TRIANGLE), meshRef }]);

    expect(command?.kind === 'mesh' && command.meshRef).toBe(meshRef);
  });

  it("draws an untextured surface with Godot's white texture, not the item's", () => {
    const [command] = surfaceCommands([{ geometry: canvasSurfaceGeometry(TRIANGLE), isUntextured: true }]);

    expect(command?.kind === 'mesh' && command.isUntextured).toBe(true);
  });

  it('places a surface by no transform when it has no placement', () => {
    const [command] = surfaceCommands([{ geometry: canvasSurfaceGeometry(TRIANGLE) }]);

    expect(command).not.toHaveProperty('transform');
  });

  type Triple = [number, number, number];

  it.each([
    ['a position', { position: [3, -5, 0] as Triple }, { a: 1, b: 0, c: 0, d: 1, tx: 3, ty: 5 }],
    ['a scale', { scale: [-1, 2, 1] as Triple }, { a: -1, b: 0, c: 0, d: 2, tx: 0, ty: 0 }],
    [
      'a matrix',
      { matrix: new THREE.Matrix4().makeTranslation(4, 6, 0) },
      { a: 1, b: 0, c: 0, d: 1, tx: 4, ty: -6 },
    ],
  ])("places a surface placed by %s at its transform in Godot's frame", (_, placement, transform) => {
    const [command] = surfaceCommands([{ geometry: canvasSurfaceGeometry(TRIANGLE), ...placement }]);

    expect(command?.kind === 'mesh' && roundedTransform(command.transform)).toEqual(transform);
  });
});

/** A transform with -0 read as 0, as a placement's flip of y writes it. */
function roundedTransform(transform: object | undefined) {
  return (
    transform &&
    Object.fromEntries(Object.entries(transform).map(([key, value]) => [key, (value as number) + 0]))
  );
}

describe('multiMeshCommands', () => {
  const INSTANCE = {
    transform: new Float32Array([1, 0, 0, 7, 0, 1, 0, 9]),
    color: new Float32Array([1, 0.5, 0.25, 1]),
    customData: null,
  };

  it('gives a multimesh command for each surface, every one with all the instances', () => {
    const geometries = [canvasSurfaceGeometry(TRIANGLE), canvasSurfaceGeometry(TRIANGLE)];
    const commands = multiMeshCommands(geometries, [INSTANCE, INSTANCE]);

    expect(commands.map((command) => command.kind === 'multimesh' && command.instances.count)).toEqual([
      2, 2,
    ]);
  });

  it('gives no command for no instance, as a batch of no instance draws nothing', () => {
    expect(multiMeshCommands([canvasSurfaceGeometry(TRIANGLE)], [])).toEqual([]);
  });

  it("reads the mesh's vertices as meshCommands reads them", () => {
    const geometry = canvasSurfaceGeometry(TRIANGLE);
    const [multi] = multiMeshCommands([geometry], [INSTANCE]);
    const [mesh] = meshCommands([geometry]);

    expect(multi?.kind === 'multimesh' && multi.arrays).toEqual(mesh?.kind === 'mesh' && mesh.arrays);
  });

  it('carries the transform it is given', () => {
    const transform = { a: 1, b: 0, c: 0, d: 1, tx: -3, ty: -4 };
    const [command] = multiMeshCommands([canvasSurfaceGeometry(TRIANGLE)], [INSTANCE], transform);

    expect(command?.kind === 'multimesh' && command.transform).toBe(transform);
  });
});

describe('instancedCommands', () => {
  /** Instances of `count` particles, `trailSize` rows each. */
  const instances = (count: number, trailSize: number): CanvasInstances => ({
    count,
    words: new Uint32Array(count * trailSize * 16),
    usesColors: true,
    usesCustomData: true,
    trailSize,
  });

  it('draws the instances it is given, a command a geometry', () => {
    const drawn = instances(2, 2);
    const [command] = instancedCommands([canvasSurfaceGeometry(TRIANGLE)], drawn);

    expect(command?.kind === 'multimesh' && command.instances).toBe(drawn);
  });

  it('reads the bones and weights a trail ribbon binds its rows with', () => {
    const geometry = canvasSurfaceGeometry(TRIANGLE);
    geometry.setAttribute(
      VERTEX_STAGE_BONES_ATTRIBUTE,
      new THREE.Uint16BufferAttribute([0, 1, 0, 0, 1, 2, 0, 0, 2, 2, 0, 0], 4)
    );
    geometry.setAttribute(
      VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
      new THREE.Float32BufferAttribute([1, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0], 4)
    );
    const [command] = instancedCommands([geometry], instances(1, 3));

    expect(command?.kind === 'multimesh' && [...command.arrays.skin!.bones]).toEqual([
      0, 1, 0, 0, 1, 2, 0, 0, 2, 2, 0, 0,
    ]);
  });

  it('gives no command for no particle', () => {
    expect(instancedCommands([canvasSurfaceGeometry(TRIANGLE)], instances(0, 1))).toEqual([]);
  });
});

describe('meshCommands', () => {
  it("reads a mesh's own vertices as the canvas surface of the mesh gives them", () => {
    const mesh = canvasMeshGeometry(canvasSurfaceGeometry(TRIANGLE));

    expect(meshCommands([mesh])).toEqual(surfaceCommands([{ geometry: canvasMeshGeometry(mesh) }]));
  });

  it("reads the mesh's CUSTOM0 and CUSTOM1 arrays, which the canvas template reads", () => {
    const geometry = canvasSurfaceGeometry(TRIANGLE);
    const custom1 = new Float32Array(12).fill(0.25);
    geometry.setAttribute('custom1', new THREE.BufferAttribute(custom1, 4));
    const [command] = meshCommands([geometry]);

    expect(command?.kind === 'mesh' && command.arrays.customs).toEqual([undefined, custom1]);
  });

  it('gives a mesh with no custom array no customs', () => {
    const [command] = meshCommands([canvasSurfaceGeometry(TRIANGLE)]);

    expect(command?.kind === 'mesh' && 'customs' in command.arrays).toBe(false);
  });
});

describe('sameCommandLayout', () => {
  const rect = (x: number): CanvasShaderCommand => ({
    kind: 'rect',
    region: { rect: { x, y: 0, w: 1, h: 1 }, source: { x: 0, y: 0, w: 1, h: 1 }, clipUv: false },
    modulate: { r: 1, g: 1, b: 1, a: 1 },
  });
  const mesh = () =>
    surfaceCommands([{ geometry: canvasSurfaceGeometry(TRIANGLE) }])![0] as Extract<
      CanvasShaderCommand,
      { kind: 'mesh' }
    >;

  it('holds two lists of rects in the same places alike, whatever their regions', () => {
    expect(sameCommandLayout([rect(0)], [rect(4)])).toBe(true);
  });

  it('tells a list with another count of commands apart', () => {
    expect(sameCommandLayout([rect(0)], [rect(0), rect(1)])).toBe(false);
  });

  it('tells a mesh of other arrays apart', () => {
    expect(sameCommandLayout([mesh()], [mesh()])).toBe(false);
  });

  const multimesh = (command: CanvasShaderCommand, count: number): CanvasShaderCommand =>
    command.kind === 'rect'
      ? command
      : {
          kind: 'multimesh',
          arrays: command.arrays,
          instances: { count, words: new Uint32Array(count * 8), usesColors: false, usesCustomData: false },
        };

  it('holds two multimeshes of the same arrays and count alike, whatever their instances hold', () => {
    const shared = mesh();

    expect(sameCommandLayout([multimesh(shared, 2)], [multimesh(shared, 2)])).toBe(true);
  });

  it('tells a multimesh of another instance count apart', () => {
    const shared = mesh();

    expect(sameCommandLayout([multimesh(shared, 2)], [multimesh(shared, 3)])).toBe(false);
  });

  it('tells a multimesh from a mesh of the same arrays apart', () => {
    const shared = mesh();

    expect(sameCommandLayout([shared], [multimesh(shared, 1)])).toBe(false);
  });

  it('tells a mesh of the same arrays at another place apart', () => {
    const shared = mesh();
    const moved = { ...shared, transform: { a: 1, b: 0, c: 0, d: 1, tx: 5, ty: 0 } };

    expect(sameCommandLayout([shared], [moved])).toBe(false);
  });

  it('tells a mesh of the same arrays with another receiver apart', () => {
    const shared = mesh();

    expect(sameCommandLayout([shared], [{ ...shared, meshRef: () => undefined }])).toBe(false);
  });

  it('tells a mesh of the same arrays that binds the white texture apart', () => {
    const shared = mesh();

    expect(sameCommandLayout([shared], [{ ...shared, isUntextured: true }])).toBe(false);
  });
});

describe('boundByItem', () => {
  /** A surface with a box of its own, and the emulated points that share it. */
  function pointsOverSurface() {
    const source = withGodotAttributes(new THREE.BoxGeometry(2, 2, 2));
    source.computeBoundingBox();
    return { source, emulated: emulatedPointGeometry(source) };
  }

  it("bounds emulated points by the item rect and leaves their source's box as it was", () => {
    const { source, emulated } = pointsOverSurface();
    boundByItem(new THREE.Mesh(emulated), [meshCommands([canvasSurfaceGeometry(TRIANGLE)])[0]!]);

    expect([emulated.boundingBox!.max.x, source.boundingBox!.max.x]).toEqual([8, 1]);
  });
});

const rectCommand = (rect: { x: number; y: number; w: number; h: number }, transpose = false) =>
  ({
    kind: 'rect',
    region: { rect, source: { x: 0, y: 0, w: 4, h: 4 }, clipUv: false, transpose },
    modulate: { r: 1, g: 1, b: 1, a: 1 },
  }) satisfies CanvasShaderCommand;

describe('writeRectRun', () => {
  function geometry() {
    const item = new THREE.Mesh(new THREE.BufferGeometry());
    boundByItem(item, []);
    return item.geometry;
  }

  const first = rectCommand({ x: 0, y: 0, w: 8, h: 4 });

  it('excludes a fully clipped animation from both initial and rewritten bounds', () => {
    const object = new THREE.Mesh(new THREE.BufferGeometry());
    const clipped = { ...rectCommand({ x: 99, y: 90, w: 0, h: 0 }), sliceBounds: null };
    const visible = { ...first, sliceBounds: { x: 2, y: 3, w: 12, h: 8 } };
    const commands = [visible, clipped];
    boundByItem(object, commands);
    const box = object.geometry.boundingBox!.clone();
    expect(box.min.toArray()).toEqual([2, -11, 0]);
    expect(box.max.toArray()).toEqual([14, -3, 0]);
    writeRectRun(object.geometry, commands.map(mutableCanvasRect), commands, 0);
    expect(object.geometry.boundingBox).toEqual(box);
  });

  it('updates a run starting after another batch and drops its previous bounds', () => {
    const target = geometry();
    const regions = [mutableCanvasRect()];
    const moved = rectCommand({ x: 12, y: 2, w: -8, h: 6 }, true);
    writeRectRun(target, regions, [first], 0);
    writeRectRun(target, regions, [first, moved], 1);

    expect(regions[0]!.rect).toEqual({ x: 12, y: 2, w: 6, h: 8 });
    expect(target.boundingBox!.min.toArray()).toEqual([12, -10, 0]);
    expect(target.boundingBox!.max.toArray()).toEqual([18, -2, 0]);
    expect(target.boundingSphere!.center.toArray()).toEqual([15, -6, 0]);
    expect(target.boundingSphere!.radius).toBe(5);
  });

  it('bounds a run of fractional tiles without expanding a point for each corner', () => {
    const target = geometry();
    const box = target.boundingBox!;
    const expand = vi.spyOn(box, 'expandByPoint');
    const commands = [
      rectCommand({ x: 2.25, y: 4.5, w: -3, h: 1.5 }, true),
      rectCommand({ x: -3.25, y: -2.5, w: 2.5, h: -4 }),
      rectCommand({ x: 1.5, y: 0, w: 0, h: 0 }),
    ];

    writeRectRun(target, commands.map(mutableCanvasRect), commands, 0);

    expect(target.boundingBox).toBe(box);
    expect(box.min.toArray()).toEqual([-3.25, -7.5, 0]);
    expect(box.max.toArray()).toEqual([3.75, 2.5, 0]);
    expect(target.boundingSphere!.center.toArray()).toEqual([0.25, -2.5, 0]);
    expect(expand).not.toHaveBeenCalled();
  });

  it('preserves the signs of coincident corners and clears both bounds for an empty run', () => {
    const target = geometry();
    const point = rectCommand({ x: -0, y: -0, w: 0, h: 0 });
    writeRectRun(target, [mutableCanvasRect()], [point], 0);

    expect(target.boundingBox!.min.toArray()).toEqual([-0, -0, 0]);
    expect(target.boundingBox!.max.toArray()).toEqual([0, 0, 0]);
    expect(target.boundingSphere!.radius).toBe(0);

    writeRectRun(target, [], [], 0);
    expect(target.boundingBox!.isEmpty()).toBe(true);
    expect(target.boundingSphere!.isEmpty()).toBe(true);
  });

  it('names the absolute command index and the kind that replaced the rect (error case)', () => {
    const mesh = meshCommands([canvasSurfaceGeometry(TRIANGLE)])[0]!;
    const regions = [mutableCanvasRect(), mutableCanvasRect()];
    expect(() => writeRectRun(geometry(), regions, [first, first, mesh], 1)).toThrow(
      'expected a rect at command 2 of the batch layout, got mesh'
    );
  });

  it('names a missing command when the list shrinks (edge case)', () => {
    expect(() => writeRectRun(geometry(), [mutableCanvasRect()], [first], 1)).toThrow(
      'expected a rect at command 1 of the batch layout, got no command'
    );
  });
});

describe('the item rect of one command', () => {
  function boxOf(command: CanvasShaderCommand): THREE.Box3 {
    const object = new THREE.Mesh(new THREE.BufferGeometry());
    boundByItem(object, [command]);
    return object.geometry.boundingBox!;
  }
  const corners = (min: [number, number], max: [number, number]) =>
    new THREE.Box3(new THREE.Vector3(...min, 0), new THREE.Vector3(...max, 0));

  it('takes a flipped rect at its own position with its size made positive, with y negated', () => {
    expect(boxOf(rectCommand({ x: 8, y: 6, w: -16, h: -4 }))).toEqual(corners([8, -10], [24, -6]));
  });

  it('takes a transposed rect with its width and height swapped', () => {
    expect(boxOf(rectCommand({ x: 8, y: 6, w: 16, h: 4 }, true))).toEqual(corners([8, -22], [12, -6]));
  });

  it("takes a mesh's points, which Godot bounds as the surface's AABB", () => {
    const mesh: CanvasShaderCommand = {
      kind: 'mesh',
      arrays: {
        primitive: 'triangles',
        points: [
          { x: -3, y: 2 },
          { x: 5, y: -7 },
          { x: 1, y: 4 },
        ],
        colors: [],
        uvs: [],
      },
    };

    expect(boxOf(mesh)).toEqual(corners([-3, -4], [5, 7]));
  });

  it('leaves the box empty for a mesh of no points', () => {
    const empty: CanvasShaderCommand = {
      kind: 'mesh',
      arrays: { primitive: 'triangles', points: [], colors: [], uvs: [] },
    };

    expect(boxOf(empty).isEmpty()).toBe(true);
  });

  const SQUARE = {
    primitive: 'triangles' as const,
    points: [
      { x: 0, y: 0 },
      { x: 2, y: 2 },
    ],
    colors: [],
    uvs: [],
  };

  it("places a mesh's points by its command transform", () => {
    const moved: CanvasShaderCommand = {
      kind: 'mesh',
      arrays: SQUARE,
      transform: { a: 1, b: 0, c: 0, d: 1, tx: 10, ty: 20 },
    };

    expect(boxOf(moved)).toEqual(corners([10, -22], [12, -20]));
  });

  it("takes a multimesh's mesh rect at every instance, then at the command transform", () => {
    const instance = (tx: number, ty: number) => ({
      transform: new Float32Array([1, 0, 0, tx, 0, 1, 0, ty]),
      color: null,
      customData: null,
    });
    const scaled: CanvasShaderCommand = {
      kind: 'multimesh',
      arrays: SQUARE,
      instances: canvasInstances([instance(0, 0), instance(100, 50)]),
      transform: { a: 2, b: 0, c: 0, d: 2, tx: 1, ty: 0 },
    };

    expect(boxOf(scaled)).toEqual(corners([1, -104], [205, 0]));
  });

  it('leaves out a hidden particle, whose instance lies at infinity', () => {
    const hidden = {
      transform: new Float32Array([0, 0, 0, -Infinity, 0, 0, 0, -Infinity]),
      color: null,
      customData: null,
    };
    const placed = { transform: new Float32Array([1, 0, 0, 4, 0, 1, 0, 0]), color: null, customData: null };
    const particles: CanvasShaderCommand = {
      kind: 'multimesh',
      arrays: SQUARE,
      instances: canvasInstances([placed, hidden]),
    };

    expect(boxOf(particles)).toEqual(corners([4, -2], [6, 0]));
  });
});
