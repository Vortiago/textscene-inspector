import { looseDeclaredPath } from '../resPath';
/**
 * Generic .tres processor: fetches a Godot resource file through the
 * FileEventBus and parses it into a ParsedResource on the 'resource' bus slot.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { ObjectRef, VariantTag } from '../../godot/project/binaryResourceFormat';
import { binaryResourceBytes, ByteWriter } from '../formats/binaryresource/testing/binaryResourceBytes';
import { pathOfDeclaration } from '../SubResourceResolver';
import { ResourceEventBus } from '../ResourceEventBus';
import { FileEventBus, type FileData } from '../FileEventBus';
import type { ParsedResource } from '../../parser/parsedResource';
import { createTresResourceProcessor } from './createTresResourceProcessor';
import { fixturesDir } from '../../parser/testing/parserKit';
import '../formats/theoravideo/index';
import { theoraPictureSizeOf } from '../formats/theoravideo/parse';
import { ragdollBytes } from '../testing/ragdollBake';

const TILESET_TRES = `[gd_resource type="TileSet" format=3]

[resource]
tile_size = Vector2i(128, 64)
`;

function busWith(data: FileData): FileEventBus {
  return new FileEventBus({ loadResource: async () => data });
}

describe('createTresResourceProcessor', () => {
  it('parses a requested .tres file and emits resource:loaded with the ParsedResource', async () => {
    const file = busWith(TILESET_TRES);
    const eventBus = new ResourceEventBus();
    const processor = createTresResourceProcessor(file, eventBus);

    const loaded = eventBus.once<ParsedResource>('resource', 'loaded', 'res://t.tres', 1000);
    const request = vi.spyOn(file, 'request');
    processor.request('res://t.tres');
    expect(request).toHaveBeenCalledWith('res://t.tres');

    const parsed = await loaded;
    expect(parsed.resourceType).toBe('TileSet');
    expect(processor.getCached('res://t.tres')).toBe(parsed); // identity caching
  });

  it('keeps a binary StyleBoxTexture declaration relative to the loose file that authored it', async () => {
    const path = 'res://widgets/card.res';
    const bytes = binaryResourceBytes({
      strings: ['texture'],
      externals: [{ type: 'Texture2D', path: '../../art/fill.png' }],
      resources: [
        {
          id: 'card',
          type: 'StyleBoxTexture',
          properties: [
            {
              name: 'texture',
              variant: new ByteWriter()
                .u32(VariantTag.Object)
                .u32(ObjectRef.ExternalResourceIndex)
                .u32(0)
                .bytes(),
            },
          ],
        },
      ],
    });
    const file = new FileEventBus({
      loadResource: async () => bytes,
      resolveDeclaredPath: looseDeclaredPath,
    });
    const eventBus = new ResourceEventBus();
    const processor = createTresResourceProcessor(file, eventBus);
    const loaded = eventBus.once<ParsedResource>('resource', 'loaded', path, 1000);
    processor.request(path);
    const box = await loaded;
    expect(box.properties['texture']).toBe('ExtResource("1")');
    expect(pathOfDeclaration(box.extResources[0]!, path)).toBe('../art/fill.png');
  });

  it('reads a requested .gdshader file as a Shader with its code', async () => {
    const file = busWith('shader_type fog;\n');
    const eventBus = new ResourceEventBus();
    const processor = createTresResourceProcessor(file, eventBus);

    const loaded = eventBus.once<ParsedResource>('resource', 'loaded', 'res://fog.gdshader', 1000);
    processor.request('res://fog.gdshader');

    expect(await loaded).toMatchObject({
      resourceType: 'Shader',
      properties: { code: '"shader_type fog;\n"' },
    });
  });

  it('reads a .gdshader in any case as a Shader, as parsedResourcePath routes it (edge case)', async () => {
    const file = busWith('shader_type fog;\n');
    const eventBus = new ResourceEventBus();
    const processor = createTresResourceProcessor(file, eventBus);

    const loaded = eventBus.once<ParsedResource>('resource', 'loaded', 'res://fog.GDShader', 1000);
    processor.request('res://fog.GDShader');

    expect(await loaded).toMatchObject({ resourceType: 'Shader' });
  });

  it('loads the original include text as a ShaderInclude, including quotes and newlines', async () => {
    const code = '#include "sub/common.gdshaderinc"\n';
    const file = busWith(code);
    const eventBus = new ResourceEventBus();
    const processor = createTresResourceProcessor(file, eventBus);
    const path = 'res://ribbon.GDShaderInc';
    const loaded = eventBus.once<ParsedResource>('resource', 'loaded', path, 1000);
    processor.request(path);
    expect(await loaded).toMatchObject({
      resourceType: 'ShaderInclude',
      properties: { code: '"#include \\"sub/common.gdshaderinc\\"\n"' },
    });
  });

  it('reads a binary resource into the same ParsedResource shape', async () => {
    const file = busWith(ragdollBytes('ragdoll_physics.lmbake'));
    const eventBus = new ResourceEventBus();
    const processor = createTresResourceProcessor(file, eventBus);

    const loaded = eventBus.once<ParsedResource>('resource', 'loaded', 'res://ragdoll_physics.lmbake', 1000);
    processor.request('res://ragdoll_physics.lmbake');

    expect((await loaded).resourceType).toBe('LightmapGIData');
  });

  it('emits resource:failed and caches null for malformed content', async () => {
    const file = busWith('not a tres file');
    const eventBus = new ResourceEventBus();
    const processor = createTresResourceProcessor(file, eventBus);

    const failed = eventBus.once<Error>('resource', 'failed', 'res://bad.tres', 1000);
    processor.request('res://bad.tres');

    await expect(failed).resolves.toBeInstanceOf(Error);
    expect(processor.getCached('res://bad.tres')).toBeNull();
  });

  it('emits resource:failed for text that is not a .tres, such as a .tscn', async () => {
    const file = busWith('[gd_scene format=3]\n\n[node name="Root" type="Node"]\n');
    const eventBus = new ResourceEventBus();
    const processor = createTresResourceProcessor(file, eventBus);

    const failed = eventBus.once<Error>('resource', 'failed', 'res://scene.tscn', 1000);
    processor.request('res://scene.tscn');

    expect((await failed).message).toContain('missing [gd_resource] header type');
    expect(processor.isLoading('res://scene.tscn')).toBe(false);
  });

  it('emits resource:failed for bytes that are no binary resource', async () => {
    const file = busWith(new ArrayBuffer(4));
    const eventBus = new ResourceEventBus();
    const processor = createTresResourceProcessor(file, eventBus);

    const failed = eventBus.once<Error>('resource', 'failed', 'res://theme.res', 1000);
    processor.request('res://theme.res');

    expect((await failed).message).toBe(
      'expected a binary resource starting with RSRC, got "\\u0000\\u0000\\u0000\\u0000"'
    );
    expect(processor.getCached('res://theme.res')).toBeNull();
  });
});

describe('createTresResourceProcessor on an .ogv file', () => {
  it('reads the Theora picture size of the clip into a VideoStreamTheora', async () => {
    const clip = readFileSync(resolve(fixturesDir(), 'video', 'clip-64x48.ogv'));
    const file = busWith(clip.buffer.slice(clip.byteOffset, clip.byteOffset + clip.byteLength));
    const eventBus = new ResourceEventBus();
    const processor = createTresResourceProcessor(file, eventBus);

    const loaded = eventBus.once<ParsedResource>('resource', 'loaded', 'res://v/clip.ogv', 1000);
    processor.request('res://v/clip.ogv');

    expect(theoraPictureSizeOf(await loaded)).toEqual({ x: 64, y: 48 });
  });
});
