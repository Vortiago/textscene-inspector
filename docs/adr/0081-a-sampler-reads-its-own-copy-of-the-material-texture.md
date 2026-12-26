# A sampler reads its own copy of the material texture

- Status: Accepted.
- Related: ADR-0072 (Godot's shaders are one module that imports only three), ADR-0076 (Godot's shaders run through one transpiler), ADR-0080 (a shader uniform reaches the GPU as its bits).

## Context

Godot keeps the filter and the repeat of a texture read on the sampler. The shader names them with a hint, or the shader type gives its default (`material_storage.cpp:2454`). One texture can be read by two samplers with two filters.

three r187 keeps the filter, the wrap, the anisotropy, the origin and the colour space on the `Texture`. The GLSL sampler type also follows the texture, so a `usampler2D` over an RGBA8 texture is declared as a `sampler2D`. three uploads only level 0 of a `DataArrayTexture` (`WebGLTextures.js:1229`) and of a `Data3DTexture` (`:1272`), and it has no sampler for a cube array.

## Decision

**Each sampler element reads a copy of the material's texture. The copy shares the texture's image, and holds the sampler's filter, wrap and anisotropy, Godot's top-left origin, and the sRGB view of a `source_color` sampler.**

- `set` takes a three `Texture`, a list of them, or null, as `set_shader_parameter` takes a texture. Null erases the value, as in Godot. The binding keeps one copy per texture while an element reads it, and disposes the copy when no element reads it or when the texture is disposed.
- A copy has its own `Source` over the same image, because three keeps one upload version per `Source` (`WebGLTextures.js:976`). A shared `Source` skips the copy's upload after the texture uploads with another state. Before each render, a sampler node updates its copy after an update of the texture, and then uploads the copy's levels.
- The node of a 2D array or a 3D texture copies each level after the first into its GL texture with `copyTextureToTexture`, before each draw that follows a new version of the texture. This holds for every format. A WebGL renderer only does this, and WebGPU is untested (#1788).
- A material keyed by shader text adds the texture facts that change its GLSL. The node of an integer or cube array sampler carries its `textureBuildKey` before three builds the function body. This includes the integer textures in Godot's templates.
- A sky and a compute pass use the graph key with the shader parameters. An element pass also adds the template volumes (`emitComputePass.ts:291-294`).
- A material can read a sampler without subscribing to its binding. For example, a compute pass reads integer template textures. Each such material keeps its own record of the code it built. A change to that code disposes the material so three rebuilds it.
- When `set` changes the key, the material asks three for the matching program. The read checks for in-place changes that bypass `set`. Both paths report the array as a whole to each pass and copy. If three draws or compiles a disposed material again, it subscribes to later edits. The owner must dispose it again after its last use.
- A material that cannot draw, because a `samplerExternalOES` has no texture, is a `BoundNodeMaterial`: three skips it while it is not `visible`.
- An integer sampler over a texture of normalised or float texels reads each texel's float bits, as Godot's Vulkan driver (Mesa lavapipe) returns them. The texture call reads them back with `floatBitsToInt` or `floatBitsToUint`.
- A sampler array element at a computed index is a call on each element, picked by the index: GLSL ES 3.0 indexes a sampler array by a constant only.
- A `sampler2DShadow(t, s)` read samples a twin node of the template's texture (`comparedTextures.ts`). WebGL reads a depth texture either compared or raw, never both (OpenGL ES 3.0 §3.8.13), so a binding gives the twin the depth to compare, and a depth of one texel while none is bound. The twin keys its program by its node alone, so a swap of the depth keeps the program. It reads the rows as a pass stores them, without three's WebGL flip of a render target (`readAsStored.ts`).
- The port lives in `shaders/uniforms/samplerUniform.ts`, `textureCopies.ts`, `samplerNodes.ts`, `boundMaterial.ts` and `shaders/language/textureCalls.ts`.

## Consequences

- A material texture can be read by two samplers with two filters, as in Godot.
- three keys a GL texture by the image and its sampler state (`WebGLTextures.js:588`). Each copy uploads the image once more, also when two samplers have the same state.
- An integer read of a normalised texture is undefined in Vulkan. The port follows the driver Godot is measured on, and another Vulkan driver can return other values.
- The decision depends on three keeping sampler state on the texture. The texture probes of `pnpm test:shaders:gpu` fail if three moves it, and WebGPU is untested (#1788).
