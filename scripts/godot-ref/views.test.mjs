import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fakeView, freshAfterReset, freshAt } from '../visual/freshFrame/freshFrame.testkit.mjs';
import { compareImages } from '../visual/imageDelta.mjs';
import { checkLiveAgainstFresh, diffViews, VIEW_SIZES } from './views.mjs';

const TARGET = { scenePath: '/x/s.tscn', fixtureName: 's.tscn', label: 's' };

function blankPng({ width, height }) {
  return PNG.sync.write(new PNG({ width, height }));
}

function markedPng(size, red) {
  const image = new PNG({ ...size });
  image.data.set([red, 0, 0, 255]);
  return PNG.sync.write(image);
}

/** Runs `diffViews` with Godot and our capture stubbed to answer frames of the size each was asked for. */
async function diffStubbed({
  mode = '3d',
  checkLive = async () => [],
  hostCalls,
  collisions = false,
  forms = {},
  failingView,
  resizeFrames,
  save,
} = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'views-'));
  const asked = [];
  try {
    const rows = await diffViews(
      TARGET,
      { frame: false, keep: false, hostCalls, collisions, ...forms },
      {
        render: async ({ out, width, height, camera, priorSizes, shaderTime }) => {
          if (failingView && out.includes(`@${failingView}.`)) throw new Error('Godot produced no image');
          const resized = priorSizes && (priorSizes.length ? resizeFrames?.resized : resizeFrames?.direct);
          await writeFile(out, resized ?? blankPng({ width, height }));
          asked.push({ side: 'godot', width, height, camera, priorSizes, shaderTime });
          return { out, mode };
        },
        capture: async ({ canvas, camera, shaderTime }) => {
          asked.push({ side: 'ours', ...canvas, camera, shaderTime });
          return blankPng(canvas);
        },
        checkLive,
        rebuild: resizeFrames?.rebuild,
        save,
        session: (work) => work(null, null),
        outDir: dir,
      }
    );
    return { rows, asked };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe('diffViews', () => {
  it('keeps the same instant across both renderers and the fresh and live views', async () => {
    let live;
    const { asked } = await diffStubbed({
      forms: { shaderTime: 3.2 },
      checkLive: async (scene) => {
        live = scene;
        return [];
      },
    });
    expect(new Set(asked.map((view) => view.shaderTime))).toEqual(new Set([3.2]));
    expect(live.shaderTime).toBe(3.2);
  });

  it('asks both sides for the same size and camera in each view', async () => {
    const { asked } = await diffStubbed();
    const viewsOf = (side) =>
      asked
        .filter((view) => view.side === side)
        .map(({ width, height, camera }) => ({ width, height, camera }));
    const godot = viewsOf('godot');
    const ours = viewsOf('ours');
    expect(ours).toEqual(godot);
  });

  it('covers several sizes at the opening pose and several angles at the default size', async () => {
    const { asked } = await diffStubbed();
    const godot = asked.filter(({ side }) => side === 'godot');
    expect(new Set(godot.map(({ width, height }) => `${width}x${height}`)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(godot.map(({ camera }) => String(camera))).size).toBeGreaterThanOrEqual(4);
  });

  it('labels each view, so its PNGs and its row name the view', async () => {
    const { rows } = await diffStubbed();
    const labels = rows.map(({ label }) => label);
    expect(labels[0]).toBe('s');
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('adds a row per fresh-frame check after the views', async () => {
    const { rows } = await diffStubbed({ checkLive: async () => [{ check: 'orbit', changedPixels: 7 }] });
    expect(rows.at(-1)).toEqual({ label: 's orbit', freshFrame: { changedPixels: 7 } });
  });

  it.each([false, true])('keeps a 3D resize stale if Godot draws the same frame (keep=%s)', async (keep) => {
    const start = { width: 8, height: 7 };
    const size = { width: 5, height: 4 };
    const check = 'resize to 5x4';
    const fresh = blankPng(size);
    const live = markedPng(size, 10);
    const { diff, changedPixels } = compareImages(fresh, live, { diff: true });
    const { rows, asked } = await diffStubbed({
      forms: { keep },
      checkLive: async (_scene, record) => {
        record({ check, fresh, live, diff, sizes: [start, size] });
        return [{ check, changedPixels }];
      },
    });
    expect(asked.at(-2)).toMatchObject({ side: 'godot', ...size, priorSizes: [] });
    expect(asked.at(-1)).toMatchObject({ side: 'godot', ...size, priorSizes: [start] });
    expect(rows.at(-3)).toMatchObject({ label: 's@pinned-5x4', changedPixels: 0 });
    expect(rows.at(-2)).toMatchObject({ label: 's@live-5x4', changedPixels: 1 });
    expect(rows.at(-1)).toEqual({ label: 's resize to 5x4', freshFrame: { changedPixels: 1 } });
  });

  it('saves a size mismatch without comparing a live picture of the wrong size to Godot', async () => {
    const start = { width: 8, height: 7 };
    const size = { width: 5, height: 4 };
    const check = 'resize to 5x4';
    const { rows, asked } = await diffStubbed({
      forms: { keep: true },
      checkLive: async (_scene, record) => {
        record({ check, fresh: blankPng(size), live: blankPng(start), sizes: [start, size] });
        return [{ check, sizeMismatch: 'fresh 5x4 versus live 8x7' }];
      },
    });
    expect(asked.some((view) => view.priorSizes)).toBe(false);
    expect(rows.at(-1).freshFrame.sizeMismatch).toBe('fresh 5x4 versus live 8x7');
  });

  it('reports a failed write beside the original pixel count', async () => {
    const { rows } = await diffStubbed({
      forms: { keep: true },
      checkLive: async (_scene, record) => {
        record({ check: 'orbit' });
        return [{ check: 'orbit', changedPixels: 7 }];
      },
      save: async () => {
        throw new Error('disk full');
      },
    });
    expect(rows.at(-2)).toEqual({ label: 's save orbit', failed: 'disk full' });
    expect(rows.at(-1)).toEqual({ label: 's orbit', freshFrame: { changedPixels: 7 } });
  });

  it('keeps the views it measured when the fresh-frame checks cannot run', async () => {
    const checkLive = async () => {
      throw new Error('expected a scene that draws at the opening pose');
    };
    const { rows } = await diffStubbed({ checkLive });
    expect(rows.at(-2).changedPixels).toBe(0);
    expect(rows.at(-1)).toEqual({
      label: 's fresh frames',
      failed: 'expected a scene that draws at the opening pose',
    });
  });

  it('keeps the other views when one view cannot render, and names the one that failed', async () => {
    const { rows } = await diffStubbed({ failingView: 'behind' });
    expect(rows.find(({ label }) => label === 's@behind')).toEqual({
      label: 's@behind',
      failed: 'Godot produced no image',
    });
    expect(rows.find(({ label }) => label === 's@above').changedPixels).toBe(0);
  });

  it('opens the fresh-frame checks on the scene with the same --set writes', async () => {
    const hostCalls = [{ path: '/root/S', property: 'visible', text: 'false' }];
    let asked = null;
    await diffStubbed({
      hostCalls,
      checkLive: async (scene) => {
        asked = scene;
        return [];
      },
    });
    expect(asked).toMatchObject({ fixture: 's.tscn', hostCalls, mode: '3d', showCollisions: false });
  });

  it('opens the fresh-frame checks with the rendering forms the still views use', async () => {
    const forms = { storedDepthRead: 'fetched' };
    let asked = null;
    await diffStubbed({
      forms,
      checkLive: async (scene) => {
        asked = scene;
        return [];
      },
    });
    expect(asked).toMatchObject(forms);
  });

  it('shows collision shapes in the fresh-frame checks when the still views show them', async () => {
    let asked = null;
    await diffStubbed({
      collisions: true,
      checkLive: async (scene) => {
        asked = scene;
        return [];
      },
    });
    expect(asked.showCollisions).toBe(true);
  });

  it('diffs a 2D scene at its project frame alone, then runs the 2D fresh-frame checks', async () => {
    let asked = null;
    const checkLive = async (scene) => {
      asked = scene;
      return [{ check: 'pan and zoom', changedPixels: 0 }];
    };
    const { rows, asked: views } = await diffStubbed({ mode: '2d', checkLive });
    expect(views.filter(({ side }) => side === 'godot')).toHaveLength(1);
    expect(asked.mode).toBe('2d');
    expect(rows.map(({ label }) => label)).toEqual(['s', 's pan and zoom']);
  });

  it('refuses a scene whose mode Godot did not report', async () => {
    const { rows } = await diffStubbed({ mode: null });
    expect(rows.at(-1).failed).toMatch(/--views needs a 2D or 3D scene/);
  });
});

describe('diffViews when Godot also draws a different frame after a resize', () => {
  const size = { width: 5, height: 4 };
  const fresh = markedPng(size, 30);
  const live = markedPng(size, 50);
  const resized = markedPng(size, 49);
  const check = 'resize to 5x4';
  const resize = { directPixels: 1, godotPixels: 1 };
  const sizes = [{ width: 8, height: 7 }, size];

  function compareResize(rebuild) {
    return diffStubbed({
      resizeFrames: { direct: fresh, resized, rebuild },
      checkLive: async (_scene, record) => {
        const { diff, changedPixels } = compareImages(fresh, live, { diff: true });
        record({ check, fresh, live, diff, sizes });
        return [
          { check: 'orbit', changedPixels: 7 },
          { check, changedPixels },
        ];
      },
    });
  }

  it.each([
    ['the live frame', live, 0],
    ['Godot alone, one step from the live frame', resized, 1],
  ])(
    'keeps the orbit and both resize counts when the rebuild matches %s',
    async (_, frame, changedPixels) => {
      const { rows } = await compareResize(async (scene, sequence) => {
        expect(scene.fixture).toBe('s.tscn');
        expect(sequence).toEqual(sizes);
        return frame;
      });
      expect(rows).toContainEqual({ label: 's orbit', freshFrame: { changedPixels: 7 } });
      expect(rows).toContainEqual({ label: 's resize to 5x4', freshFrame: { changedPixels, resize } });
    }
  );

  it('retains the direct-open difference and reports a failed rebuild', async () => {
    const { rows } = await compareResize(async () => {
      throw new Error('No draw after context restoration');
    });
    expect(rows).toContainEqual({ label: 's resize to 5x4', freshFrame: { changedPixels: 1 } });
    expect(rows).toContainEqual({
      label: 's rebuild resize to 5x4',
      failed: 'No draw after context restoration',
    });
  });
});

describe('checkLiveAgainstFresh', () => {
  it('captures both fresh frames before the live view opens', async () => {
    const steps = [];
    const fresh = {
      afterReset: async () => steps.push('fresh after reset'),
      at: async (size) => steps.push(`fresh at ${size.width}x${size.height}`),
    };
    const openLive = async () => {
      steps.push('live view');
      throw new Error('stop at the live view');
    };
    await expect(checkLiveAgainstFresh(fresh, openLive)).rejects.toThrow('stop at the live view');
    const [size] = VIEW_SIZES;
    expect(steps).toEqual(['fresh after reset', `fresh at ${size.width}x${size.height}`, 'live view']);
  });

  it('checks the move against the fresh frame after a reset and the resize against the one at its size', async () => {
    const fresh = { afterReset: freshAfterReset, at: freshAt };

    const checks = await checkLiveAgainstFresh(fresh, async () => ({ ...fakeView(), close: async () => {} }));

    expect(checks.map(({ changedPixels }) => changedPixels)).toEqual([0, 0, 0]);
  });
});
