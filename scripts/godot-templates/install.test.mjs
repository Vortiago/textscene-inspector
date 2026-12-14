import { describe, expect, it } from 'vitest';
import { templateFilesSource, upgradeTemplateFiles } from './install.mjs';
import { sha256 } from './templateDownload.mjs';
import { renderTemplateModule } from './templateFiles.mjs';

describe('templateFilesSource', () => {
  const cached =
    " * The template files of Godot's renderers, unchanged, by their path under their directory,";

  it('reads a Godot source checkout first', () => {
    expect(templateFilesSource({ godotDir: '/src/godot', generated: cached })).toBe('source');
  });

  it('upgrades a file with the original comments when no source is here', () => {
    expect(templateFilesSource({ generated: cached })).toBe('upgrade');
  });

  it('keeps a file a job already wrote when no source is here', () => {
    const generated = renderTemplateModule('4.6.3', [['sky.glsl', '// a\n#[vertex]\n']]);
    expect(templateFilesSource({ generated })).toBe('kept');
  });

  it('downloads from GitHub on a fresh clone with no source', () => {
    expect(templateFilesSource({})).toBe('github');
  });
});

describe('upgradeTemplateFiles', () => {
  const rd = '#[compute]\n#include "file.glsl" // comment\n';
  const gles = '/* header */\n#[vertex]\n';
  const cached = [
    '  "a.glsl": ' + JSON.stringify(rd) + ',',
    '  "gles3/a.glsl": ' + JSON.stringify(gles) + ',',
  ].join('\n');
  const checksums = {
    tag: '4.6.3-stable',
    files: {
      'version.py': sha256('version'),
      'servers/rendering/renderer_rd/shaders/a.glsl': sha256(rd),
      'drivers/gles3/shaders/a.glsl': sha256(gles),
    },
  };

  it('regenerates both renderers offline from a cached module with raw strings', () => {
    const output = upgradeTemplateFiles(cached, checksums);
    expect(output).toContain('Godot 4.6.3');
    expect(output).toContain('"a.glsl": "#[compute]\\n#include \\"file.glsl\\"\\n"');
    expect(output).toContain('"gles3/a.glsl": "\\n#[vertex]\\n"');
  });

  it('upgrades nested Windows paths offline to slash-separated include keys', () => {
    const windows = '  ' + JSON.stringify('effects\\a.glsl') + ': ' + JSON.stringify(rd) + ',';
    const output = upgradeTemplateFiles(windows, {
      tag: checksums.tag,
      files: { 'servers/rendering/renderer_rd/shaders/effects/a.glsl': sha256(rd) },
    });
    expect(output).toBe(renderTemplateModule('4.6.3', [['effects/a.glsl', rd]]));
  });

  it('refuses an incomplete file and a mismatch even inside a comment', () => {
    expect(upgradeTemplateFiles(cached.split('\n')[0], checksums)).toBeUndefined();
    expect(upgradeTemplateFiles(cached.replace('comment', 'changed'), checksums)).toBeUndefined();
  });
});
