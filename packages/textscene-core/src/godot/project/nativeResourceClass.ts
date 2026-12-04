const CLASS_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
  ['.scn', 'PackedScene'], // packed_scene.h:246
  ['.tscn', 'PackedScene'], // resource_format_text.cpp:1514
  ['.gdshader', 'Shader'], // `shader.cpp:344`
  ['.gdshaderinc', 'ShaderInclude'], // `shader_include.cpp:123`
  ['.ctex', 'CompressedTexture2D'], // `compressed_texture.cpp:488`
  ['.ctex3d', 'CompressedTexture3D'], // `compressed_texture.cpp:672`
  ['.ctexarray', 'CompressedTexture2DArray'], // `compressed_texture.cpp:886`
  ['.ccube', 'CompressedCubemap'],
  ['.ccubearray', 'CompressedCubemapArray'],
  ['.gd', 'GDScript'], // `gdscript.cpp:2927`
  ['.gdc', 'GDScript'],
  ['.ogv', 'VideoStreamTheora'], // `video_stream_theora.cpp:821`
  ['.crt', 'X509Certificate'], // `crypto.cpp:217`
  ['.key', 'CryptoKey'],
  ['.pub', 'CryptoKey'],
  ['.image', 'Image'], // `image_loader.cpp:208`
  ['.po', 'Translation'], // translation_loader_po.cpp:42-43,361-363
  ['.mo', 'Translation'],
  ['.ktx', 'ImageTexture'], // texture_loader_ktx.cpp:579-582
  ['.ktx2', 'ImageTexture'],
  ['.json', 'JSON'], // `json.cpp:1597`
]);

/** @canonical The resource class a native file loader recognizes by extension. */
export function nativeResourceClass(extension: string | null): string | undefined {
  return extension === null ? undefined : CLASS_BY_EXTENSION.get(extension);
}

// resource_importer.cpp:501-524 selects the first highest-priority importer recognizing the file.
const DEFAULT_IMPORT_CLASSES = new Map<string, string>([
  ...extensionsOf('CompressedTexture2D', ['bmp', 'exr', 'hdr', 'jpeg', 'jpg', 'png', 'svg', 'tga', 'webp']),
  ...extensionsOf('PackedScene', ['blend', 'dae', 'escn', 'fbx', 'glb', 'gltf']),
  ...extensionsOf('FontFile', ['fnt', 'font', 'otc', 'otf', 'pfb', 'pfm', 'ttc', 'ttf', 'woff', 'woff2']),
  ['.glsl', 'RDShaderFile'], // resource_importer_shader_file.cpp:55
  ['.mp3', 'AudioStreamMP3'], // resource_importer_mp3.cpp:60
  ['.obj', 'ArrayMesh'], // resource_importer_obj.cpp:694
  ['.ogg', 'AudioStreamOggVorbis'], // resource_importer_ogg_vorbis.cpp:59
  ['.wav', 'AudioStreamWAV'], // resource_importer_wav.cpp:51
]);

function extensionsOf(className: string, extensions: readonly string[]): [string, string][] {
  return extensions.map((ext) => [`.${ext}`, className]);
}

/** @canonical The resource class selected by a fresh Godot import (editor_file_system.cpp:2932-2934). */
export function defaultImportClass(extension: string | null): string | null | undefined {
  if (extension === '.csv') return null; // resource_importer_csv_translation.cpp:50-56
  return extension === null ? undefined : DEFAULT_IMPORT_CLASSES.get(extension);
}
