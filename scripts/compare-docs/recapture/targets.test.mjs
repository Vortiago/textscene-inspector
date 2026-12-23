import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { modePath, readRecordedMode, sheetTargets } from './targets.mjs';

const sheet = (body) =>
  `---\ntype: Foo\nimage: unit-a\nfixture: unit-a.tscn\ncamera: Root/Camera3D\n---\n${body}`;
const cameraOf = (targets, image) => new Map(targets).get(image)?.camera;

describe('sheetTargets — the camera an image looks through', () => {
  it('gives an image the sheet camera by default', () => {
    const targets = sheetTargets(
      sheet('<!-- compare: image=unit-b status=done fixture=unit-b.tscn -->'),
      'foo.md'
    );
    expect(cameraOf(targets, 'unit-b')).toBe('Root/Camera3D');
  });

  it('takes a marker camera for its own image only', () => {
    const targets = sheetTargets(
      sheet('<!-- compare: image=unit-b status=done fixture=unit-b.tscn camera=B/Camera3D -->'),
      'foo.md'
    );
    expect(cameraOf(targets, 'unit-b')).toBe('B/Camera3D');
    expect(cameraOf(targets, 'unit-a')).toBe('Root/Camera3D');
  });
});

describe('sheetTargets on a sheet without a visual', () => {
  it('gives no target, since the gallery shows a note and no image', () => {
    expect(sheetTargets(sheet('').replace('type: Foo', 'type: Foo\nvisual: false'), 'foo.md')).toEqual([]);
  });
});

describe('readRecordedMode: the workspace Godot drew a reference in', () => {
  let folder;
  let image;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'recorded-mode-'));
    image = join(folder, 'unit-a-godot.png');
  });

  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it.each(['2d', '3d'])('reads the %s recorded beside the image', (mode) => {
    writeFileSync(modePath(image), `${mode}\n`);
    expect(readRecordedMode(image)).toBe(mode);
  });

  it('gives null for an image with no record', () => {
    expect(readRecordedMode(image)).toBeNull();
  });

  it('gives null for a record that names no workspace', () => {
    writeFileSync(modePath(image), 'unknown\n');
    expect(readRecordedMode(image)).toBeNull();
  });
});
