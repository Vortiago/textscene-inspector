/**
 * The surfaced mesh drawer at one place: each part of a mesh once, with the material of each
 * surface, the instance materials of the enclosing GeometryInstance3D and every `next_pass` chain
 * (`render_forward_clustered.cpp:4183-4241`).
 */
import { describe, expect, it } from 'vitest';
import { useRef } from 'react';
import * as THREE from 'three';
import { parseTransform3D } from '../../utils/transform';
import { drawPlaceOf } from '../../shaders/pipeline/drawPlace';
import { decomposeForR3F } from '../nodeTransform';
import { markDrawnPrimitive } from '../../resources/meshes/godotSurface';
import { drawSkeleton } from '../../shaders/pipeline/drawable';
import { SurfacedMeshDrawer } from './SurfacedMeshDrawer';
import {
  BLACK,
  BLUE,
  GREEN,
  MAGENTA,
  RED,
  YELLOW,
  albedos,
  boxOf,
  drawn,
  renderUnderInstance,
  useParts,
  type UnresolvedPart,
} from './testing/drawerHost';

const BOX = new THREE.BoxGeometry(1, 1, 1);

function weightedBox() {
  const geometry = new THREE.BoxGeometry();
  const count = geometry.getAttribute('position').count;
  const weights = new THREE.Float32BufferAttribute(new Float32Array(count * 4), 4);
  for (let i = 0; i < count; i++) weights.setX(i, 1);
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute('skinWeight', weights);
  return geometry;
}

const AT_1_2_3 = decomposeForR3F(parseTransform3D('Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)'));

function AtOnePlace({ parts, skeleton }: { parts: readonly UnresolvedPart[]; skeleton?: THREE.Skeleton }) {
  return <SurfacedMeshDrawer parts={useParts(parts)} skeleton={skeleton} />;
}

async function boxWith(materialId: string, properties: Parameters<typeof renderUnderInstance>[1] = {}) {
  return drawn(await renderUnderInstance(<AtOnePlace parts={[boxOf(BOX, materialId)]} />, properties));
}

describe('<SurfacedMeshDrawer> at one place', () => {
  it('draws each part once, the first as the body and each later one inside it', async () => {
    const dots = new THREE.BufferGeometry();
    dots.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    dots.userData = { godotPrimitive: 'points' };
    function TwoParts() {
      const bodyRef = useRef<THREE.Mesh | null>(null);
      return (
        <SurfacedMeshDrawer
          parts={useParts([boxOf(BOX, 'Green'), boxOf(dots, 'Blue')])}
          body={{ ref: bodyRef, name: 'Body', transform: AT_1_2_3 }}
        >
          <group name="Subtree" />
        </SurfacedMeshDrawer>
      );
    }
    const renderer = await renderUnderInstance(<TwoParts />);

    const [body] = drawn(renderer);
    const [later] = drawn<THREE.Points>(renderer, 'Points');
    expect(body!.name).toBe('Body');
    expect(body!.position.toArray()).toEqual([1, 2, 3]);
    expect(body!.geometry).toBe(BOX);
    expect(albedos(body!)).toEqual([GREEN]);
    expect(later!.parent).toBe(body);
    expect(later!.geometry).toBe(dots);
    expect(albedos(later!)).toEqual([BLUE]);
    expect(body!.getObjectByName('Subtree')?.parent).toBe(body);
  });

  it('mounts the body and its children for a mesh with no part, which a loading mesh is', async () => {
    const renderer = await renderUnderInstance(
      <SurfacedMeshDrawer parts={[]} body={{ name: 'Body' }}>
        <group name="Subtree" />
      </SurfacedMeshDrawer>
    );

    const [body] = drawn(renderer);
    expect(body!.name).toBe('Body');
    expect(body!.getObjectByName('Subtree')?.parent).toBe(body);
  });

  it('keeps the body of an unplaced mesh the object its first part draws as, with no part drawn', async () => {
    const dots = new THREE.BufferGeometry();
    dots.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    dots.userData = { godotPrimitive: 'points' };
    function UnplacedDots() {
      return <SurfacedMeshDrawer parts={useParts([boxOf(dots, 'Blue')])} isUnplaced />;
    }
    const renderer = await renderUnderInstance(<UnplacedDots />);

    const [body] = drawn<THREE.Points>(renderer, 'Points');
    expect(body!.geometry).not.toBe(dots);
    expect(drawn(renderer)).toEqual([]);
  });

  it.each([
    ['points', 'Points'],
    ['lines', 'LineSegments'],
  ] as const)(
    'picks the %s surface at the current pose without picking its extra pass',
    async (primitive, type) => {
      const bone = new THREE.Bone();
      const skeleton = new THREE.Skeleton([bone]);
      const part = weightedBox();
      markDrawnPrimitive(part, primitive);
      const renderer = await renderUnderInstance(
        <AtOnePlace parts={[boxOf(part, 'GreenThenBlue')]} skeleton={skeleton} />
      );
      const [body, link] = drawn<THREE.Points | THREE.LineSegments>(renderer, type);
      expect(link?.parent).toBe(body);
      body!.position.x = 2;
      body!.updateMatrixWorld();
      const ray = new THREE.Raycaster(new THREE.Vector3(0, 0.5, 10), new THREE.Vector3(0, 0, -1));
      ray.params.Line.threshold = ray.params.Points.threshold = 0.02;
      const pick = (x: number) => {
        ray.ray.origin.x = x;
        return ray.intersectObject(body!);
      };
      expect(pick(2.5)[0]?.object).toBe(body);
      for (const shift of [5, -3]) {
        bone.matrixWorld.makeTranslation(shift, 0, 0);
        skeleton.update();
        expect(pick(2.5)).toHaveLength(0);
        const hits = pick(2.5 + shift);
        expect(hits[0]?.object).toBe(body);
        expect(hits.some((hit) => hit.object === link)).toBe(false);
        expect(hits[0]!.point.x).toBeCloseTo(2.5 + shift);
      }
      expect(body!.geometry).toBe(part);
      expect(part.getAttribute('position').getX(0)).toBeCloseTo(0.5);
      part.setDrawRange(0, 0);
      expect(pick(-0.5)).toHaveLength(0);
    }
  );

  it("carries the instance's shadow hooks and layers on every part", async () => {
    const renderer = await renderUnderInstance(
      <AtOnePlace parts={[boxOf(BOX, 'Green'), boxOf(new THREE.SphereGeometry(1), 'Blue')]} />,
      { layers: 2, castShadow: 0 }
    );

    for (const part of drawn(renderer)) {
      expect(part.userData).toMatchObject({ godotLayers: 2 });
      expect(part.castShadow).toBe(false);
      expect(part.receiveShadow).toBe(true);
    }
  });

  it('adds no draw for a material with no next_pass', async () => {
    expect(await boxWith('Green')).toHaveLength(1);
  });

  it('draws the geometry of the part a second time with the link material', async () => {
    const [own, link] = await boxWith('GreenThenBlue');

    expect(albedos(own!)).toEqual([GREEN]);
    expect(albedos(link!)).toEqual([BLUE]);
    // Not a second copy: Godot adds the surface it already has again.
    expect(link!.geometry).toBe(own!.geometry);
  });

  it('draws a chain of three in link order, each at its pass', async () => {
    const draws = await boxWith('GreenThenBlueThenYellow');

    expect(draws.map(albedos)).toEqual([[GREEN], [BLUE], [YELLOW]]);
    expect(draws.map((draw) => drawPlaceOf(draw).pass)).toEqual([0, 1, 2]);
  });

  it('draws material_override in place of the material of the part, with the chain of the override', async () => {
    const draws = await boxWith('GreenThenBlue', { materialOverride: 'SubResource("RedThenYellow")' });

    expect(draws.map(albedos)).toEqual([[RED], [YELLOW]]);
  });

  it('draws material_overlay one past the chain of the surface, and the chain of the overlay after it', async () => {
    const draws = await boxWith('GreenThenBlue', { materialOverlay: 'SubResource("ClearRedThenBlue")' });

    expect(draws.map(albedos)).toEqual([[GREEN], [BLUE], [RED], [BLUE]]);
    expect(draws.map((draw) => drawPlaceOf(draw).pass)).toEqual([0, 1, 2, 3]);
    expect(draws[2]!.geometry).toBe(BOX);
  });

  it('draws each material of a hand-written cyclic chain once', async () => {
    const draws = await boxWith('OrangeThenMagenta');

    expect(draws).toHaveLength(2);
    expect(albedos(draws[1]!)).toEqual([MAGENTA]);
  });

  // render_forward_clustered.cpp:4099-4106 draws a stencil reader; its own shader holds the test.
  it('draws a link that reads the stencil, and the chain continues past it', async () => {
    const draws = await boxWith('GreenThenStencilReader');

    expect(draws.map(albedos)).toEqual([[GREEN], [BLACK], [BLUE]]);
    expect(draws.map((draw) => draw.renderOrder)).toEqual([0, 0, 0]);
  });

  it('ends the chain at a link that names no material', async () => {
    expect(await boxWith('GreenThenNothing')).toHaveLength(1);
  });

  it('skins a chain link by the skeleton that skins the body', async () => {
    const skeleton = new THREE.Skeleton([new THREE.Bone()]);
    const renderer = await renderUnderInstance(
      <AtOnePlace parts={[boxOf(weightedBox(), 'GreenThenBlue')]} skeleton={skeleton} />
    );

    const [body, link] = drawn<THREE.SkinnedMesh>(renderer, 'SkinnedMesh');
    expect(body!.skeleton).toBe(skeleton);
    expect(link!.skeleton).toBe(skeleton);
    expect(albedos(link!)).toEqual([BLUE]);
  });

  it.each([
    ['points', 'Points'],
    ['lines', 'LineSegments'],
  ] as const)('skins both passes of a %s body and leaves a rigid part alone', async (primitive, type) => {
    const skeleton = new THREE.Skeleton([new THREE.Bone()]);
    const part = weightedBox();
    markDrawnPrimitive(part, primitive);
    const renderer = await renderUnderInstance(
      <AtOnePlace parts={[boxOf(part, 'GreenThenBlue'), boxOf(BOX, 'Green')]} skeleton={skeleton} />
    );
    const draws = drawn(renderer, type);
    expect(draws).toHaveLength(2);
    for (const draw of draws) expect(drawSkeleton(draw)).toBe(skeleton);
    expect(drawSkeleton(drawn(renderer)[0]!)).toBeNull();
  });

  it("carries the instance's layers to its extra draws, which decals and probes filter on", async () => {
    const draws = await boxWith('GreenThenBlue', {
      layers: 2,
      materialOverlay: 'SubResource("ClearRedThenBlue")',
    });

    expect(draws.map((draw) => draw.userData.godotLayers)).toEqual([2, 2, 2, 2]);
  });
});
