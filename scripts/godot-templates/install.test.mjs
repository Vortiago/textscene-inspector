import { describe, expect, it } from 'vitest';
import { templateFilesSource } from './install.mjs';

describe('templateFilesSource', () => {
  it('reads a Godot source checkout first', () => {
    expect(templateFilesSource({ godotDir: '/opt/godot-source', hasGeneratedFile: true })).toBe('source');
  });

  it('keeps a file a job already wrote when no source is here', () => {
    expect(templateFilesSource({ godotDir: undefined, hasGeneratedFile: true })).toBe('kept');
  });

  it('downloads from GitHub on a fresh clone with no source', () => {
    expect(templateFilesSource({ godotDir: undefined, hasGeneratedFile: false })).toBe('github');
  });
});
