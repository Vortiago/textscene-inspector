const CLASS_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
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
  ['.json', 'JSON'], // `json.cpp:1597`
]);

/** @canonical The resource class a native file loader recognizes by extension. */
export function nativeResourceClass(extension: string | null): string | undefined {
  return extension === null ? undefined : CLASS_BY_EXTENSION.get(extension);
}
