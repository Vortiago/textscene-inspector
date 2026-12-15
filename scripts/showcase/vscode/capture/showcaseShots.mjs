import { sleep } from './platform.mjs';
import { ISOMETRIC, PLATFORMER_3D } from './paths.mjs';
import { recordClipGif } from './animationGif.mjs';
import { recordLiveEditGif } from './liveEditGif.mjs';
import { expandAllTrees, frameShowing, openScenePreview, openSource, palette, settle } from './workbench.mjs';

const BOX_SCENE = 'unit-box-mesh.tscn';
const LINTED_SCENE = 'edge-invalid-cast-shadow.tscn';

/** The Box's albedo walks round the colour wheel and back to the fixture's own orange. */
const BOX_COLOURS = [
  'Color(0.8, 0.6, 0.2, 1)',
  'Color(0.85, 0.35, 0.2, 1)',
  'Color(0.8, 0.2, 0.45, 1)',
  'Color(0.5, 0.25, 0.85, 1)',
  'Color(0.2, 0.45, 0.9, 1)',
  'Color(0.15, 0.7, 0.75, 1)',
  'Color(0.3, 0.8, 0.35, 1)',
  'Color(0.7, 0.8, 0.2, 1)',
].map((colour) => `albedo_color = ${colour}`);

const besideSource = { split: true, sideBar: false, previewShare: 0.62 };

function shotOfScene(file, layout) {
  return async (page) => {
    const painted = await openScenePreview(page, file, layout);
    await settle();
    return painted;
  };
}

/** Rests the pointer on the first source token that reads `word`, until its hover card shows. */
async function hoverWord(page, word) {
  await palette(page, 'View: Focus First Editor Group');
  const token = page.locator('.view-line span span', { hasText: word }).first();
  await token.waitFor({ state: 'visible', timeout: 10000 });
  await token.hover();
  await page.locator('.monaco-hover').first().waitFor({ state: 'visible', timeout: 10000 });
  await sleep(800);
}

/** The scene's own camera, since the editor camera can start inside its geometry. */
async function lookThroughCamera(frame, cameraName) {
  await frame.locator('[role="tab"]:text-is("Cameras")').click();
  await frame
    .getByRole('button', { name: new RegExp(cameraName) })
    .first()
    .click();
  await sleep(2000);
}

/** The README pictures: each shows one thing a reader gets from the extension. */
export const SHOWCASE_SHOTS = {
  'vscode-dungeon': {
    desc: 'the isometric dungeon demo: TileMapLayers, sprites and 2D lights',
    corpus: ISOMETRIC,
    run: async (page) => {
      const painted = await shotOfScene('isometric/dungeon.tscn', {
        split: true,
        sideBar: false,
        previewShare: 0.66,
      })(page);
      await expandAllTrees(page);
      return painted;
    },
  },
  'vscode-animation': {
    desc: "the 3D platformer's enemy playing its skinned walk clip, written as a GIF",
    corpus: PLATFORMER_3D,
    gif: true,
    run: async (page) => {
      const painted = await openScenePreview(page, 'platformer/enemy/enemy.tscn', { sideBar: false });
      await settle();
      await recordClipGif(page, { playerName: 'AnimationPlayer', clip: 'walk', key: 'vscode-animation' });
      return painted;
    },
  },
  'vscode-live-edit': {
    desc: "each save of the Box's albedo_color redraws the preview, written as a GIF",
    gif: true,
    run: async (page) => {
      const painted = await shotOfScene(BOX_SCENE, besideSource)(page);
      await recordLiveEditGif(page, {
        file: BOX_SCENE,
        pattern: /albedo_color = Color\([^)]*\)/,
        values: BOX_COLOURS,
        key: 'vscode-live-edit',
      });
      return painted;
    },
  },
  'vscode-problems': {
    desc: 'the linter reports a refused transparency and an out-of-hint cast_shadow in Problems',
    run: async (page) => {
      await openSource(page, LINTED_SCENE);
      await palette(page, 'Problems: Focus on Problems View');
      await sleep(1500);
      return true;
    },
    after: (page) => palette(page, 'View: Close Panel'),
  },
  'vscode-hover': {
    desc: "a hover on MeshInstance3D shows the class's base chain and its reference link",
    run: async (page) => {
      await openSource(page, BOX_SCENE);
      await hoverWord(page, 'MeshInstance3D');
      return true;
    },
    after: (page) => page.mouse.move(0, 0),
  },
  'vscode-main': {
    desc: 'a 2D-UI field-journal dialog rendered by the Control painters',
    run: async (page) => {
      const painted = await openScenePreview(page, 'example-ui-dialog.tscn');
      const frame = await frameShowing(page, 'JournalUI');
      await frame.locator('button:text-is("2D")').first().click();
      await settle();
      return painted;
    },
  },
  'vscode-hallway': {
    desc: 'a self-contained CSG hallway mockup with portrait frames',
    run: async (page) => {
      const painted = await openScenePreview(page, 'example-hallway-mockup.tscn');
      await settle();
      await lookThroughCamera(await frameShowing(page, 'HallwayMockup'), 'Camera3D');
      return painted;
    },
  },
};
