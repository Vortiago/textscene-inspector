import { recordPropertyWrites } from './writeRevisions.js';

/** The writers whose values lie over the file, lowest first: the host's `set`, then the animated patch. */
const WRITE_LAYERS = ['host', 'animated'] as const;

export type WriteLayer = (typeof WRITE_LAYERS)[number];

/** Property name to Variant text, in the order Godot runs the setters. */
export type PropertyTexts = Readonly<Record<string, string>>;

/** By live path, each layer's texts in order. A write gives a new map that keeps the other entries. */
export type SceneWrites = ReadonlyMap<string, PropertyTexts>;
export type WrittenProperties = readonly (readonly [property: string, text: string])[];

const NO_WRITES: SceneWrites = new Map();

/** The writes of every layer, kept as Variant text by live path. */
export class WriteStore {
  /** Written only by `write` and `clear`. */
  private readonly layers = new Map<WriteLayer, Map<string, Map<string, string>>>();
  /** Written only by `write` and `clear`: the laid texts, replaced as a whole on each change. */
  private laid: SceneWrites = NO_WRITES;

  /** One setter can affect a whole inheritance chain. Publish the writes together in one new map. */
  write(
    layer: WriteLayer,
    path: string,
    written: WrittenProperties,
    related?: ReadonlyMap<string, WrittenProperties>
  ): void {
    const next = new Map(this.laid);
    if (related) for (const [other, texts] of related) this.writePath(next, layer, other, texts);
    this.writePath(next, layer, path, written);
    this.laid = next;
  }

  /** A rewritten property moves last, as its setter runs last. */
  private writePath(
    next: Map<string, PropertyTexts>,
    layer: WriteLayer,
    path: string,
    written: WrittenProperties
  ): void {
    let byPath = this.layers.get(layer);
    if (!byPath) this.layers.set(layer, (byPath = new Map()));
    let texts = byPath.get(path);
    if (!texts) byPath.set(path, (texts = new Map()));
    for (const [property, text] of written) {
      texts.delete(property);
      texts.set(property, text);
    }
    const previous = this.laid.get(path);
    const laid = this.layEach(path);
    recordPropertyWrites(previous, laid, written);
    next.set(path, laid);
  }

  current(): SceneWrites {
    return this.laid;
  }

  clear(): void {
    this.layers.clear();
    this.laid = NO_WRITES;
  }

  private layEach(path: string): PropertyTexts {
    const texts: Record<string, string> = {};
    for (const layer of WRITE_LAYERS) {
      for (const [property, text] of this.layers.get(layer)?.get(path) ?? []) {
        delete texts[property];
        texts[property] = text;
      }
    }
    return Object.freeze(texts);
  }
}
