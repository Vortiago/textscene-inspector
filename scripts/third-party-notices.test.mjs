import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { GODOT_LICENCE, TEMPLATE_FILES_PATH } from './godot-templates/templateFiles.mjs';
import {
  NOTICE_SOURCES,
  bundledNotices,
  bundledSourceFiles,
  mergedFileInputs,
  writeBundledNotices,
} from './third-party-notices.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const NOTICES = join(REPO_ROOT, 'THIRD-PARTY-NOTICES.md');

const GODOT_COPYRIGHT = NOTICE_SOURCES.find(({ section }) => section === 'Godot Engine').copyright;
const copyrightPairs = (sources) => sources.map(({ section, copyright }) => [section, copyright]);
const COPYRIGHTS = copyrightPairs(NOTICE_SOURCES);
/** The third parties whose code the repository's own sources carry, not an installed package's. */
const SOURCE_COPYRIGHTS = copyrightPairs(NOTICE_SOURCES.filter(({ isInstalled }) => !isInstalled));

/** Trees that can contain derived source, generated files included. Installs and build output excluded. */
const SEARCH_ROOTS = ['packages', 'scripts', 'apps'];
// A downloaded VS Code test install holds 78 MB of JavaScript, and a test workspace holds no source.
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'out',
  '.git',
  'baselines',
  'public',
  '.vscode-test',
  '.vscode-test-web',
  '.test-workspace',
  '.test-workspace-web',
]);
const SOURCE_EXT = /\.(ts|tsx|mjs|js)$/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    // A symlinked directory is not followed: the tree has none, and a link loop would never end.
    if (entry.isDirectory()) walk(full, out);
    else if (SOURCE_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

/** Written only by `sourceFiles`, on its first call. It never clears: the tree is read once per run. */
let sources;

/** Every source file under the search roots, as repo-relative POSIX paths with their text. */
function sourceFiles() {
  sources ??= SEARCH_ROOTS.flatMap((root) => walk(join(REPO_ROOT, root)))
    // The notices test itself holds the pattern, but it is not derived source.
    .filter((file) => file !== resolve(import.meta.filename))
    .map((file) => ({
      path: relative(REPO_ROOT, file).split(sep).join('/'),
      text: readFileSync(file, 'utf8'),
    }));
  return sources;
}

/** Every source file carrying `copyright`, as repo-relative POSIX paths. */
function derivedFiles(copyright) {
  return sourceFiles()
    .filter(({ text }) => copyright.test(text))
    .map(({ path }) => path)
    .sort();
}

describe('THIRD-PARTY-NOTICES.md', () => {
  it('exists at the repo root', () => {
    expect(() => readFileSync(NOTICES, 'utf8')).not.toThrow();
  });

  it('links the notices as a separate asset in the web previewer', () => {
    const web = join(REPO_ROOT, 'apps/textscene-web');
    const html = readFileSync(join(web, 'index.html'), 'utf8');
    const href = /<link rel="license" href="([^"]+)"/.exec(html)?.[1];
    expect(resolve(web, href)).toBe(NOTICES);
  });

  it('carries the full Godot MIT licence text, not just an attribution line', () => {
    const text = readFileSync(NOTICES, 'utf8');
    // A bare copyright line is not a licence grant. The MIT licence requires the permission and
    // warranty clauses.
    expect(text).toMatch(GODOT_COPYRIGHT);
    expect(text).toContain('Permission is hereby granted, free of charge');
    expect(text).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
  });

  it('gives the copyright of a third party a section, since a bundle lists the Godot files by path alone', () => {
    const [, godotFiles] = /### Transcribed source\n([^]*?)### Licence/.exec(readFileSync(NOTICES, 'utf8'));
    const holders = [...godotFiles.matchAll(/^\|.*Copyright \(c\) [\d-]+ ([^:)]+)/gm)].map(
      ([, name]) => name
    );
    expect([...new Set(holders)]).toEqual(['Björn Ottosson']);
  });

  it.each(COPYRIGHTS)('carries the %s copyright line', (_name, copyright) => {
    expect(readFileSync(NOTICES, 'utf8')).toMatch(copyright);
  });

  it.each(SOURCE_COPYRIGHTS)('lists every source file that carries the %s copyright', (_name, copyright) => {
    const text = readFileSync(NOTICES, 'utf8');
    const missing = derivedFiles(copyright).filter((file) => !text.includes(file));
    expect(missing, `add these to THIRD-PARTY-NOTICES.md: ${missing.join(', ')}`).toEqual([]);
  });

  it.each(SOURCE_COPYRIGHTS)(
    'finds %s-derived files at all (the scan is not silently matching nothing)',
    (_name, copyright) => {
      // Without this, a broken file list would make the listing assertion vacuously pass.
      expect(derivedFiles(copyright).length).toBeGreaterThan(0);
    }
  );
});

describe('bundledNotices', () => {
  const notices = readFileSync(NOTICES, 'utf8');
  const godotFile = {
    path: 'packages/textscene-core/src/godot/math/color.ts',
    text: 'Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur',
  };
  const fastlzFile = {
    path: 'packages/textscene-core/src/godot/io/compression/fastlz.ts',
    text: 'Copyright (C) 2005-2020 Ariya Hidayat',
  };
  const plainFile = { path: 'packages/textscene-core/src/parser/utils.ts', text: 'export {};' };

  it('keeps the preamble and drops every section whose code the bundle lacks', () => {
    const text = bundledNotices(notices, [plainFile]);
    expect(text).toContain('# Third-party notices');
    expect(text).not.toContain('## ');
  });

  it('carries the Godot licence and lists the bundled Godot files only', () => {
    const text = bundledNotices(notices, [godotFile, plainFile]);
    expect(text).toContain('## Godot Engine');
    expect(text).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
    expect(text).toContain(`- \`${godotFile.path}\``);
    expect(text).not.toContain('skyShaders.ts');
    expect(text).not.toContain('## Open Sans font');
    expect(text).not.toContain('## Godot shader templates');
  });

  it('keeps every template copyright and the licence terms in a VS Code webview bundle', () => {
    const packageDir = join(REPO_ROOT, 'apps/textscene-vscode');
    const compiled = join(
      REPO_ROOT,
      'packages/textscene-core/dist/shaders/template/templateFiles.generated.js'
    );
    const webview = { inputs: { [relative(packageDir, compiled)]: {} } };
    const files = bundledSourceFiles(mergedFileInputs([webview]), {
      packageDir,
      ownSourceDir: join(packageDir, 'src'),
    });
    const text = bundledNotices(notices, files);
    const [source] = readFileSync(TEMPLATE_FILES_PATH, 'utf8').split(GODOT_LICENCE);
    for (const [, line] of source.matchAll(/^ \* (Copyright\b.*)$/gm)) expect(text).toContain(line);
    expect(text).toContain('## Activision fast filter coefficients');
    expect(text).toContain('## Godot shader templates');
    expect(text).toContain('NVIDIA FXAA 3.11 by TIMOTHY LOTTES');
    expect(text).toContain('OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.');
    expect(text).toContain('Copyright (c) 2017 Simon Rodriguez');
    expect(text).toContain('BakingLab/ACES.hlsl');
    expect(text).toContain('Copyright(c) 2016-2022 Panos Karabelas');
    expect(text).toContain('Copyright (c) 2016, Intel Corporation');
    expect(text).toContain('Copyright (c) 2016 Advanced Micro Devices');
    expect(text).toContain('Copyright (C) 2013 Jorge Jimenez');
  });

  it('carries a section whole when the bundle holds code from it', () => {
    const text = bundledNotices(notices, [fastlzFile]);
    expect(text).toContain('## FastLZ');
    expect(text).toContain('Ariya Hidayat');
    expect(text).not.toContain('## Godot Engine');
  });

  it("carries Bullet's notice when the bundle holds the bounding volume tree", () => {
    const path = 'packages/textscene-core/src/godot/math/dynamicBvh.ts';
    const treeFile = { path, text: readFileSync(join(REPO_ROOT, path), 'utf8') };

    const text = bundledNotices(notices, [treeFile, plainFile]);

    expect(text).toContain('## Bullet Physics');
    expect(text).toContain(`- \`${path}\``);
  });

  it('carries the notice of an installed package whose licence a bundler strips', () => {
    const noiseFile = {
      path: 'node_modules/fastnoise-lite/FastNoiseLite.js',
      text: '// Copyright(c) 2023 Jordan Peck',
    };

    const text = bundledNotices(notices, [noiseFile, plainFile]);

    expect(text).toContain('## FastNoiseLite');
    expect(text).toContain('Jordan Peck');
    expect(text).not.toContain('## Godot Engine');
  });

  it('carries the Brotli decoder notice when the bundle holds the decoder', () => {
    const decoderFile = {
      path: 'node_modules/.pnpm/brotli@2.1.0/node_modules/brotli/dec/decode.js',
      text: '/* Copyright 2013 Google Inc. All Rights Reserved. */',
    };

    const text = bundledNotices(notices, [decoderFile, plainFile]);

    expect(text).toContain('## Brotli decoder');
    expect(text).toContain('Licensed under the Apache License, Version 2.0');
    expect(text).not.toContain('## Godot Engine');
  });

  it('carries the bidi-js notice when the bundle holds the package, whose dist has no copyright line', () => {
    const bidiFile = {
      path: 'node_modules/.pnpm/bidi-js@1.1.0/node_modules/bidi-js/dist/bidi.mjs',
      text: 'function bidiFactory() {\nvar bidi = (function (exports) {',
    };

    const text = bundledNotices(notices, [bidiFile, plainFile]);

    expect(text).toContain('## bidi-js');
    expect(text).toContain('Copyright (c) 2021 Jason Johnston');
    expect(text).not.toContain('## Godot Engine');
  });

  it('carries the font licence when the bundle holds the font', () => {
    const fontFile = {
      path: 'packages/textscene-core/src/r3f/controls/native/text/openSansFontBytes.ts',
      text: '// licence OFL-1.1',
    };

    expect(bundledNotices(notices, [fontFile])).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });
});

describe('bundledSourceFiles', () => {
  const root = mkdtempSync(join(tmpdir(), 'bundled-sources-'));
  afterAll(() => rmSync(root, { recursive: true }));

  function write(path, text) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  write('own/src/index.ts', 'export {};');
  write('core/dist/a.js', 'compiled a');
  write('core/dist/a.js.map', JSON.stringify({ sources: ['../src/a.ts'] }));
  write('core/dist/style.module.css', '.root {}');
  write('node_modules/noise/noise.js', 'noise');
  write('core/src/worker.ts', 'source worker');
  const where = { packageDir: root, ownSourceDir: join(root, 'own/src') };
  const inputs = [
    'own/src/index.ts',
    'core/dist/a.js',
    'core/dist/style.module.css',
    'node_modules/noise/noise.js',
    'core/src/worker.ts',
  ];
  const files = bundledSourceFiles({ inputs: Object.fromEntries(inputs.map((input) => [input, {}])) }, where);
  const pathOf = (inside) => relative(REPO_ROOT, join(root, inside));

  it('names a compiled file by the source its map gives', () => {
    expect(files).toContainEqual({ path: pathOf('core/src/a.ts'), text: 'compiled a' });
  });

  it('names a file of the package or of an installed package where it stands', () => {
    expect(files.map(({ path }) => path)).toEqual(
      expect.arrayContaining([pathOf('own/src/index.ts'), pathOf('node_modules/noise/noise.js')])
    );
  });

  it("names another package's TypeScript where it stands, as a worker bundle reads core's source", () => {
    expect(files).toContainEqual({ path: pathOf('core/src/worker.ts'), text: 'source worker' });
  });

  it('leaves out a stylesheet, which holds no code', () => {
    expect(files.map(({ path }) => path)).not.toContain(pathOf('core/dist/style.module.css'));
  });

  it('fails for a compiled file with no source map, when its path is read', () => {
    write('core/dist/bare.js', 'compiled');
    const [bare] = bundledSourceFiles({ inputs: { 'core/dist/bare.js': {} } }, where);

    expect(bare.text).toBe('compiled');
    expect(() => bare.path).toThrow('expected a source map');
  });
});

describe('writeBundledNotices', () => {
  const root = mkdtempSync(join(tmpdir(), 'written-notices-'));
  afterAll(() => rmSync(root, { recursive: true }));

  it('writes the notices of the bundled code beside the package', () => {
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'src', 'index.ts'), '// Copyright(c) 2023 Jordan Peck');

    writeBundledNotices(
      { inputs: { 'src/index.ts': {} } },
      { packageDir: root, ownSourceDir: join(root, 'src') }
    );

    const notices = readFileSync(join(root, 'THIRD-PARTY-NOTICES.md'), 'utf8');
    expect(notices).toContain('## FastNoiseLite');
    expect(notices).not.toContain('## Godot Engine');
  });
});

describe('mergedFileInputs', () => {
  it('keeps the file inputs of every bundle once', () => {
    const merged = mergedFileInputs([
      { inputs: { 'src/extension.ts': {}, 'src/shared.ts': {} } },
      { inputs: { 'src/shared.ts': {}, 'src/webview/webview.ts': {} } },
    ]);

    expect(Object.keys(merged.inputs)).toEqual([
      'src/extension.ts',
      'src/shared.ts',
      'src/webview/webview.ts',
    ]);
  });

  it("leaves out a plugin's virtual module, which names no file", () => {
    const merged = mergedFileInputs([
      { inputs: { 'texture-worker-source:virtual:texture-worker-source': {}, 'src/webview/webview.ts': {} } },
    ]);

    expect(Object.keys(merged.inputs)).toEqual(['src/webview/webview.ts']);
  });

  it('keeps a Windows input on another drive, whose drive letter is no namespace (edge case)', () => {
    const merged = mergedFileInputs([{ inputs: { 'D:/deps/three/build/three.module.js': {} } }]);

    expect(Object.keys(merged.inputs)).toEqual(['D:/deps/three/build/three.module.js']);
  });
});
