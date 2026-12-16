/**
 * `<HSlider>` draws the `slider` track, the `grabber_area` fill, the `tick`s and
 * the `grabber` icon last (`scene/gui/slider.cpp`): the mesh count, the draw order
 * and the grabber texture `editable` selects. `shared/sliderSolver.test.ts` owns
 * the exact numbers.
 */
import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { HSlider } from './Component';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import { SLIDER_GRABBER_ICONS } from '../../../../r3f/controls/native/themeIcons';
import {
  controlNode,
  solveNode as emptySolveNode,
  withThemeItems,
} from '../../../../r3f/controls/native/testing/solveNode';
import { themeIconSource } from '../../../../r3f/controls/native/themeIconSource';
import { emptyIcon, findIconMeshes } from '../../../../r3f/controls/native/testing/ownIcon';
import { decodeStyleBox } from '../../../../resources/styles/stylebox/decode';
import { parseHSlider } from './parser';

function solveNode(properties: Record<string, unknown>): SolveNode {
  return withThemeItems({
    ...emptySolveNode(),
    path: 'S',
    node: controlNode('S', 'HSlider', { name: 'S', ...properties }) as TscnNode,
  });
}

const RECT = { x: 0, y: 0, w: 300, h: 40 };

describe('<HSlider>', () => {
  it.each([false, true])('draws the top tick mirrored above an empty track (atlas %s)', async (atlas) => {
    const props = parseHSlider(
      { type: 'node', attributes: {} },
      {
        ticks_position: '1',
        tick_count: '3',
        value: '25',
      }
    );
    const tick = emptyIcon(atlas ? {} : undefined, 'GradientTexture2D', [32, 16]);
    const grabber = emptyIcon(undefined, 'GradientTexture2D', [16, 16]);
    const empty = decodeStyleBox('StyleBoxEmpty', {})!;
    const n = {
      ...solveNode({ ...props }),
      icons: { tick, grabber },
      styleBoxes: { slider: empty, grabber_area: empty },
    };
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={n} rect={{ ...RECT, h: 92 }} renderOrder={0} />
    );
    const icons = findIconMeshes(renderer.scene);
    expect(icons).toHaveLength(2);
    const mesh = icons[0]!;
    mesh.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3().setFromObject(mesh);
    expect([bounds.min.x, -bounds.max.y, bounds.max.x, -bounds.min.y]).toEqual([134, 30, 166, 46]);
    expect(mesh.matrixWorld.elements[5]).toBe(-1);
    expect((mesh.material as THREE.MeshBasicMaterial).map!.repeat.toArray()).toEqual(atlas ? [8, 4] : [1, 1]);
    await renderer.unmount();
  });

  it('shares one vendored tick across both sides and skips a disabled tick position', async () => {
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'load');
    const scene = (ticksPosition: number) => (
      <HSlider
        {...painterEnv()}
        solveNode={solveNode({ tickCount: 4, ticksPosition })}
        rect={RECT}
        renderOrder={0}
      />
    );
    const renderer = await ReactThreeTestRenderer.create(scene(9));
    expect(load).toHaveBeenCalledTimes(1);
    expect(findIconMeshes(renderer.scene)).toHaveLength(1);
    await renderer.update(scene(2));
    expect(load).toHaveBeenCalledTimes(2);
    const icons = findIconMeshes(renderer.scene);
    expect(icons).toHaveLength(5);
    const ticks = icons.slice(0, 4);
    expect(ticks.map((mesh) => mesh.parent!.scale.y)).toEqual([1, -1, 1, -1]);
    expect(new Set(ticks.map((mesh) => (mesh.material as THREE.MeshBasicMaterial).map)).size).toBe(1);
    await renderer.unmount();
    load.mockRestore();
  });

  it('clips only the mirrored tick to the reported cell when its margin exceeds its extent', async () => {
    const tick = emptyIcon({ region: 'Rect2(1, 2, 8, 4)', margin: 'Rect2(3, 2, 1, 0)' });
    const n = { ...solveNode({ tickCount: 3, ticksPosition: 2 }), icons: { tick } };
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />
    );
    const icons = findIconMeshes(renderer.scene);
    expect(icons).toHaveLength(3);
    const [bottom, top] = icons;
    const normal = (bottom!.material as THREE.MeshBasicMaterial).map!;
    const mirrored = (top!.material as THREE.MeshBasicMaterial).map!;
    expect(normal.repeat.toArray()).toEqual([2, 1]);
    expect(mirrored.repeat.toArray()).toEqual([1.5, 0.5]);
    expect(mirrored.source).toBe(normal.source);
    expect(bottom!.parent!.position.toArray()).toEqual([149, -26, 0]);
    expect(top!.parent!.position.toArray()).toEqual([149, -14, 0]);
    expect(top!.parent!.scale.y).toBe(-1);
    await renderer.unmount();
  });

  it.each([-15.5, -17])('keeps only the bottom tick with a height margin of %s', async (margin) => {
    const tick = emptyIcon(
      { region: 'Rect2(0, 0, 32, 16)', margin: `Rect2(0, 0, 0, ${margin})` },
      'GradientTexture2D',
      [32, 32]
    );
    const n = { ...solveNode({ tickCount: 3, ticksPosition: 2, value: 25 }), icons: { tick } };
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />
    );
    const ticks = findIconMeshes(renderer.scene).slice(0, -1);
    expect(ticks.map((mesh) => mesh.parent!.position.toArray())).toEqual([[134, -24, 0]]);
    expect((ticks[0]!.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 32, height: 16 });
    await renderer.unmount();
  });

  it.each([false, true])('centres a custom tick at half travel (atlas %s)', async (atlas) => {
    const tick = emptyIcon(atlas ? {} : undefined, 'GradientTexture2D', [32, 16]);
    const n = { ...solveNode({ tickCount: 3 }), icons: { tick } };
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />
    );
    const [mesh] = findIconMeshes(renderer.scene);
    expect(mesh!.parent!.position.toArray()).toEqual([134, -24, 0]);
    expect((mesh!.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 32, height: 16 });
    await renderer.unmount();
  });

  it('uses the selected disabled grabber for travel and its final draw', async () => {
    const grabber = emptyIcon({}, 'NoiseTexture2D', [31, 15]);
    const n = {
      ...solveNode({ editable: false, value: 100 }),
      icons: { grabber_disabled: grabber },
      textureSlots: { grabber: { x: 16, y: 16 } },
    };
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />
    );
    const [mesh] = findIconMeshes(renderer.scene);
    expect(mesh!.parent!.position.toArray()).toEqual([269, -13, 0]);
    await renderer.unmount();
  });

  it('places the whole themed grabber at its atlas margin even where the cell would clip it', async () => {
    const grabber = emptyIcon({ region: 'Rect2(1, 2, 8, 4)', margin: 'Rect2(3, 2, 1, 0)' });
    const n = { ...solveNode({}), icons: { grabber }, textureSlots: { grabber: { x: 9, y: 4 } } };
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={n} rect={RECT} renderOrder={0} />
    );
    const [mesh] = findIconMeshes(renderer.scene);
    const map = (mesh!.material as THREE.MeshBasicMaterial).map!;
    expect(map.repeat.toArray()).toEqual([2, 1]);
    expect(map.offset.toArray()).toEqual([0.25, -0.5]);
    expect(mesh!.parent!.position.toArray()).toEqual([3, -20, 0]);
    expect((mesh!.geometry as THREE.PlaneGeometry).parameters).toMatchObject({ width: 8, height: 4 });
    await renderer.unmount();
  });

  it('draws exactly three meshes (track, fill, grabber) with no tick_count', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(3);
  });

  it('adds one mesh per painted tick — 3 of a 5-tick_count slider (borders skipped by default)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={solveNode({ tickCount: 5 })} rect={RECT} renderOrder={0} />
    );
    // 3 (track, fill, grabber) + 3 painted ticks (index 0 and 4 are borders, skipped).
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(6);
  });

  it('puts the grabber flush LEFT at value=min_value, using the NORMAL grabber icon', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    const groups = renderer.scene.findAllByType('Group');
    const grabberGroup = groups[groups.length - 1]!;
    expect(grabberGroup.instance.position.x).toBeCloseTo(0);
    expect(grabberGroup.instance.position.y).toBeCloseTo(-12); // -(40/2 - 16/2)

    const meshes = renderer.scene.findAllByType('Mesh');
    const grabberMesh = meshes[meshes.length - 1]!;
    const geometry = (grabberMesh.instance as THREE.Mesh).geometry as THREE.PlaneGeometry;
    expect(geometry.parameters.width).toBe(16);
    expect(geometry.parameters.height).toBe(16);
  });

  it('puts the grabber flush RIGHT at value=max_value — right edge === rect width', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={solveNode({ value: 100 })} rect={RECT} renderOrder={0} />
    );
    const groups = renderer.scene.findAllByType('Group');
    const grabberGroup = groups[groups.length - 1]!;
    // areasize = 300 - 16 = 284; x = 1 * 284 = 284; 284 + 16 = 300 = RECT.w.
    expect(grabberGroup.instance.position.x).toBeCloseTo(284);
  });

  it('wears the DISABLED grabber texture when editable is false', async () => {
    const enabled = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    const disabled = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={solveNode({ editable: false })} rect={RECT} renderOrder={0} />
    );
    const enabledMeshes = enabled.scene.findAllByType('Mesh');
    const disabledMeshes = disabled.scene.findAllByType('Mesh');
    const enabledMap = (
      (enabledMeshes[enabledMeshes.length - 1]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial
    ).map;
    const disabledMap = (
      (disabledMeshes[disabledMeshes.length - 1]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial
    ).map;
    expect(enabledMap).toBeInstanceOf(THREE.Texture);
    expect(disabledMap).toBeInstanceOf(THREE.Texture);
    expect((enabledMap!.image as HTMLImageElement).src).toBe(
      themeIconSource(SLIDER_GRABBER_ICONS.grabber, 1)
    );
    expect((disabledMap!.image as HTMLImageElement).src).toBe(
      themeIconSource(SLIDER_GRABBER_ICONS.grabberDisabled, 1)
    );
  });

  it('forwards renderOrder to every mesh it draws', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <HSlider
        {...painterEnv()}
        solveNode={solveNode({ tickCount: 3, ticksOnBorders: true })}
        rect={RECT}
        renderOrder={7}
      />
    );
    for (const mesh of renderer.scene.findAllByType('Mesh')) {
      expect(mesh.instance.renderOrder).toBe(7);
    }
  });

  it('draws every part through the walker-composed tint', async () => {
    const untinted = await ReactThreeTestRenderer.create(
      <HSlider {...painterEnv()} solveNode={solveNode({})} rect={RECT} renderOrder={0} />
    );
    const tinted = await ReactThreeTestRenderer.create(
      <HSlider
        {...painterEnv()}
        tint={painterTint({ r: 0.5, g: 0.5, b: 0.5, a: 1 })}
        solveNode={solveNode({})}
        rect={RECT}
        renderOrder={0}
      />
    );
    // The StyleBox parts compose in sRGB, so halving the tint halves the
    // vertex attribute the fragment shader decodes.
    const trackChannel = (r: typeof untinted) =>
      (
        ((r.scene.findAllByType('Mesh')[0]!.instance as THREE.Mesh).geometry as THREE.BufferGeometry)
          .attributes.color as THREE.BufferAttribute
      ).getX(0);
    expect(trackChannel(untinted)).toBeGreaterThan(0);
    expect(trackChannel(tinted)).toBeCloseTo(trackChannel(untinted) * 0.5, 6);

    // The grabber icon has no theme colour of its own, so it takes the
    // already-linear tint directly.
    const grabberChannel = (r: typeof untinted) => {
      const meshes = r.scene.findAllByType('Mesh');
      return ((meshes[meshes.length - 1]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial).color
        .r;
    };
    expect(grabberChannel(untinted)).toBeCloseTo(1, 6);
    expect(grabberChannel(tinted)).toBeCloseTo(
      new THREE.Color().setRGB(0.5, 0.5, 0.5, THREE.SRGBColorSpace).r,
      6
    );
  });
});
