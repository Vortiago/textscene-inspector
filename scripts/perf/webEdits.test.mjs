// @vitest-environment happy-dom
/* global document, MutationObserver */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { openFixture, shootCanvas } from '../e2e/openFixture.mjs';
import { SCENE_LOAD_STATUS_TESTID, TEXTURE_WORK_STATUS_TESTID } from '../visual/preview/appContract.mjs';
import { driveWeb } from './webEdits.mjs';

vi.mock('../e2e/openFixture.mjs', () => ({ openFixture: vi.fn(), shootCanvas: vi.fn() }));

let now;
beforeEach(() => {
  now = 100;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
function chip(id = TEXTURE_WORK_STATUS_TESTID) {
  const status = document.createElement('span');
  status.dataset.testid = id;
  document.body.append(status);
  return status;
}

// Run the real page functions against the DOM and advance the page clock independently of capture.
async function replay(apply, settle, { before = [], file = 'scene', dependencies = true } = {}) {
  const workspace = mkdtempSync(join(tmpdir(), 'web-edits-'));
  onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
  const size = { width: 20, height: 20 };
  const dispose = vi.fn();
  const page = {
    evaluateHandle: async (start, args) => {
      const clock = await start(args);
      return { evaluate: (read) => read(clock), dispose };
    },
    locator: () => ({ evaluate: (read) => read(size) }),
    viewportSize: () => size,
  };
  vi.stubGlobal('textscene', {
    scene: { setSource: apply },
    uploadResource: dependencies ? apply : undefined,
  });
  const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect').mockClear();
  openFixture.mockResolvedValue({
    page,
    context: { close: vi.fn() },
    diagnostics: { consoleErrors: [], pageErrors: [] },
  });
  shootCanvas.mockImplementation(async (_, name) => {
    if (name !== 'opening') {
      await nextTask();
      await settle?.();
      await nextTask();
      now += 200;
    }
    return Buffer.from(name);
  });
  const edit = [{ label: 'save', file: join(workspace, file), before, contents: Buffer.from('final') }];
  const report = await driveWeb({ version: () => 'test' }, '', {
    workspace,
    scene: join(workspace, 'scene'),
    outDir: join(workspace, 'output'),
    edit,
    initScripts: [],
    onSettled: vi.fn(),
  });
  expect(disconnect).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  return report.edits[0].timing;
}

describe('web edit loading statuses', () => {
  it('can replay root saves on older builds and explains how to replace an unsupported dependency plan', async () => {
    const apply = vi.fn();
    await replay(apply, undefined, { dependencies: false });
    expect(apply).toHaveBeenCalledWith('final');
    await expect(
      replay(apply, undefined, { file: 'textures/ink.tres', dependencies: false })
    ).rejects.toThrow(/res:\/\/textures\/ink.tres.*textscene\.uploadResource.*--pool 4/);
    expect(apply).toHaveBeenCalledOnce();
  });

  it('follows both indicators through a handoff and a later wave, ignoring unrelated removals', async () => {
    let status;
    const timing = await replay(
      () => {
        status = chip(SCENE_LOAD_STATUS_TESTID);
      },
      async () => {
        now = 110;
        status.remove();
        status = chip();
        await nextTask();
        now = 124;
        status.remove();
        await nextTask();
        now = 132;
        const wrapper = document.createElement('section');
        wrapper.append(chip(SCENE_LOAD_STATUS_TESTID));
        document.body.append(wrapper);
        await nextTask();
        now = 148;
        wrapper.remove();
        await nextTask();
        now = 170;
        chip('unrelated').remove();
      }
    );
    expect(timing).toEqual({
      startMs: 100,
      writeOffsetsMs: [0],
      applyMs: [0],
      statusClearMs: 48,
      screenshotMs: 270,
    });
  });

  it('measures a dependency status that appears and clears within one mutation batch', async () => {
    const timing = await replay(
      (path, file) => {
        expect([path, file.name]).toEqual(['res://ink.txt', 'ink.txt']);
        const status = chip();
        now = 103;
        status.remove();
      },
      undefined,
      { file: 'ink.txt' }
    );
    expect(timing).toMatchObject({ statusClearMs: 3, applyMs: [3] });
  });

  it('observes a status chip reused for both indicators without removing the element', async () => {
    let status;
    const timing = await replay(
      () => {
        status = chip(SCENE_LOAD_STATUS_TESTID);
      },
      async () => {
        now = 108;
        status.dataset.testid = TEXTURE_WORK_STATUS_TESTID;
        await nextTask();
        now = 119;
        status.removeAttribute('data-testid');
      }
    );
    expect(timing.statusClearMs).toBe(19);
  });

  it('times a pending status spanning all three writes', async () => {
    let status;
    const before = ['first', 'second'].map((value) => ({ contents: Buffer.from(value), waitMs: 1 }));
    const timing = await replay(
      (value) => {
        if (value === 'first') status = chip();
        now += 20;
      },
      () => {
        now = 173;
        status.remove();
      },
      { before }
    );
    expect(timing).toMatchObject({ writeOffsetsMs: [0, 20, 40], statusClearMs: 73 });
  });

  it.each([0, 1])('ignores an earlier cancellation when the last save is quiet, delay %i', async (waitMs) => {
    const before = [{ contents: Buffer.from('obsolete'), waitMs }];
    const timing = await replay(
      (value) => {
        if (value === 'obsolete') chip().remove();
      },
      undefined,
      { before }
    );
    expect(timing.statusClearMs).toBeNull();
  });

  it('keeps an unobserved clearance distinct from one measured within a single clock tick', async () => {
    expect((await replay(() => {})).statusClearMs).toBeNull();
    expect((await replay(() => chip().remove())).statusClearMs).toBe(0);
  });

  it('returns no clearance if another wave is still pending at capture', async () => {
    const timing = await replay(
      () => chip().remove(),
      () => chip(SCENE_LOAD_STATUS_TESTID)
    );
    expect(timing.statusClearMs).toBeNull();
  });

  it('stops observing even if the screenshot fails', async () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    await expect(
      replay(
        () => chip(),
        () => {
          throw new Error('capture failed');
        }
      )
    ).rejects.toThrow('capture failed');
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
