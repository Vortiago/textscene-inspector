import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '../download.mjs';
import { downloadTemplateTree, godotTag } from './templateDownload.mjs';

const VERSION_PY = 'major = 4\nminor = 6\npatch = 3\nstatus = "stable"\n';
const SKY_PATH = 'servers/rendering/renderer_rd/shaders/environment/sky.glsl';
const SKY = 'void main() {}\n';

const CHECKSUMS = {
  tag: '4.6.3-stable',
  files: {
    'version.py': sha256(VERSION_PY),
    [SKY_PATH]: sha256(SKY),
  },
};

/** A fetch of the listed paths of `tree`, the text of each file by its path. */
const fetchFrom = (tree) =>
  vi.fn((url, ref, dest, paths) => {
    for (const path of paths) {
      mkdirSync(dirname(join(dest, path)), { recursive: true });
      writeFileSync(join(dest, path), tree[path]);
    }
  });

describe('godotTag', () => {
  it("reads Godot's release tag from version.py", () => {
    expect(godotTag(VERSION_PY)).toBe('4.6.3-stable');
  });
});

describe('downloadTemplateTree', () => {
  let outDir;
  beforeEach(() => {
    outDir = mkdtempSync(join(tmpdir(), 'templates-'));
  });
  afterEach(() => rmSync(outDir, { recursive: true, force: true }));

  it("fetches Godot's tree once, at the tag, for the listed files alone", () => {
    const fetchTree = fetchFrom({ 'version.py': VERSION_PY, [SKY_PATH]: SKY });
    downloadTemplateTree(CHECKSUMS, outDir, fetchTree);
    expect(fetchTree.mock.calls).toEqual([
      ['https://github.com/godotengine/godot.git', '4.6.3-stable', outDir, ['version.py', SKY_PATH]],
    ]);
  });

  it('refuses a file whose checksum differs, naming the file and both sums', () => {
    const changed = 'void main() { discard; }\n';
    const fetchTree = fetchFrom({ 'version.py': VERSION_PY, [SKY_PATH]: changed });
    expect(() => downloadTemplateTree(CHECKSUMS, outDir, fetchTree)).toThrow(
      `expected sha256 ${sha256(SKY)} for ${SKY_PATH} at 4.6.3-stable, got ${sha256(changed)}`
    );
  });
});
