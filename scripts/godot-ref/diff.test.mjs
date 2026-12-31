/**
 * The parity differ's pure pieces: its arguments, how it addresses a fixture,
 * and what it reports about a pair of images. Rendering needs Godot and a
 * browser.
 */
import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import {
  catalogName,
  comparePngs,
  diffAll,
  diffOne,
  isStale,
  keepMismatch,
  parseArgs,
  residueTable,
  resolveFixture,
} from './diff.mjs';
import { join, resolve } from 'node:path';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { CANVAS_CAPTURE } from '../visual/preview/appContract.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

function solidPng(width, height, [r, g, b] = [0, 0, 0]) {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = r;
    png.data[i + 1] = g;
    png.data[i + 2] = b;
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}

it('passes the same ordered waits and edits into the view comparison', () => {
  const { hostCalls } = parseArgs([
    'a.tscn',
    '--views',
    '--settle',
    '--set',
    'A:visible=false',
    '--settle',
    '--call',
    'A:show',
  ]);
  expect(hostCalls.map((c) => c.text ?? c.method ?? c.settle)).toEqual([true, 'false', true, 'show']);
});

it('keeps both live check inputs and the highlighted difference beside the scene comparisons', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'stale-'));
  try {
    const fresh = solidPng(2, 3);
    const live = solidPng(2, 3, [0, 1, 0]);
    const { diff } = comparePngs(fresh, live);
    await keepMismatch('view', { check: 'resize to 2x3', fresh, live, diff }, dir);
    const read = (side) => readFile(join(dir, `view@resize-to-2x3.${side}.png`));
    expect(await read('fresh')).toEqual(fresh);
    expect(await read('live')).toEqual(live);
    expect(await read('diff')).toEqual(PNG.sync.write(diff));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('saves just the two input frames when the sizes differ', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'different-sizes-'));
  try {
    const fresh = solidPng(2, 3);
    const live = solidPng(3, 2);
    await keepMismatch('view', { check: 'orbit', fresh, live }, dir);
    const read = (side) => readFile(join(dir, `view@orbit.${side}.png`));
    expect(await read('fresh')).toEqual(fresh);
    expect(await read('live')).toEqual(live);
    await expect(read('diff')).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('reports the write error when the destination cannot hold the frames', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'output-error-'));
  try {
    const frame = solidPng(1, 2);
    const pair = { check: 'orbit', fresh: frame, live: frame };
    await expect(keepMismatch('view', pair, join(dir, 'absent'))).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('parseArgs', () => {
  it('accepts a JSON report beside the table and keeps their destinations separate', () => {
    expect(parseArgs(['a.tscn', '--report', 'rows.json', '--table', 'rows.md'])).toMatchObject({
      fixtures: ['a.tscn'],
      report: 'rows.json',
      table: 'rows.md',
    });
    expect(() => parseArgs(['a.tscn', '--report'])).toThrow('--report');
    expect(() => parseArgs(['a.tscn', '--report', 'a.json', '--report', 'b.json'])).toThrow('--report');
    expect(() => parseArgs(['a.tscn', '--table', 'x', '--report', './x'])).toThrow('different paths');
  });

  it('reads --views, off by default', () => {
    expect(parseArgs(['a.tscn', '--views']).views).toBe(true);
    expect(parseArgs(['a.tscn']).views).toBe(false);
  });

  it('refuses --views with a camera choice of its own', () => {
    expect(() => parseArgs(['a.tscn', '--views', '--frame'])).toThrow(/--views cannot take --frame/);
    expect(() => parseArgs(['a.tscn', '--views', '--mode', 'in-game'])).toThrow(
      /--views cannot take --mode in-game/
    );
  });

  it('takes --mode in-game, the one mode a caller picks by hand', () => {
    expect(parseArgs(['a.tscn', '--mode', 'in-game']).mode).toBe('in-game');
    expect(parseArgs(['a.tscn']).mode).toBeNull();
  });

  it('refuses a mode that run.mjs picks from the scene, and reads the one it takes in any case', () => {
    expect(() => parseArgs(['a.tscn', '--mode', '2d'])).toThrow(/--mode takes one of in-game, got "2d"/);
    expect(parseArgs(['a.tscn', '--mode', 'In-Game']).mode).toBe('in-game');
  });

  it('collects fixtures and leaves the mean bound unset by default', () => {
    const args = parseArgs(['unit-csg-box.tscn', 'unit-csg-sphere.tscn']);
    expect(args.fixtures).toEqual(['unit-csg-box.tscn', 'unit-csg-sphere.tscn']);
    expect(args.maxMean).toBeNull();
    expect(args.frame).toBe(false);
    expect(args.keep).toBe(false);
  });

  it('reads the mean per-channel bound and the two capture flags', () => {
    const args = parseArgs(['a.tscn', '--max-mean', '1.5', '--frame', '--keep']);
    expect(args.maxMean).toBe(1.5);
    expect(args.frame).toBe(true);
    expect(args.keep).toBe(true);
  });

  it('reads the file the residue table goes to', () => {
    expect(parseArgs(['a.tscn', '--table', 'out/sweep.md']).table).toBe('out/sweep.md');
    expect(parseArgs(['a.tscn']).table).toBeNull();
  });

  it('reads --collisions as a flag that is off by default', () => {
    expect(parseArgs(['a.tscn', '--collisions']).collisions).toBe(true);
    expect(parseArgs(['a.tscn']).collisions).toBe(false);
  });

  it('takes a forced read of the stored depth', () => {
    expect(parseArgs(['a.tscn', '--stored-depth-read', 'fetched']).storedDepthRead).toBe('fetched');
    expect(() => parseArgs(['a.tscn', '--stored-depth-read', 'other'])).toThrow();
  });

  it('accepts a fractional instant and refuses a separate step even for zero seconds', () => {
    expect(parseArgs(['a.tscn', '--time', '0.014']).shaderTime).toBe(0.014);
    expect(() => parseArgs(['a.tscn', '--time', '0', '--particles', '0'])).toThrow(/--time.*--particles/);
    expect(() => parseArgs(['a.tscn', '--particles', 'settle', '--time', '2'])).toThrow(
      /--time.*--particles/
    );
    expect(() => parseArgs(['a.tscn', '--time', 'Infinity'])).toThrow(/--time needs/);
  });

  it('takes the seconds Godot advances particles before the capture', () => {
    expect(parseArgs(['a.tscn', '--particles', '2']).particles).toBe(2);
    expect(() => parseArgs(['a.tscn', '--particles', '-1'])).toThrow(
      '--particles needs a non-negative number, got "-1"'
    );
  });

  it("takes settle as the previewer's settled instant", () => {
    expect(parseArgs(['a.tscn', '--particles', 'settle']).particles).toBe('settle');
  });

  it('refuses --collisions with --mode in-game, whose capture draws no collision shape', () => {
    expect(() => parseArgs(['a.tscn', '--collisions', '--mode', 'in-game'])).toThrow(
      /--collisions cannot take --mode in-game/
    );
  });

  it('rejects a table flag with no file (error path)', () => {
    expect(() => parseArgs(['a.tscn', '--table'])).toThrow('--table needs a file path, got "undefined"');
  });

  it('rejects a table flag followed by another flag (error path)', () => {
    expect(() => parseArgs(['a.tscn', '--table', '--keep'])).toThrow(
      '--table needs a file path, got "--keep"'
    );
  });

  it('rejects a mean bound that is not a number', () => {
    expect(() => parseArgs(['a.tscn', '--max-mean', 'loose'])).toThrow(/--max-mean/);
  });

  it('rejects an unknown flag rather than treating it as a fixture', () => {
    expect(() => parseArgs(['a.tscn', '--max', '0.2'])).toThrow(/unknown flag/);
  });
});

describe('resolveFixture', () => {
  it('addresses a bare fixture filename as both a path and a catalog name', () => {
    const target = resolveFixture('unit-plane-mesh.tscn');
    expect(target.scenePath).toBe(`${REPO_ROOT}/scenes/fixtures/unit-plane-mesh.tscn`);
    expect(target.fixtureName).toBe('unit-plane-mesh.tscn');
    expect(target.label).toBe('unit-plane-mesh');
  });

  /**
   * The label names the PNGs a run writes. Two projects in one sweep both
   * holding a `settings_menu.tscn` wrote over each other's images under a bare
   * basename, so the second scene's diff sat under the first scene's name.
   */
  it('keeps a demo scene’s path in its label, so two sweeps cannot collide', () => {
    const target = resolveFixture('scenes/demos/gui/control_gallery/control_gallery.tscn');
    expect(target.label).toBe('demos-gui-control_gallery-control_gallery');
  });

  it('labels a flattened corpus scene by its corpus, so it never shares a fixture label', () => {
    const target = resolveFixture('scenes/isometric/previews/candle_preview.tscn');
    expect(target.fixtureName).toBe('previews/candle_preview.tscn');
    expect(target.label).toBe('isometric-previews-candle_preview');
  });

  it('rejects a file that is not a .tscn', () => {
    expect(() => resolveFixture('unit-plane-mesh.tres')).toThrow(/not a \.tscn/);
  });

  it('rejects a scene that does not exist', () => {
    expect(() => resolveFixture('no-such-scene.tscn')).toThrow(/no such scene/);
  });
});

describe('catalogName', () => {
  it('flattens scenes/fixtures to a bare filename', () => {
    expect(catalogName(`${REPO_ROOT}/scenes/fixtures/unit-plane-mesh.tscn`)).toBe('unit-plane-mesh.tscn');
  });

  it('names an ld-58 scene relative to its project root, as the catalog lists it', () => {
    expect(catalogName(`${REPO_ROOT}/scenes/ld58/Scenes/Hallway/Hallway.tscn`)).toBe(
      'Scenes/Hallway/Hallway.tscn'
    );
  });

  it('names an isometric scene relative to its project root (edge case)', () => {
    expect(catalogName(`${REPO_ROOT}/scenes/isometric/dungeon.tscn`)).toBe('dungeon.tscn');
  });

  it('keeps every other subtree as a path relative to scenes/', () => {
    expect(catalogName(`${REPO_ROOT}/scenes/demos/3d/town/town_scene.tscn`)).toBe(
      'demos/3d/town/town_scene.tscn'
    );
  });

  it('rejects a scene outside scenes/', () => {
    expect(() => catalogName(`${REPO_ROOT}/packages/whatever.tscn`)).toThrow(/outside scenes/);
  });
});

describe('comparePngs', () => {
  it('reports zero for two identical renders', () => {
    const png = solidPng(4, 4, [10, 20, 30]);
    const result = comparePngs(png, png);
    expect(result.changedPixels).toBe(0);
    expect(result.meanChannelError).toBe(0);
    expect(result.maxChannelDelta).toBe(0);
  });

  it('reports a flat shift a perceptual metric would score as zero', () => {
    // The luminance step pixelmatch counts as no difference at all.
    const result = comparePngs(solidPng(10, 10, [93, 99, 110]), solidPng(10, 10, [82, 88, 98]));
    expect(result.changedPct).toBe(100);
    expect(result.maxChannelDelta).toBe(12);
    expect(result.meanChannelError).toBeCloseTo(34 / 3, 6);
  });

  it('counts the pixels past the residue step, which a mean hides', () => {
    const ours = PNG.sync.read(solidPng(10, 10, [50, 50, 50]));
    ours.data[(4 * 10 + 6) * 4] = 59;
    ours.data[0] = 52;
    const result = comparePngs(solidPng(10, 10, [50, 50, 50]), PNG.sync.write(ours));
    expect(result.over).toEqual({ pixels: 1, bounds: { left: 6, top: 4, right: 6, bottom: 4 } });
  });

  it('names both shapes instead of a number when the frames differ in size', () => {
    const result = comparePngs(solidPng(4, 4), solidPng(8, 4));
    expect(result.sizeMismatch).toBe('godot 4x4 vs ours 8x4');
    expect(result.changedPixels).toBeUndefined();
  });
});

describe('diffOne', () => {
  /**
   * `run.mjs` reports the mode it rendered in, and our side captures the same
   * frame: a 2D scene off the 3D canvas is a different rectangle, a SIZE
   * MISMATCH with no number.
   */
  async function askedCapture(mode, args = { frame: false, keep: false }) {
    const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
    const godotOut = join(dir, 'g.png');
    await writeFile(godotOut, solidPng(4, 4));
    let asked = null;
    try {
      await diffOne({ scenePath: '/x/s.tscn', fixtureName: 's.tscn', label: 's' }, args, {
        render: async () => ({ out: godotOut, mode }),
        capture: async (args) => {
          asked = args;
          return solidPng(4, 4);
        },
        outDir: dir,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    return asked;
  }

  async function askedCanvas2D(mode) {
    return (await askedCapture(mode)).canvas2D;
  }

  it('captures our default canvas with no view given', async () => {
    expect((await askedCapture('3d')).canvas).toEqual(CANVAS_CAPTURE);
  });

  it('captures our 2D canvas when the engine rendered the scene in 2D', async () => {
    expect(await askedCanvas2D('2d')).toBe(true);
  });

  it('captures our 3D canvas when the engine rendered the scene in 3D', async () => {
    expect(await askedCanvas2D('3d')).toBe(false);
  });

  /** Both sides show collision shapes or neither does, so the pair measures one setting. */
  async function askedCollisions(collisions) {
    const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
    const godotOut = join(dir, 'g.png');
    await writeFile(godotOut, solidPng(4, 4));
    const asked = {};
    try {
      await diffOne(
        { scenePath: '/x/s.tscn', fixtureName: 's.tscn', label: 's' },
        { frame: false, keep: false, collisions },
        {
          render: async (args) => {
            asked.debugCollisions = args.debugCollisions;
            return { out: godotOut, mode: '2d' };
          },
          capture: async (args) => {
            asked.showCollisions = args.showCollisions;
            return solidPng(4, 4);
          },
          outDir: dir,
        }
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    return asked;
  }

  it('shows collision shapes on both sides when asked', async () => {
    expect(await askedCollisions(true)).toEqual({ debugCollisions: true, showCollisions: true });
  });

  it('shows collision shapes on neither side by default', async () => {
    expect(await askedCollisions(false)).toEqual({ debugCollisions: false, showCollisions: false });
  });

  /**
   * The reference image IS the project-viewport rect, so it already says how
   * big our stage has to be. Without it the capture used a window sized for
   * this repo's own corpus and a 1280x720 project overflowed the stage.
   */
  it('sizes our stage from the reference frame the engine produced', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
    const godotOut = join(dir, 'g.png');
    await writeFile(godotOut, solidPng(1280, 720));
    let asked = null;
    try {
      await diffOne(
        { scenePath: '/x/s.tscn', fixtureName: 's.tscn', label: 's' },
        { frame: false, keep: false },
        {
          render: async () => ({ out: godotOut, mode: '2d' }),
          capture: async (args) => {
            asked = args;
            return solidPng(1280, 720);
          },
          outDir: dir,
        }
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    expect(asked.canvas2DFrame).toEqual({ width: 1280, height: 720 });
  });

  /** `--mode in-game` renders the Godot game start and captures our In-game mode at its window. */
  async function inGamePair(mode) {
    const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
    const godotOut = join(dir, 'g.png');
    await writeFile(godotOut, solidPng(640, 360));
    const asked = {};
    try {
      await diffOne(
        { scenePath: '/x/s.tscn', fixtureName: 's.tscn', label: 's' },
        { frame: false, keep: false, mode },
        {
          render: async (args) => {
            asked.renderMode = args.mode;
            asked.renderSize = [args.width, args.height];
            return { out: godotOut, mode: args.mode };
          },
          capture: async (args) => {
            asked.inGameFrame = args.inGameFrame;
            return solidPng(640, 360);
          },
          outDir: dir,
        }
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    return asked;
  }

  it('pairs the Godot game start with our In-game mode at the game window', async () => {
    expect(await inGamePair('in-game')).toEqual({
      renderMode: 'in-game',
      renderSize: [undefined, undefined],
      inGameFrame: { width: 640, height: 360 },
    });
  });

  it("captures our editor's view, not the In-game mode, with no mode", async () => {
    expect(await inGamePair(null)).toMatchObject({ renderMode: 'auto', inGameFrame: null });
  });

  /**
   * `run.mjs` refuses a root-window-only viewport setting in the nested arm and
   * names `--mode 2d-root`, so the differ retries there instead of dropping the
   * scene from a batch.
   */
  it('re-renders through the root window when the nested capture refuses', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
    const godotOut = join(dir, 'g.png');
    await writeFile(godotOut, solidPng(4, 4));
    const modes = [];
    try {
      await diffOne(
        { scenePath: '/x/s.tscn', fixtureName: 's.tscn', label: 's' },
        { frame: false, keep: false, shaderTime: 3.2 },
        {
          render: async ({ mode, shaderTime }) => {
            expect(shaderTime).toBe(3.2);
            modes.push(mode);
            if (mode !== '2d-root') {
              const error = new Error('Refusing to answer: …');
              error.rootOnlyDrift = true;
              throw error;
            }
            return { out: godotOut, mode: '2d' };
          },
          capture: async ({ shaderTime }) => {
            expect(shaderTime).toBe(3.2);
            return solidPng(4, 4);
          },
          outDir: dir,
        }
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    expect(modes).toEqual(['auto', '2d-root']);
  });

  it('fits the stage to the frame for the root window, whose clip is the project rect', async () => {
    expect(await stageFitsFrameFor('2d-root')).toBe(true);
  });

  it("keeps the stage's margin for the nested arm, whose clip is the whole stage", async () => {
    expect(await stageFitsFrameFor('2d')).toBe(false);
  });

  it('does not retry a failure the root window cannot fix', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
    const modes = [];
    try {
      await expect(
        diffOne(
          { scenePath: '/x/s.tscn', fixtureName: 's.tscn', label: 's' },
          { frame: false, keep: false },
          {
            render: async ({ mode }) => {
              modes.push(mode);
              throw new Error('Godot produced no image');
            },
            capture: async () => solidPng(4, 4),
            outDir: dir,
          }
        )
      ).rejects.toThrow('Godot produced no image');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    expect(modes).toEqual(['auto']);
  });
});

describe('diffAll', () => {
  /**
   * One scene the harness cannot render must not take the rest of a sweep with
   * it: the tool is documented as `ref:diff unit-csg-*.tscn`, and a batch that
   * aborts on its fourth scene has measured nothing about the remaining seven.
   */
  it('reports a scene that could not be rendered and keeps going', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
    const godotOut = join(dir, 'g.png');
    await writeFile(godotOut, solidPng(4, 4));
    let results;
    try {
      results = await diffAll(
        [
          { scenePath: '/x/a.tscn', fixtureName: 'a.tscn', label: 'a' },
          { scenePath: '/x/b.tscn', fixtureName: 'b.tscn', label: 'b' },
        ],
        { frame: false, keep: false },
        {
          session: (work) => work({ isConnected: () => true }),
          render: async ({ scene }) => {
            if (scene === '/x/a.tscn') throw new Error('Godot produced no image');
            return { out: godotOut, mode: '3d' };
          },
          capture: async () => solidPng(4, 4),
          outDir: dir,
        }
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    expect(results.map((r) => r.label)).toEqual(['a', 'b']);
    expect(results[0].failed).toMatch(/produced no image/);
    expect(results[1].changedPixels).toBe(0);
  });
});

describe('diffAll reports', () => {
  const targets = ['a', 'b'].map((label) => ({
    label,
    fixtureName: label + '.tscn',
    scenePath: '/x/' + label + '.tscn',
  }));
  const renderer = { version: '4.6.3', method: 'forward_plus', driver: 'vulkan', adapter: 'software' };
  const preview = solidPng(4, 4, [70, 80, 90]);
  const browser = { version: () => '159', isConnected: () => true };

  it('keeps live checks and runs once for each scene even when the first one contains a stale frame', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
    const report = join(dir, 'views.json');
    const session = vi.fn((work) => work(browser, 'http://localhost'));
    try {
      await diffAll(targets, parseArgs(['a.tscn', 'b.tscn', '--views', '--report', report]), {
        session,
        outDir: dir,
        render: async ({ out }) => {
          await writeFile(out, preview);
          return { out, mode: '2d', renderer };
        },
        capture: async () => preview,
        checkLive: async ({ fixture }) => [{ check: 'pan', changedPixels: fixture === 'a.tscn' ? 7 : 0 }],
      });
      expect(session).toHaveBeenCalledTimes(1);
      const { rows } = JSON.parse(await readFile(report, 'utf8'));
      expect(rows.map((r) => r.label)).toEqual(['a', 'a pan', 'b', 'b pan']);
      expect(rows.filter(isStale)).toEqual([
        { label: 'a pan', browser: '159', freshFrame: { changedPixels: 7 } },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('records both decoded frames and the engine for each view without retaining the diff image', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
    const report = join(dir, 'views.json');
    const session = vi.fn((work) => work(browser, 'http://localhost'));
    const args = parseArgs([
      'a.tscn',
      'b.tscn',
      '--report',
      report,
      '--settle',
      '--set',
      'Warm:light_size=0.12',
    ]);
    const reference = solidPng(4, 4);
    try {
      const checkBuild = vi.fn();
      const rows = await diffAll(targets, args, {
        session,
        checkBuild,
        outDir: dir,
        render: async ({ out }) => {
          await writeFile(out, reference);
          return { out, mode: '3d', renderer, warnings: ['diagnostic'] };
        },
        capture: async () => preview,
      });
      expect(session).toHaveBeenCalledTimes(1);
      expect(checkBuild).toHaveBeenCalledTimes(2);
      expect(rows).toHaveLength(2);
      expect(rows[0]).not.toHaveProperty('diff');
      expect(await readFile(rows[0].diffPath)).toHaveLength(
        PNG.sync.write(comparePngs(reference, preview).diff).length
      );
      const data = JSON.parse(await readFile(report, 'utf8'));
      expect(data.capture).toMatchObject({ fixtures: ['a.tscn', 'b.tscn'], hostCalls: args.hostCalls });
      expect(data.rows).toHaveLength(2);
      const digest = (png) => createHash('sha256').update(PNG.sync.read(png).data).digest('hex');
      expect(data.rows[0]).toMatchObject({
        label: 'a',
        mode: '3d',
        changedPixels: 16,
        maxChannelDelta: 90,
        peak: { x: 0, y: 0, expected: [0, 0, 0, 255], actual: [70, 80, 90, 255] },
        browser: '159',
        renderer,
        warnings: ['diagnostic'],
        fixture: 'a.tscn',
        camera: null,
        godot: { width: 4, height: 4, rgbaSha256: digest(reference) },
        preview: { width: 4, height: 4, rgbaSha256: digest(preview) },
      });
      expect(data.rows[0]).not.toHaveProperty('diffPath');
      expect(data.rows[0]).not.toHaveProperty('diff');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('reopens a disconnected browser and preserves failed and mismatched rows in the report', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
    const report = join(dir, 'views.json');
    const session = vi.fn((work) => work({ ...browser, isConnected: () => false }, 'http://localhost'));
    try {
      const args = parseArgs(['a.tscn', 'b.tscn', '--report', report]);
      await diffAll(targets, args, {
        session,
        outDir: dir,
        render: async ({ scene, out }) => {
          if (scene === '/x/a.tscn') throw new Error('no image');
          await writeFile(out, solidPng(6, 4));
          return { out, mode: '2d', renderer };
        },
        capture: async () => preview,
      });
      expect(session).toHaveBeenCalledTimes(2);
      expect(JSON.parse(await readFile(report, 'utf8')).rows).toMatchObject([
        { label: 'a', failed: 'no image' },
        { label: 'b', sizeMismatch: 'godot 6x4 vs ours 4x4', godot: { width: 6 }, preview: { width: 4 } },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('residueTable', () => {
  const measured = {
    label: 'unit-shadow',
    changedPixels: 134,
    maxChannelDelta: 5,
    meanChannelError: 0.0123,
    over: { pixels: 14, bounds: { left: 540, top: 130, right: 560, bottom: 150 } },
  };

  it('gives one row per scene with the numbers the residue rule reads', () => {
    expect(residueTable([measured])).toBe(
      [
        '| Scene | Changed px | Max /255 | Mean /255 | Px over 2/255 | Where |',
        '| --- | --- | --- | --- | --- | --- |',
        '| `unit-shadow` | 134 | 5 | 0.012 | 14 | (540,130) to (560,150) |',
        '',
      ].join('\n')
    );
  });

  it('leaves the place empty for a scene with no pixel past the step', () => {
    const clean = { ...measured, maxChannelDelta: 1, over: { pixels: 0, bounds: null } };
    expect(residueTable([clean])).toContain('| `unit-shadow` | 134 | 1 | 0.012 | 0 |  |');
  });

  it('says whether a fresh-frame check found a stale frame', () => {
    const table = residueTable([
      { label: 's orbit', freshFrame: { changedPixels: 0 } },
      { label: 's resize', freshFrame: { changedPixels: 12 } },
    ]);
    expect(table).toContain('| `s orbit` | identical to a fresh frame |  |  |  |  |');
    expect(table).toContain('| `s resize` | STALE: 12 px differ from a fresh frame |  |  |  |  |');
  });

  it.each([
    [0, 'identical to'],
    [1, 'STALE: 1 px differ from'],
  ])('distinguishes %i changed pixels after the rebuild from both direct opens', (changedPixels, result) => {
    const resize = { directPixels: 109, godotPixels: 108 };
    const table = residueTable([{ label: 's resize', freshFrame: { changedPixels, resize } }]);
    expect(table).toContain(`${result} a fresh draw with the same sizes`);
    expect(table).toContain('Direct open differs by 109 px in the preview and 108 px in Godot');
  });

  it('says why a scene has no numbers (error path)', () => {
    const table = residueTable([
      { label: 'a', failed: 'Godot produced no image' },
      { label: 'b', sizeMismatch: 'godot 4x4 vs ours 8x4' },
    ]);
    expect(table).toContain('| `a` | failed: Godot produced no image |  |  |  |  |');
    expect(table).toContain('| `b` | size mismatch: godot 4x4 vs ours 8x4 |  |  |  |  |');
  });
});

describe('isStale', () => {
  it('fails a fresh-frame row with any pixel or size that differs, and no other row', () => {
    expect(isStale({ label: 's', freshFrame: { changedPixels: 1 } })).toBe(true);
    expect(isStale({ label: 's', freshFrame: { sizeMismatch: 'fresh 4x4 versus live 8x4' } })).toBe(true);
    expect(isStale({ label: 's', freshFrame: { changedPixels: 0 } })).toBe(false);
    expect(isStale({ label: 's', changedPixels: 900 })).toBe(false);
  });
});

async function stageFitsFrameFor(pickedMode) {
  const dir = await mkdtemp(join(tmpdir(), 'refdiff-'));
  const godotOut = join(dir, 'g.png');
  await writeFile(godotOut, solidPng(4, 4));
  let asked = null;
  try {
    await diffOne(
      { scenePath: '/x/s.tscn', fixtureName: 's.tscn', label: 's' },
      { frame: false, keep: false, mode: pickedMode },
      {
        render: async () => ({ out: godotOut, mode: '2d' }),
        capture: async (options) => {
          asked = options;
          return solidPng(4, 4);
        },
        outDir: dir,
      }
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return asked.stageFitsFrame;
}
