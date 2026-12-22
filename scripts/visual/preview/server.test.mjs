import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { killPreviewGroup, startPreview, waitForServer } from './server.mjs';

let root;
vi.mock('./paths.mjs', () => ({
  get REPO_ROOT() {
    return root;
  },
}));

function previews({ onTestFinished }) {
  const directory = mkdtempSync(join(tmpdir(), 'preview-roots-'));
  const children = [];
  onTestFinished(async () => {
    await Promise.all(children.map((proc) => killPreviewGroup(proc)));
    rmSync(directory, { recursive: true, force: true });
  });
  function serve(name, port, strict = false) {
    root = join(directory, name);
    const dist = join(root, 'apps/textscene-web/dist');
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(dist, 'index.html'), name);
    const proc = startPreview(port, undefined, strict);
    children.push(proc);
    return waitForServer(proc, port, 'VISUAL_PORT');
  }
  return serve;
}

it('rejects an occupied explicit port even if it serves a valid build', async (context) => {
  const serve = previews(context);
  const url = await serve('first', 0);
  await expect(serve('strict', Number(new URL(url).port), true)).rejects.toThrow(
    /VISUAL_PORT.*already in use/
  );
}, 30000);

it('serves each worktree’s own build on a default collision', async (context) => {
  const serve = previews(context);
  const first = await serve('first', 0);
  const port = Number(new URL(first).port);
  const second = await serve('second', port);
  expect(second).not.toBe(first);
  expect(await (await fetch(first)).text()).toBe('first');
  expect(await (await fetch(second)).text()).toBe('second');
}, 30000);
