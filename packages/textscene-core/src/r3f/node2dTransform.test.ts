import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  canvasObjectOf,
  canvasTransformInto,
  multiplyByLocal,
  node2DLocalTransform,
  node2dGroupProps,
  node2dGroupMatrix,
  node2dPartsMatrixInto,
  pushCanvasChain,
  threeMatrixFromTransform2D,
  threeMatrixFromTransform2DInto,
  transform2DFromThreeMatrix,
  transform2DFromThreeMatrixInto,
  transform2DWithin,
  writeGodotPointAsThree,
} from './node2dTransform';
import {
  multiplyTransform2D,
  mutableTransform2D,
  TRANSFORM2D_IDENTITY,
  transform2DFromParts,
} from '../godot/math/transform2d.js';
import { CANVAS_ROOT_USER_DATA, markCanvasFrame } from './canvasFrame';
import { storedReal } from '../godot/math/real';

/** The local transform of a Node2D at rotation 0: `-sin(0)` leaves -0 in `c`, as in Godot. */
const UNROTATED = { ...TRANSFORM2D_IDENTITY, c: -0 };

describe('node2dGroupProps', () => {
  it('conjugates by diag(1,-1,1): negates Y translation and rotation, preserves scale', () => {
    const r = node2dGroupProps(
      { position: { x: 100, y: 50 }, rotation: Math.PI / 4, scale: { x: 2, y: 3 } },
      0.5
    );
    expect(r.position).toEqual([100, -50, 0.5]);
    expect(r.rotation).toEqual([0, 0, -Math.PI / 4]);
    expect(r.scale).toEqual([2, 3, 1]);
  });

  it('defaults skew to 0', () => {
    expect(node2dGroupProps({ position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } }).skew).toBe(0);
  });

  it('holds a non-zero skew in the Matrix4 (T·R·Skew·S conjugated by F)', () => {
    const skew = Math.PI / 6;
    const r = node2dGroupProps({ position: { x: 10, y: 20 }, rotation: 0, scale: { x: 1, y: 1 }, skew }, 0.3);
    // Matrix4.elements is column-major. Linear part (rot=0, scale=1):
    // [[1, sin(skew)], [0, cos(skew)]] in three.js space, and the translation is (10, -20, 0.3).
    const e = node2dGroupMatrix(r).elements;
    expect(e[0]).toBeCloseTo(1, 6); // n11 = cos(rot)*sx
    expect(e[1]).toBeCloseTo(0, 6); // n21 = -sin(rot)*sx
    expect(e[4]).toBeCloseTo(Math.sin(skew), 6); // n12 = sin(rot+skew)*sy
    expect(e[5]).toBeCloseTo(Math.cos(skew), 6); // n22 = cos(rot+skew)*sy
    expect(e[12]).toBeCloseTo(10, 6); // n14 = position.x
    expect(e[13]).toBeCloseTo(-20, 6); // n24 = -position.y
    expect(e[14]).toBeCloseTo(0.3, 6); // n34 = z
  });

  it('gives the matrix the explicit F·L·F formula gives, at every rotation, skew and scale', () => {
    // F·L·F spelled out from `cos`/`sin` directly. `+ 0` folds -0 into +0: the two spellings
    // differ at most in the sign of an exact zero, which no product on the GPU sees.
    const explicit = (rot: number, sx: number, sy: number, skew: number): number[] => [
      Math.cos(rot) * sx,
      Math.sin(rot + skew) * sy,
      -Math.sin(rot) * sx,
      Math.cos(rot + skew) * sy,
    ];
    for (const rotation of [0, 0.5, -1.2, Math.PI / 2, Math.PI, 3.7]) {
      for (const skew of [0.25, -0.5, Math.PI / 3, -Math.PI / 2]) {
        for (const [sx, sy] of [
          [1, 1],
          [2, -3],
          [-0.5, 0.25],
        ] as const) {
          const e = node2dGroupMatrix(
            node2dGroupProps({ position: { x: 4, y: 5 }, rotation, scale: { x: sx, y: sy }, skew })
          ).elements;
          // `elements` is column-major, so n12 is e[4] and n21 is e[1].
          const baked = [e[0]!, e[4]!, e[1]!, e[5]!].map((n) => n + 0);
          // The transform is `real_t` float, so each entry agrees to single precision.
          explicit(rotation, sx, sy, skew).forEach((n, i) => expect(baked[i]).toBeCloseTo(n, 5));
        }
      }
    }
  });

  it('defaults z to 0', () => {
    const r = node2dGroupProps({ position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } });
    expect(r.position).toEqual([0, 0, 0]);
  });

  it('is its own inverse on Y so nesting composes (double-conjugation cancels)', () => {
    // A child at the same Godot Y as a parent ends at the same three.js Y.
    const parent = node2dGroupProps({ position: { x: 0, y: 30 }, rotation: 0, scale: { x: 1, y: 1 } });
    const child = node2dGroupProps({ position: { x: 0, y: 30 }, rotation: 0, scale: { x: 1, y: 1 } });
    expect(parent.position[1]).toBe(child.position[1]); // both -30
  });
});

describe('node2DLocalTransform', () => {
  it('builds the transform from every part a parsed Node2D carries', () => {
    const parts = { position: { x: 4, y: 5 }, rotation: 0.5, scale: { x: 2, y: -3 }, skew: 0.25 };
    expect(node2DLocalTransform(parts)).toEqual(
      transform2DFromParts(0.5, { x: 2, y: -3 }, 0.25, { x: 4, y: 5 })
    );
  });

  it('reads an empty bag as the identity, each part at its Node2D default', () => {
    expect(node2DLocalTransform({})).toEqual(UNROTATED);
  });

  it('defaults only the absent parts', () => {
    expect(node2DLocalTransform({ position: { x: 7, y: -2 } })).toEqual({
      ...UNROTATED,
      tx: 7,
      ty: -2,
    });
  });
});

describe('threeMatrixFromTransform2D', () => {
  it('conjugates by F: the off-diagonal terms and the Y origin negate, at depth z', () => {
    const e = threeMatrixFromTransform2D({ a: 1, b: 2, c: 3, d: 4, tx: 5, ty: 6 }, 0.25).elements;
    // `elements` is column-major: n11 n21 n31 n41, n12 ….
    expect([e[0], e[1], e[4], e[5]]).toEqual([1, -2, -3, 4]);
    expect([e[12], e[13], e[14]]).toEqual([5, -6, 0.25]);
  });

  it('keeps a zero origin at +0, and z at 0 by default', () => {
    const e = threeMatrixFromTransform2D(TRANSFORM2D_IDENTITY).elements;
    // `toEqual` tells -0 from +0, so this pins the `0 - ty` spelling.
    expect([e[12], e[13], e[14]]).toEqual([0, 0, 0]);
  });

  it('bakes the same matrix node2dGroupProps bakes for a sheared item', () => {
    const local = { position: { x: 4, y: 5 }, rotation: 0.5, scale: { x: 2, y: -3 }, skew: 0.25 };
    const baked = node2dGroupMatrix(node2dGroupProps(local, 0.3));
    expect(threeMatrixFromTransform2D(node2DLocalTransform(local), 0.3).elements).toEqual(baked.elements);
  });
});

describe('transform2DFromThreeMatrix', () => {
  /** Build the three world matrix a Node2D chain produces, then read it back. */
  function worldMatrixOf(
    transforms: Array<{ position?: [number, number]; rotation?: number; scale?: [number, number] }>
  ): THREE.Matrix4 {
    let leaf: THREE.Object3D | null = null;
    let root: THREE.Object3D | null = null;
    for (const t of transforms) {
      const object = new THREE.Object3D();
      // node2dGroupProps' conjugation: negate the Y translation and the rotation.
      object.position.set(t.position?.[0] ?? 0, 0 - (t.position?.[1] ?? 0), 0);
      object.rotation.z = 0 - (t.rotation ?? 0);
      object.scale.set(t.scale?.[0] ?? 1, t.scale?.[1] ?? 1, 1);
      if (leaf) leaf.add(object);
      else root = object;
      leaf = object;
    }
    root!.updateMatrixWorld(true);
    return leaf!.matrixWorld;
  }

  it('reads back a pure translation with Y un-negated (happy path)', () => {
    const transform = transform2DFromThreeMatrix(worldMatrixOf([{ position: [10, 20] }]));
    expect(transform.tx).toBeCloseTo(10, 6);
    expect(transform.ty).toBeCloseTo(20, 6);
    expect(transform.a).toBeCloseTo(1, 6);
    expect(transform.d).toBeCloseTo(1, 6);
  });

  it('reads back a scale unchanged', () => {
    const transform = transform2DFromThreeMatrix(worldMatrixOf([{ scale: [3, 0.5] }]));
    expect(transform.a).toBeCloseTo(3, 6);
    expect(transform.d).toBeCloseTo(0.5, 6);
    expect(transform.b).toBeCloseTo(0, 6);
    expect(transform.c).toBeCloseTo(0, 6);
  });

  it('un-negates the rotation, so a Godot clockwise angle comes back clockwise', () => {
    const angle = 0.4;
    const transform = transform2DFromThreeMatrix(worldMatrixOf([{ rotation: angle }]));
    // Godot's Transform2D from a rotation is columns (cos, sin), (-sin, cos).
    expect(transform.a).toBeCloseTo(Math.cos(angle), 6);
    expect(transform.b).toBeCloseTo(Math.sin(angle), 6);
    expect(transform.c).toBeCloseTo(0 - Math.sin(angle), 6);
    expect(transform.d).toBeCloseTo(Math.cos(angle), 6);
  });

  it('composes a parent chain the way Godot composes global transforms', () => {
    const transform = transform2DFromThreeMatrix(
      worldMatrixOf([{ position: [100, 50] }, { position: [-13, -35], scale: [0.6, 0.6] }])
    );
    expect(transform.tx).toBeCloseTo(87, 6);
    expect(transform.ty).toBeCloseTo(15, 6);
    expect(transform.a).toBeCloseTo(0.6, 6);
    expect(transform.d).toBeCloseTo(0.6, 6);
  });

  it('reads the identity matrix as the identity transform (edge case)', () => {
    expect(transform2DFromThreeMatrix(new THREE.Matrix4())).toEqual(TRANSFORM2D_IDENTITY);
  });

  it('inverts threeMatrixFromTransform2D exactly', () => {
    const t = transform2DFromParts(0.7, { x: 2, y: -0.5 }, 0.3, { x: 5, y: -6 });
    expect(transform2DFromThreeMatrix(threeMatrixFromTransform2D(t, 0.4))).toEqual(t);
  });
});

describe('transform2DWithin', () => {
  /** A drawn Node2D at a Godot position and rotation, under `parent`, with its matrices made. */
  function drawn(parent: THREE.Object3D | null, x: number, y: number, rotation = 0): THREE.Object3D {
    const object = new THREE.Object3D();
    object.position.set(x, 0 - y, 0);
    object.rotation.z = 0 - rotation;
    parent?.add(object);
    object.updateMatrix();
    return object;
  }

  it('gives the transform of a node within an ancestor two levels up', () => {
    const top = drawn(null, 400, 100, 0.3);
    const wrapper = drawn(top, 30, 0);
    const leaf = drawn(wrapper, 0, 20);
    expect(transform2DWithin(leaf, top)).toEqual({ ...TRANSFORM2D_IDENTITY, tx: 30, ty: 20 });
  });

  it('gives null for an ancestor that is not above the node', () => {
    const leaf = drawn(drawn(null, 0, 0), 30, 0);
    expect(transform2DWithin(leaf, drawn(null, 0, 0))).toBeNull();
  });

  // The world matrices of both, through an inverse, give 0.99999994 and an origin off by 0.00002.
  it('keeps an identity basis and a whole origin under a turned ancestor, which an inverse loses', () => {
    const turned = drawn(drawn(null, 432, 122), 30, 0, 0.3);
    const child = drawn(turned, 30, 0);
    expect(transform2DWithin(child, turned)).toEqual({ ...TRANSFORM2D_IDENTITY, tx: 30, ty: 0 });
  });
});

describe('canvasTransformInto', () => {
  /** A `<Node2DGroup>`'s matrix of a Godot local transform, under `parent`. */
  function placed(parent: THREE.Object3D, local: ReturnType<typeof transform2DFromParts>): THREE.Object3D {
    const object = new THREE.Object3D();
    object.matrixAutoUpdate = false;
    object.matrix.copy(threeMatrixFromTransform2D(local));
    parent.add(object);
    return object;
  }

  it('multiplies the local transforms in float from the frame down, as final_xform accumulates', () => {
    const frame = new THREE.Object3D();
    markCanvasFrame(frame);
    const armLocal = transform2DFromParts(2.6, { x: 1, y: 1 }, 0, { x: 800.5, y: 320.25 });
    const handLocal = transform2DFromParts(2.6, { x: 1, y: 1 }, 0, { x: 80.5, y: 0 });
    const hand = placed(placed(frame, armLocal), handLocal);
    frame.updateMatrixWorld(true);
    expect(canvasTransformInto(mutableTransform2D(), hand)).toEqual(multiplyTransform2D(armLocal, handLocal));
  });

  it('starts a top_level item at the canvas, past the ancestors its root group cancels', () => {
    const frame = new THREE.Object3D();
    markCanvasFrame(frame);
    const arm = placed(frame, transform2DFromParts(2.6, { x: 1.3, y: 0.7 }, 0.2, { x: 800.37, y: 320.11 }));
    const hand = placed(arm, transform2DFromParts(-1.1, { x: 0.9, y: 1.7 }, 0, { x: 33.3, y: -7.9 }));
    const root = new THREE.Object3D();
    root.userData = CANVAS_ROOT_USER_DATA;
    root.matrixAutoUpdate = false;
    root.matrix.multiplyMatrices(arm.matrix, hand.matrix).invert();
    hand.add(root);
    const topLevelLocal = transform2DFromParts(0.3, { x: 1, y: 1 }, 0, { x: 40.5, y: 12.25 });
    const topLevel = placed(root, topLevelLocal);
    expect(canvasTransformInto(mutableTransform2D(), topLevel)).toEqual(topLevelLocal);
  });
});

describe('writeGodotPointAsThree', () => {
  it('writes a Godot canvas point at the offset as three (x, -y, 0)', () => {
    const out = new Float32Array(6);
    writeGodotPointAsThree(out, 3, 7, 10);
    expect(Array.from(out)).toEqual([0, 0, 0, 7, -10, 0]);
  });

  it('keeps a zero y at +0, never -0 (edge case)', () => {
    const out = new Float32Array(3);
    writeGodotPointAsThree(out, 0, 5, 0);
    expect(Object.is(out[1], 0)).toBe(true);
  });
});

describe('node2dPartsMatrixInto', () => {
  // Godot 4.6.3: Transform2D(0.5, Vector2(2, 3), 0.25, Vector2(1.1, 2.2)), in three space.
  const [xx, xy, yx, yy, tx, ty] = [
    storedReal(1.755165100098),
    storedReal(0.958851099014),
    storedReal(-2.044916391373),
    storedReal(2.195066452026),
    storedReal(1.100000023842),
    storedReal(2.200000047684),
  ];

  it('writes the float Transform2D of three-space parts into out, conjugated to three space', () => {
    const out = new THREE.Matrix4();
    const built = node2dPartsMatrixInto(out, { x: 1.1, y: -2.2, z: 3 }, -0.5, { x: 2, y: 3 }, 0.25);
    expect(built).toBe(out);
    expect([out.elements[0], out.elements[1], out.elements[4], out.elements[5]]).toEqual([xx, -xy, -yx, yy]);
    expect([out.elements[12], out.elements[13], out.elements[14]]).toEqual([tx, -ty, 3]);
  });

  it('carries a NaN rotation into the basis and keeps the origin', () => {
    const out = node2dPartsMatrixInto(new THREE.Matrix4(), { x: 3, y: -4, z: 0 }, NaN, { x: 1, y: 1 }, 0);
    expect([out.elements[0], out.elements[12], out.elements[13]]).toEqual([NaN, 3, -4]);
  });
});

describe('threeMatrixFromTransform2DInto', () => {
  const turned = { a: 0, b: 1, c: -1, d: 0, tx: 10, ty: 20 };

  it('writes what threeMatrixFromTransform2D gives, into the matrix it returns', () => {
    const out = new THREE.Matrix4();
    expect(threeMatrixFromTransform2DInto(out, turned, 3)).toBe(out);
    expect(out).toEqual(threeMatrixFromTransform2D(turned, 3));
  });

  it('replaces every element the matrix held', () => {
    const used = new THREE.Matrix4().makeScale(5, 5, 5).setPosition(7, 7, 7);
    expect(threeMatrixFromTransform2DInto(used, turned, 0)).toEqual(threeMatrixFromTransform2D(turned, 0));
  });

  it('gives the identity for the identity', () => {
    const point = new THREE.Vector3(1, 2, 3);
    const identity = threeMatrixFromTransform2DInto(new THREE.Matrix4(), TRANSFORM2D_IDENTITY, 0);
    expect(point.clone().applyMatrix4(identity)).toEqual(point);
  });
});

describe('transform2DFromThreeMatrixInto', () => {
  it.each([
    ['a turned and moved', { a: 0, b: 1, c: -1, d: 0, tx: 10, ty: 20 }],
    ['a sheared', { a: 1, b: 0, c: 0.5, d: 1, tx: 0, ty: 0 }],
    ['a singular', { a: 0, b: 0, c: 0, d: 0, tx: 3, ty: 4 }],
  ])('writes %s transform over the old one', (_kind, transform) => {
    const out = { ...TRANSFORM2D_IDENTITY, tx: 9, ty: 9 };
    transform2DFromThreeMatrixInto(out, threeMatrixFromTransform2D(transform));
    expect(out).toEqual(transform);
  });
});

describe('the canvas chain of an object', () => {
  function chainBelow(canvasData: object) {
    const world = new THREE.Object3D();
    const canvas = new THREE.Object3D();
    canvas.userData = canvasData;
    const [parent, item] = [new THREE.Object3D(), new THREE.Object3D()];
    world.add(canvas.add(parent.add(item)));
    return { world, canvas, parent, item };
  }
  const pushed = (object: THREE.Object3D) => {
    const chain: THREE.Object3D[] = [];
    pushCanvasChain(chain, object);
    return chain;
  };

  it('stops below the canvas that holds the object, innermost first', () => {
    const { canvas, parent, item } = chainBelow(CANVAS_ROOT_USER_DATA);
    expect(canvasObjectOf(item)).toBe(canvas);
    expect(pushed(item)).toEqual([item, parent]);
  });

  it('reaches the world where no canvas holds the object', () => {
    const { world, canvas, parent, item } = chainBelow({});
    expect(canvasObjectOf(item)).toBeNull();
    expect(pushed(item)).toEqual([item, parent, canvas, world]);
  });

  it('holds an object without a parent alone', () => {
    const alone = new THREE.Object3D();
    expect(canvasObjectOf(alone)).toBeNull();
    expect(pushed(alone)).toEqual([alone]);
  });
});

describe('multiplyByLocal', () => {
  const at = (x: number, y: number) => {
    const object = new THREE.Object3D();
    object.position.set(x, y, 0);
    object.updateMatrix();
    return object;
  };

  it('appends the turn of the object, y down', () => {
    const object = new THREE.Object3D();
    object.rotation.z = -Math.PI / 2;
    object.updateMatrix();
    const { a, b, c, d } = multiplyByLocal({ ...mutableTransform2D(), ...TRANSFORM2D_IDENTITY }, object);
    expect([a, b, c, d]).toEqual([0, 1, -1, 0].map((part) => expect.closeTo(part)));
  });

  it('appends the local transform of the object, y down', () => {
    const out = { ...mutableTransform2D(), ...TRANSFORM2D_IDENTITY, tx: 5, ty: 5 };
    expect(multiplyByLocal(out, at(10, -20))).toMatchObject({ tx: 15, ty: 25 });
  });

  it('turns the origin of the object by what came before', () => {
    const out = { ...mutableTransform2D(), a: 0, b: 1, c: -1, d: 0 };
    const { tx, ty } = multiplyByLocal(out, at(10, 0));
    expect([tx, ty]).toEqual([expect.closeTo(0), expect.closeTo(10)]);
  });

  it('keeps the transform for an object in place', () => {
    const out = { ...mutableTransform2D(), ...TRANSFORM2D_IDENTITY, tx: 3, ty: 4 };
    expect(multiplyByLocal(out, at(0, 0))).toMatchObject({ a: 1, d: 1, tx: 3, ty: 4 });
  });
});
