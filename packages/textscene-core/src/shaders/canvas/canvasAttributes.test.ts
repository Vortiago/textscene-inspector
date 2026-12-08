import * as THREE from 'three';
import { LINE_SIDE_ATTRIBUTE } from './rectangularLines';
import type { NodeFrame, UniformNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  attributesGeometry,
  attributesObject,
  attributesVariant,
  meshConstants,
  polygonCommand,
  polygonConstants,
  primitiveObject,
  triangleArrayCommand,
} from './canvasAttributes.js';
import { canvasInstances, instancingFlags } from './canvasMultiMesh.js';
import { transpileCanvasItem, type CanvasDraw } from './transpileCanvas.js';
import { DEFAULT_CANVAS_SHADER } from '../../godot/rendering/defaultCanvasShader.js';

const ITEM = {
  transform: { a: 2, b: 0, c: 0, d: 2, tx: 5, ty: 7 },
  finalModulate: { r: 0.5, g: 1, b: 1, a: 0.5 },
};
const RED = { r: 1, g: 0, b: 0, a: 1 };
const SQUARE = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 4, y: 4 },
  { x: 0, y: 4 },
];

const arrayOf = (geometry: THREE.BufferGeometry, name: string) => [...geometry.getAttribute(name).array];

/** What a draw of a shader that names no CUSTOM0, CUSTOM1 or POINT_SIZE reads. */
const PLAIN_DRAW = { customsRead: [], emulatesPoints: false, drawsRectangularLines: false } as const;

const SIZED_POINTS = 'shader_type canvas_item;\nvoid vertex() { POINT_SIZE = 4.0; }\n';

describe('polygonCommand', () => {
  it('cuts the outline into triangles', () => {
    expect(polygonCommand(SQUARE, [], []).indices).toHaveLength(6);
  });

  it('refuses an outline with no triangle', () => {
    expect(() => polygonCommand(SQUARE.slice(0, 2), [], [])).toThrow(
      'expected a polygon that triangulates, got 2 points with no triangle'
    );
  });
});

describe('triangleArrayCommand', () => {
  it('refuses two colours for four points with the counts it found', () => {
    expect(() => triangleArrayCommand([0, 1, 2], SQUARE, [RED, RED], [])).toThrow(
      'expected 0, 1 or 4 colours and 0 or 4 UVs, got 2 and 0'
    );
  });
});

describe('attributesGeometry', () => {
  it('writes each point in vertex_attrib and the indices', () => {
    const geometry = attributesGeometry(
      triangleArrayCommand([0, 1, 2], SQUARE.slice(0, 3), [], []),
      PLAIN_DRAW
    );

    expect([arrayOf(geometry, 'vertex_attrib'), [...geometry.index!.array]]).toEqual([
      [0, 0, 4, 0, 4, 4],
      [0, 1, 2],
    ]);
  });

  it('repeats one colour on every point', () => {
    const geometry = attributesGeometry(
      triangleArrayCommand([0, 1, 2], SQUARE.slice(0, 3), [RED], []),
      PLAIN_DRAW
    );

    expect(arrayOf(geometry, 'color_attrib')).toEqual([1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]);
  });

  it("reads white and a UV of zero for missing arrays, as Godot's default buffers hold", () => {
    const geometry = attributesGeometry(
      triangleArrayCommand([0, 1, 2], SQUARE.slice(0, 3), [], []),
      PLAIN_DRAW
    );

    expect([
      arrayOf(geometry, 'color_attrib').slice(0, 4),
      arrayOf(geometry, 'uv_attrib').slice(0, 2),
    ]).toEqual([
      [1, 1, 1, 1],
      [0, 0],
    ]);
  });

  it('reads bones as unsigned integers and weights as floats, all zero', () => {
    const geometry = attributesGeometry(
      triangleArrayCommand([0, 1, 2], SQUARE.slice(0, 3), [], []),
      PLAIN_DRAW
    );

    expect(
      ['bone_attrib', 'weight_attrib'].map((name) => geometry.getAttribute(name).array.constructor.name)
    ).toEqual(['Uint32Array', 'Float32Array']);
  });

  it('writes the bones and weights a surface carries, as a particle trail binds its rows', () => {
    const skin = {
      bones: new Uint32Array([0, 1, 0, 0, 1, 2, 0, 0, 2, 2, 0, 0]),
      weights: new Float32Array([1, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0]),
    };
    const geometry = attributesGeometry(
      { ...triangleArrayCommand([0, 1, 2], SQUARE.slice(0, 3), [], []), skin },
      PLAIN_DRAW
    );

    expect([arrayOf(geometry, 'bone_attrib'), arrayOf(geometry, 'weight_attrib')]).toEqual([
      [...skin.bones],
      [...skin.weights],
    ]);
  });

  it('cuts a strip into its triangles, every second one turned', () => {
    const geometry = attributesGeometry(
      { primitive: 'triangle_strip', points: SQUARE, colors: [], uvs: [] },
      PLAIN_DRAW
    );

    expect([...geometry.index!.array]).toEqual([0, 1, 2, 1, 3, 2]);
  });

  it('is never culled, as it has no position to bound', () => {
    const geometry = attributesGeometry(
      triangleArrayCommand([0, 1, 2], SQUARE.slice(0, 3), [], []),
      PLAIN_DRAW
    );

    expect(new THREE.Frustum().intersectsSphere(geometry.boundingSphere!)).toBe(true);
  });

  it('refuses a surface with a colour count that is not 0, 1 or one for each point', () => {
    const surface = { primitive: 'triangles' as const, points: SQUARE, colors: [RED, RED], uvs: [] };

    expect(() => attributesGeometry(surface, PLAIN_DRAW)).toThrow(
      'expected 0, 1 or 4 colours and 0 or 4 UVs, got 2 and 0'
    );
  });
});

describe('attributesVariant', () => {
  it.each([
    ['points', 'attributes_points'],
    ['lines', 'attributes_lines'],
    ['line_strip', 'attributes_lines'],
    ['triangles', 'attributes'],
  ] as const)('draws %s with the %s variant', (primitive, variant) => {
    expect(attributesVariant(primitive)).toBe(variant);
  });
});

describe('polygonConstants', () => {
  it("writes the item's transform and modulate", () => {
    expect(polygonConstants(ITEM)).toMatchObject({ world: ITEM.transform, modulation: ITEM.finalModulate });
  });
});

describe('meshConstants', () => {
  it("carries the item's lights", () => {
    const lights = { flags: 1, lights: [3, 0, 0, 0] as const };
    const placement = { transform: ITEM.transform, modulate: ITEM.finalModulate };

    expect(meshConstants({ ...ITEM, lights }, placement).lights).toBe(lights);
  });

  it("places the mesh by its transform inside the item's, and multiplies the modulates", () => {
    const mesh = {
      transform: { a: 1, b: 0, c: 0, d: 1, tx: 1, ty: 2 },
      modulate: { r: 1, g: 0.5, b: 1, a: 1 },
    };

    expect(meshConstants(ITEM, mesh)).toMatchObject({
      world: { a: 2, b: 0, c: 0, d: 2, tx: 7, ty: 11 },
      modulation: { r: 0.5, g: 0.5, b: 1, a: 0.5 },
    });
  });
});

describe('primitiveObject', () => {
  const geometry = () => attributesGeometry(triangleArrayCommand([0, 1, 2, 3], SQUARE, [], []), PLAIN_DRAW);
  const material = new THREE.MeshBasicMaterial();

  it.each([
    ['points', 'Points'],
    ['lines', 'LineSegments'],
    ['line_strip', 'Line'],
    ['triangles', 'Mesh'],
  ] as const)('draws %s as a three %s', (primitive, type) => {
    expect(primitiveObject(primitive, geometry(), material).type).toBe(type);
  });

  it('draws a strip as a three Mesh', () => {
    expect(primitiveObject('triangle_strip', geometry(), material).type).toBe('Mesh');
  });
});

let renderId = 0;

/** Runs the draw's hooks as a draw of `object` does. */
function drawOnce(draw: CanvasDraw, object: THREE.Object3D): void {
  draw.drawHooks.run({ object, renderId: ++renderId } as unknown as NodeFrame);
}

describe('attributesObject', () => {
  it('writes the push constants of the object before it draws', () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes');
    const geometry = attributesGeometry(polygonCommand(SQUARE, [], []), PLAIN_DRAW);
    const object = attributesObject(draw, geometry, 'triangles', polygonConstants(ITEM));

    drawOnce(draw, object);

    expect((draw.uniforms.get('params.world_ofs') as UniformNode<unknown>).value).toEqual(
      new THREE.Vector2(5, 7)
    );
  });

  it("writes the location of the item's instance uniforms in the push constants", () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes');
    const geometry = attributesGeometry(polygonCommand(SQUARE, [], []), PLAIN_DRAW);
    const item = { ...ITEM, instanceUniformsLocation: 32 };
    const object = attributesObject(draw, geometry, 'triangles', polygonConstants(item));

    drawOnce(draw, object);

    expect((draw.uniforms.get('params.instance_uniforms_ofs') as UniformNode<unknown>).value).toBe(32);
  });

  it('writes the push constants of a clone, which shares the material', () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes');
    const geometry = attributesGeometry(polygonCommand(SQUARE, [], []), PLAIN_DRAW);
    const clone = attributesObject(draw, geometry, 'triangles', polygonConstants(ITEM)).clone();

    drawOnce(draw, clone);

    expect((draw.uniforms.get('params.world_ofs') as UniformNode<unknown>).value).toEqual(
      new THREE.Vector2(5, 7)
    );
  });

  const INSTANCES = canvasInstances([
    { transform: new Float32Array([1, 0, 0, 3, 0, 1, 0, 4]), color: null, customData: new Float32Array(4) },
    { transform: new Float32Array([1, 0, 0, 5, 0, 1, 0, 6]), color: null, customData: new Float32Array(4) },
  ]);

  function multiMeshObject(texturesFlags: number) {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes');
    const geometry = attributesGeometry(polygonCommand(SQUARE, [], []), PLAIN_DRAW);
    const object = attributesObject(draw, geometry, 'triangles', {
      ...polygonConstants(ITEM),
      instances: INSTANCES,
    });
    const flags = draw.uniforms.get('params.batch_flags') as UniformNode<unknown>;
    flags.value = texturesFlags;
    drawOnce(draw, object);
    return { draw, object, flags };
  }

  it('draws a multimesh object once for each instance', () => {
    const { object } = multiMeshObject(0);

    expect((object.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(2);
  });

  it("writes a multimesh's instancing bits beside the texture's bits of batch_flags", () => {
    const DEFAULT_NORMAL_MAP_USED = 1 << 9;

    expect(multiMeshObject(DEFAULT_NORMAL_MAP_USED).flags.value).toBe(
      DEFAULT_NORMAL_MAP_USED | instancingFlags(INSTANCES)
    );
  });

  it('clears the instancing bits for a mesh drawn once after a multimesh', () => {
    const { draw, flags } = multiMeshObject(0);
    const mesh = attributesObject(
      draw,
      attributesGeometry(polygonCommand(SQUARE, [], []), PLAIN_DRAW),
      'triangles',
      polygonConstants(ITEM)
    );
    drawOnce(draw, mesh);

    expect(flags.value).toBe(0);
  });

  it("reads the transforms buffer of a multimesh's draw", () => {
    expect(multiMeshObject(0).draw.buffers.has('transforms')).toBe(true);
  });

  it('throws for a draw that emulates points over arrays of another primitive', () => {
    const draw = transpileCanvasItem(SIZED_POINTS).draw('attributes_points');
    const geometry = attributesGeometry(polygonCommand(SQUARE, [], []), PLAIN_DRAW);

    expect(() => attributesObject(draw, geometry, 'triangles', polygonConstants(ITEM))).toThrow(
      'expected points for a draw that emulates points, got triangles'
    );
  });

  it('draws each point of a shader that names POINT_SIZE as an instance of two triangles, with its vertex index', () => {
    const draw = transpileCanvasItem(SIZED_POINTS).draw('attributes_points');
    const points = {
      primitive: 'points' as const,
      indices: [2, 0],
      points: SQUARE.slice(0, 3),
      colors: [],
      uvs: [],
    };
    const object = attributesObject(
      draw,
      attributesGeometry(points, draw),
      'points',
      polygonConstants(ITEM)
    ) as THREE.Mesh;
    const geometry = object.geometry as THREE.InstancedBufferGeometry;

    expect([object.isMesh, geometry.instanceCount, arrayOf(geometry, 'vertex_id_attrib')]).toEqual([
      true,
      2,
      [2, 0],
    ]);
  });

  it("draws three's points for a shader that leaves POINT_SIZE", () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes_points');
    const points = { primitive: 'points' as const, points: SQUARE.slice(0, 3), colors: [], uvs: [] };

    expect(
      attributesObject(draw, attributesGeometry(points, draw), 'points', polygonConstants(ITEM))
    ).toBeInstanceOf(THREE.Points);
  });

  it('draws the segments of a lines variant as the rectangles Vulkan rasterises', () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes_lines');
    const lines = { primitive: 'lines' as const, points: SQUARE, colors: [], uvs: [], indices: [0, 1, 2, 3] };
    const object = attributesObject(draw, attributesGeometry(lines, draw), 'lines', polygonConstants(ITEM));

    expect([(object as THREE.Mesh).isMesh, (object as THREE.Mesh).geometry.getIndex()!.count]).toEqual([
      true,
      2 * 6,
    ]);
  });

  it('cuts a line strip into its segments before it draws their rectangles', () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes_lines');
    const strip = { primitive: 'line_strip' as const, points: SQUARE, colors: [], uvs: [] };

    expect(attributesGeometry(strip, draw).getAttribute(LINE_SIDE_ATTRIBUTE).count).toBe(3 * 4);
  });

  it("writes no vertex index for three's points, which read their own", () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes_points');
    const points = { primitive: 'points' as const, points: SQUARE.slice(0, 3), colors: [], uvs: [] };

    expect(attributesGeometry(points, draw).hasAttribute('vertex_id_attrib')).toBe(false);
  });
});
