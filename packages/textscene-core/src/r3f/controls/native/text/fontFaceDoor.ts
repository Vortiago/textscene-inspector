/**
 * The one door through which a font reaches the page: a `FontFace` built from bytes in hand. The
 * scene fonts of `sceneFontLoader.ts` pass it.
 */

/**
 * The CSP-validated door (`default-src 'none'`, no `connect-src` or `font-src`):
 * bytes in hand go to `new FontFace` and `document.fonts.add`, with no fetch of any URL, no worker,
 * eval or WASM. Resolves to `undefined` with no `FontFace`, and rejects only on bytes that are not
 * a font, so `bytes` is a thunk that does not decode where there is no door.
 */
export async function registerFontFace(
  family: string,
  bytes: () => ArrayBuffer,
  descriptors?: FontFaceDescriptors
): Promise<boolean> {
  // Read lazily: a non-DOM environment answers `undefined`, and a late `document.fonts` is still seen.
  const { FontFace: FontFaceCtor } = globalThis as { FontFace?: typeof FontFace };
  const fonts = fontFaceSet();
  if (!FontFaceCtor || !fonts) return false;
  const face = new FontFaceCtor(family, bytes(), descriptors);
  await face.load();
  fonts.add(face);
  return true;
}

/** The page's fonts, or a render worker's own, which its `OffscreenCanvas` draws with. */
function fontFaceSet(): FontFaceSet | undefined {
  const scope = globalThis as { document?: Document; fonts?: FontFaceSet };
  return scope.document?.fonts ?? scope.fonts;
}
