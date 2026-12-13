/**
 * Godot's text resource formats: the extensions its text loader and saver recognise, and the one
 * test for them. `.tscn` and `.tres` are one grammar: a `.tres` carries its type in the
 * `[gd_resource]` header, and a `[sub_resource]` block gets the validators a resource file gets.
 * Every consumer asks here rather than spell out a set, an `endsWith` pair or an `extname()` lookup.
 */

/**
 * The two extensions, dotted, in the order `ResourceFormatLoaderText::get_recognized_extensions`
 * pushes them (resource_format_text.cpp:1482-1484). The saver picks between them by whether the
 * resource is a PackedScene (:2226-2230). Dotted because `recognize_path` prepends the `.` to each
 * extension before comparing (resource_loader.cpp:71-74).
 */
export const GODOT_TEXT_RESOURCE_EXTENSIONS = ['.tscn', '.tres'] as const;

/** The text extension a resource that is not a PackedScene takes. */
export const GODOT_TEXT_RESOURCE_FILE_EXTENSION: (typeof GODOT_TEXT_RESOURCE_EXTENSIONS)[number] = '.tres';

/**
 * Whether `path` names a Godot text resource, case-insensitive like Godot: `recognize_path` compares with
 * `nocasecmp_to` (resource_loader.cpp:73) and the text loader lowercases the extension (resource_format_text.cpp:1552).
 * A suffix test, not an extension lookup: `String::get_extension` has no leading-dot special case
 * (ustring.cpp:5037-5043), so `.tscn` has extension `tscn` to Godot, where Node's `extname('.tscn')` returns `''`.
 */
export function isGodotTextResourcePath(path: string): boolean {
  const lower = path.toLowerCase();
  return GODOT_TEXT_RESOURCE_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

/**
 * The extension of a shader saved as its own file, which Godot loads as a `Shader` whose code is the
 * file's text (`ResourceFormatLoaderShader`, shader.cpp:308-338).
 */
export const GODOT_SHADER_EXTENSION = '.gdshader';

/** The loader of a ShaderInclude also takes the entire file as its code (shader_include.cpp:123). */
export const GODOT_SHADER_INCLUDE_EXTENSION = '.gdshaderinc';

export function shaderFileClass(extension: string | null): 'Shader' | 'ShaderInclude' | undefined {
  if (extension === GODOT_SHADER_EXTENSION) return 'Shader';
  if (extension === GODOT_SHADER_INCLUDE_EXTENSION) return 'ShaderInclude';
  return undefined;
}

/**
 * An **Import sidecar**'s suffix. The importer opens an asset's sidecar at the asset path plus this
 * (`FileAccess::open(p_path + ".import", …)`, resource_importer.cpp:45), so the pair is a plain suffix.
 */
export const IMPORT_SIDECAR_SUFFIX = '.import';

/** The **Import sidecar** of the asset at `assetPath`. */
export function importSidecarPath(assetPath: string): string {
  return assetPath + IMPORT_SIDECAR_SUFFIX;
}

/** An **Unwrap cache**'s suffix: the importer reads it at the source path plus this (`resource_importer_scene.cpp:3249`). */
export const UNWRAP_CACHE_SUFFIX = '.unwrap_cache';

/** The **Unwrap cache** of the asset at `assetPath`. */
export function unwrapCachePath(assetPath: string): string {
  return assetPath + UNWRAP_CACHE_SUFFIX;
}
