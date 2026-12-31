import type * as THREE from 'three';

/** `render_forward_clustered.cpp:365-373` */
export type DebugReplacement = 'lighting' | 'overdraw' | 'shadow-splits';

/** How a viewport's debug mode draws its surfaces. */
export type DebugSurfaces = 'own' | 'lines' | DebugReplacement;

/** The material of a replacement, and what frees its whole build. */
export interface BuiltReplacement {
  readonly material: THREE.Material;
  readonly dispose: () => void;
}

type BuildReplacement = (replacement: DebugReplacement) => BuiltReplacement;

/** A surface's replacements, each built by its first draw. */
interface Replacements {
  readonly build: BuildReplacement;
  readonly built: Map<DebugReplacement, BuiltReplacement>;
}

/** Written only by `setDebugReplacements`. An entry goes with its material. */
// eslint-disable-next-line no-restricted-syntax -- `setDebugReplacements` writes it, so no read builds a value and perObject does not fit.
const replacementsOf = new WeakMap<THREE.Material, Replacements>();

/** Each replacement's surface material. Written only by `builtReplacement`. */
// eslint-disable-next-line no-restricted-syntax -- `builtReplacement` writes it, so no read builds a value and perObject does not fit.
const replacedMaterials = new WeakMap<THREE.Material, THREE.Material>();

/** The surface materials and their prepass copies. Written only by `drawInWireframe` and `copyWireframe`. */
const wireframeMaterials = new WeakSet<THREE.Material>();

/** Written only by `drawWithDebugSurfaces`, around one viewport's draw. */
let surfacesUnderWay: DebugSurfaces = 'own';

/** Lets a debug mode draw `material`'s surfaces with what `build` gives, which goes with `material`. */
export function setDebugReplacements(material: THREE.Material, build: BuildReplacement): void {
  const built = new Map<DebugReplacement, BuiltReplacement>();
  replacementsOf.set(material, { build, built });
  material.addEventListener('dispose', () => {
    built.forEach((replacement) => replacement.dispose());
    built.clear();
  });
}

/** Lets the Wireframe mode draw `material`'s triangles as lines. */
export function drawInWireframe(material: THREE.Material): void {
  wireframeMaterials.add(material);
}

/** Draws `to` as lines in the Wireframe mode where `from` does. */
export function copyWireframe(from: THREE.Material, to: THREE.Material): void {
  if (wireframeMaterials.has(from)) wireframeMaterials.add(to);
}

/**
 * Runs `draw` on `arg` with `surfaces` as the debug mode of its surfaces. Only a world draw calls it.
 * @perFrame
 */
export function drawWithDebugSurfaces<A, T>(surfaces: DebugSurfaces, draw: (arg: A) => T, arg: A): T {
  const outer = surfacesUnderWay;
  surfacesUnderWay = surfaces;
  try {
    return draw(arg);
  } finally {
    surfacesUnderWay = outer;
  }
}

/** @perFrame */
function replacementUnderWay(): DebugReplacement | null {
  return surfacesUnderWay === 'own' || surfacesUnderWay === 'lines' ? null : surfacesUnderWay;
}

/**
 * Whether the world draw under way replaces its surfaces' materials.
 * @perFrame
 */
export const drawsReplacements = (): boolean => replacementUnderWay() !== null;

/**
 * The material that draws `material`'s surfaces in the world draw under way: itself, or its replacement.
 * @canonical The material a debug mode draws a surface with
 * @perFrame
 */
export function drawnMaterialOf(material: THREE.Material): THREE.Material {
  const replacement = replacementUnderWay();
  const replacements = replacement && replacementsOf.get(material);
  return replacements ? builtReplacement(material, replacements, replacement!) : material;
}

/** @perFrame */
function builtReplacement(
  surface: THREE.Material,
  { build, built }: Replacements,
  replacement: DebugReplacement
): THREE.Material {
  let held = built.get(replacement);
  if (!held) {
    held = build(replacement);
    built.set(replacement, held);
    replacedMaterials.set(held.material, surface);
  }
  return held.material;
}

/**
 * The surface's own material where `material` replaces it, else `material`.
 * @perFrame
 */
export function replacedMaterialOf(material: THREE.Material): THREE.Material {
  return replacedMaterials.get(material) ?? material;
}

/** Whether the debug mode under way draws `material` as lines. @perFrame */
export function drawsDebugLines(material: THREE.Material): boolean {
  return surfacesUnderWay === 'lines' && wireframeMaterials.has(material);
}

/**
 * `render_forward_clustered.cpp:1123`
 * @canonical Whether the debug mode under way draws every surface in the alpha pass
 * @perFrame
 */
export const debugModeForcesAlphaPass = (): boolean => surfacesUnderWay === 'overdraw';
