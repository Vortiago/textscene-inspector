/**
 * The watcher globs match the files the linter reads, in every case the importer accepts. Matched with `glob`, the
 * extension's own glob library, over a real directory: like VS Code's matcher, it expands a brace's alternatives and
 * reads a character class inside one.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { globSync } from 'glob';
import type { Uri } from 'vscode';
import {
  ANY_PATH_PATTERN,
  isResourceFile,
  RESOURCE_FILES_PATTERN,
  SCAN_STOP_FILES_PATTERN,
} from './watchPatterns';
import { LOADED_FILE_EXTENSIONS } from '@textscene/core/resources/resourceProviderUtils';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'watch-patterns-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** `dot` matches a name that starts with a dot, as the `*` of VS Code does (`vscode:glob.ts:48`, `:56`). */
function matched(pattern: string, files: readonly string[], { dot = false } = {}): string[] {
  for (const file of files) {
    mkdirSync(join(root, dirname(file)), { recursive: true });
    writeFileSync(join(root, file), '');
  }
  return globSync(pattern, { cwd: root, posix: true, dot }).sort();
}

describe('isResourceFile', () => {
  const isResource = (path: string) => isResourceFile({ path } as Uri);

  it('is true for a file that a scene loads, its extension in any case', () => {
    expect(isResource('/workspace/a/tree.Glb')).toBe(true);
  });

  it('is false for a file that no scene loads', () => {
    expect(isResource('/workspace/a/notes.txt')).toBe(false);
  });

  it('is true for the files RESOURCE_FILES_PATTERN matches, and for no other', () => {
    const files = [
      'a/tree.Glb',
      'a/icon.png.import',
      'a/tree.glbx',
      'a/override.cfg',
      'a/project.godot',
      'glb',
    ];

    expect(files.filter((file) => isResource(`/workspace/${file}`)).sort()).toEqual(
      matched(RESOURCE_FILES_PATTERN, files)
    );
  });

  it('is false for a file whose folder alone has the extension of a resource', () => {
    expect(isResourceFile({ path: '/workspace/ship.glb/notes.txt' } as Uri)).toBe(false);
  });

  it('is true for a file whose name is the extension alone', () => {
    const file = 'models/.glb';
    expect(isResourceFile({ path: `/workspace/${file}` } as Uri)).toBe(true);
    expect(matched(RESOURCE_FILES_PATTERN, [file], { dot: true })).toEqual([file]);
  });
});

describe('RESOURCE_FILES_PATTERN', () => {
  it('matches a glTF file in any case, mixed case included', () => {
    // One base name per spelling: a case-insensitive disk (macOS, Windows) keeps `tree.glb` and `TREE.GLB` as one file.
    const files = ['models/a.Glb', 'models/b.glb', 'models/c.GLB', 'models/d.glTF', 'models/e.gltf'];

    expect(matched(RESOURCE_FILES_PATTERN, files)).toEqual([...files].sort());
  });

  it('watches external shader edits independently of the scene', () => {
    const shader = 'materials/fabric.GdShader';
    expect(matched(RESOURCE_FILES_PATTERN, [shader, shader + '.bak'])).toEqual([shader]);
  });

  it('matches no file of another extension', () => {
    expect(matched(RESOURCE_FILES_PATTERN, ['models/tree.glbx', 'notes.txt'])).toEqual([]);
  });

  it('matches a file of every extension a scene can load, in any case', () => {
    const files = LOADED_FILE_EXTENSIONS.flatMap((extension) => [
      `a/lower${extension}`,
      `a/UPPER${extension.toUpperCase()}`,
    ]);

    expect(matched(RESOURCE_FILES_PATTERN, files)).toEqual([...files].sort());
  });

  it('matches the import sidecar, a font and a glTF buffer', () => {
    const files = ['models/ship.glb.import', 'fonts/body.ttf', 'fonts/body.woff2', 'models/ship.bin'];

    expect(matched(RESOURCE_FILES_PATTERN, files)).toEqual([...files].sort());
  });

  it('leaves the project file to its own watcher', () => {
    expect(matched(RESOURCE_FILES_PATTERN, ['project.godot'])).toEqual([]);
  });
});

describe('SCAN_STOP_FILES_PATTERN', () => {
  it('matches a project.godot or a .gdignore at any depth', () => {
    const files = ['addons/x/.gdignore', 'nested/project.godot', 'project.godot'];

    expect(matched(SCAN_STOP_FILES_PATTERN, files)).toEqual([...files].sort());
  });

  it('matches no file that only resembles one', () => {
    expect(matched(SCAN_STOP_FILES_PATTERN, ['addons/x/gdignore.txt', 'project.godot.bak'])).toEqual([]);
  });
});

describe('ANY_PATH_PATTERN', () => {
  it('matches a folder at any depth as well as a file, so the one delete VS Code reports for a folder reaches it', () => {
    const files = ['addons/gltf_ext/ext.gdextension', '.godot/extension_list.cfg'];

    expect(matched(ANY_PATH_PATTERN, files, { dot: true })).toEqual(
      [
        '.godot',
        '.godot/extension_list.cfg',
        'addons',
        'addons/gltf_ext',
        'addons/gltf_ext/ext.gdextension',
      ].sort()
    );
  });
});
