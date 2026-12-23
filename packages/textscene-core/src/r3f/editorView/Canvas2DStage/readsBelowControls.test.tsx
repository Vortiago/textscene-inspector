import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { createExternalStore } from '@textscene/utils/externalStore';
import { openScene } from '../../../scene/openScene';
import { TscnSceneProvider } from '../../TscnSceneProvider';
import { useRootScene } from '../../hooks/useRootScene';
import { World2DContents } from '../../world2D/World2DContents';
import { createEditRects, EditRectsProvider } from '../../editRect/editRects';
import { SelectSeeder } from '../../testing/SelectSeeder';
import { settleLoads } from '../../testing/settleLoads';
import { createStage2D, FocusSelection2D, Stage2DProvider } from './FocusSelection2D';
import { Selection2D } from './Selection2D';
import '../../nodes/index';

vi.mock('../../world2D/CanvasFrameRender', () => ({ CanvasFrameRender: () => null }));

const SCENE = `[gd_scene format=3]

[node name="World" type="Node2D"]

[node name="Pivoted" type="Control" parent="."]
offset_left = 100.0
offset_top = 50.0
offset_right = 300.0
offset_bottom = 150.0
rotation = 1.5707964
pivot_offset = Vector2(100, 50)

[node name="Cam" type="Camera2D" parent="Pivoted"]
position = Vector2(40, 10)

[node name="Box" type="VBoxContainer" parent="."]
offset_left = 200.0
offset_top = 300.0
offset_right = 400.0
offset_bottom = 500.0

[node name="First" type="Control" parent="Box"]
custom_minimum_size = Vector2(0, 60)

[node name="Second" type="Control" parent="Box"]
custom_minimum_size = Vector2(0, 40)

[node name="Cam" type="Camera2D" parent="Box/Second"]
position = Vector2(30, 20)
`;

const view = createExternalStore({ pan: { x: 0, y: 0 }, zoom: 1 });

function World() {
  const { rootScene, nodes } = useRootScene();
  return (
    rootScene &&
    nodes && (
      <World2DContents {...rootScene} nodes={nodes} view={view}>
        <FocusSelection2D />
        <Selection2D />
      </World2DContents>
    )
  );
}

let unmount: (() => Promise<void>) | null = null;

/** The stage of the scene, whose world starts to mount: a read made now waits for its answer. */
async function mountStage(selected: string | null = null) {
  const stage = createStage2D();
  const scene = openScene({ source: SCENE, provider: { loadResource: async () => null } });
  const mounted = ReactThreeTestRenderer.create(
    <TscnSceneProvider scene={scene}>
      <SelectSeeder path={selected} />
      <Stage2DProvider stage={stage}>
        <EditRectsProvider rects={createEditRects()}>
          <World />
        </EditRectsProvider>
      </Stage2DProvider>
    </TscnSceneProvider>
  );
  const settled = mounted.then(async (renderer) => {
    unmount = () => renderer.unmount();
    await settleLoads();
    return renderer;
  });
  return { stage, settled };
}

afterEach(async () => {
  await unmount?.();
  unmount = null;
});

// Each centre is Godot 4.6.3's `get_screen_center_position` of that camera, made current.
const CAMERAS = [
  { below: 'a pivoted Control', path: 'World/Pivoted/Cam', centre: { x: 240, y: 40 } },
  { below: 'a Control a VBoxContainer lays out', path: 'World/Box/Second/Cam', centre: { x: 230, y: 384 } },
];

describe('the view of a Camera2D below a Control', () => {
  it.each(CAMERAS)('centres where the canvas draws it, below $below', async ({ path, centre }) => {
    const { stage, settled } = await mountStage();
    await settled;

    const framed = await stage.cameraViewOf.read(path);

    expect(framed?.centre.x).toBeCloseTo(centre.x, 3);
    expect(framed?.centre.y).toBeCloseTo(centre.y, 3);
  });

  it('waits for the Controls when it is asked while the world mounts', async () => {
    const { stage, settled } = await mountStage();
    const asked = stage.cameraViewOf.read('World/Box/Second/Cam');
    await settled;

    expect((await asked)?.centre).toEqual({ x: 230, y: 384 });
  });
});

describe('the editor reads of a Control a VBoxContainer lays out', () => {
  it('give Center Selection the rect Godot gives it', async () => {
    const { stage, settled } = await mountStage();
    await settled;

    expect(await stage.rectOf.read('World/Box/Second')).toEqual({ x: 200, y: 364, w: 200, h: 40 });
  });

  it('select it on a click inside it', async () => {
    const { stage, settled } = await mountStage();
    await settled;

    const picked = await stage.selectAt.read({ point: { x: 390, y: 390 }, zoom: 1, isAdditive: false });

    expect(picked).toBe('World/Box/Second');
  });

  it('draw the frame of the selection around it', async () => {
    const { stage, settled } = await mountStage('World/Box/Second');
    const renderer = await settled;
    await renderer.advanceFrames(1, 16);

    expect(stage.selectionMarker.get()).toEqual({
      kind: 'box',
      corners: [
        { x: 200, y: 364 },
        { x: 400, y: 364 },
        { x: 400, y: 404 },
        { x: 200, y: 404 },
      ],
      isLocked: false,
    });
  });
});
