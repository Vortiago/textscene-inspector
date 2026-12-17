import { ridOwner, type RidSourceReading } from './resourceRid.js';
import { fmix32, murmur3One32 } from '../math/hashFuncs.js';
import { assignedArray, assignedElement, canAssignTypedElement, type ArrayValue } from './variantCast.js';
import { variantKeyHash } from './variantKeyHash.js';
import { VARIANT_TYPE as T } from './variantType.js';
import type { ContainerType, VariantValue } from './variantValue.js';

type Dictionary = Extract<VariantValue, { type: typeof T.DICTIONARY }>;
type Entry = [VariantValue, VariantValue];

const isUnverifiedScript = (type: ContainerType | undefined): boolean =>
  type !== undefined && 'unverifiedScript' in type;

// Only its validity decides an unverified script, so the reader leaves that side untyped.
const knownType = (type: ContainerType | undefined): ContainerType | undefined =>
  isUnverifiedScript(type) ? undefined : type;

/** The containers of one read, keyed by Godot's Variant equality, with objects told apart by identity. */
export class FileContainers {
  private readonly signatures = new Map<string, number>();
  private readonly instances = new WeakMap<VariantValue, number>();
  private readonly hashes = new WeakMap<VariantValue, number>();
  private readonly ridObjects = new WeakMap<VariantValue, Extract<VariantValue, { type: typeof T.OBJECT }>>();
  private readonly resourceRids = new WeakMap<VariantValue, number | null>();
  private nextId = 0;

  constructor(private readonly ridSourceOf?: RidSourceReading) {}

  private id(signature: unknown): number {
    const text = JSON.stringify(signature);
    let id = this.signatures.get(text);
    if (id === undefined) this.signatures.set(text, (id = ++this.nextId));
    return id;
  }

  private instance(value: VariantValue): number {
    if (value.type === T.OBJECT && value.resource) return this.id(['resource', value.resource.path]);
    let id = this.instances.get(value);
    if (id === undefined) this.instances.set(value, (id = ++this.nextId));
    return id;
  }

  // Godot hashes Object pointers. Preserve their identities symbolically in enclosing hashes.
  private containerHash(type: number, words: number[]): number {
    if (words.some((word) => word < 0)) return -this.id(['object-container-hash', type, words]);
    let hash = murmur3One32(type);
    for (const word of words) hash = murmur3One32(word, hash);
    return fmix32(hash);
  }

  private hash(value: VariantValue): number {
    let hash = this.hashes.get(value) ?? this.resourceRid(value);
    if (hash === undefined) {
      switch (value.type) {
        case T.OBJECT:
          hash = -this.instance(value);
          break;
        case T.ARRAY:
          hash = this.containerHash(
            T.ARRAY,
            value.elements.map((item) => this.hash(item))
          );
          break;
        case T.DICTIONARY:
          hash = this.containerHash(
            T.DICTIONARY,
            value.entries.flatMap(([k, v]) => [this.hash(k), this.hash(v)])
          );
          break;
        default:
          hash = variantKeyHash(value);
      }
      this.hashes.set(value, hash);
    }
    return hash;
  }

  private key(value: VariantValue): number {
    // variant.cpp:3396-3406 makes strings and StringNames interchangeable only as dictionary keys.
    const id = value.type === T.STRING_NAME ? this.id([T.STRING, value.value]) : this.content(value, true);
    return this.id(['key', this.hash(value) || 1, id]);
  }

  private content(value: VariantValue, asKey = false): number {
    const rid = this.resourceRid(value);
    if (rid !== undefined) return this.id(['resource-rid', rid]);
    switch (value.type) {
      case T.ARRAY:
        return this.id([T.ARRAY, value.elements.map((item) => this.content(item))]);
      case T.DICTIONARY: {
        // dictionary.cpp:267-284 compares entries by lookup, while :373-385 hashes them in insertion order.
        const entries = value.entries.map(([k, v]) => [this.key(k), this.content(v)] as const);
        entries.sort(([a], [b]) => a - b);
        return this.id([T.DICTIONARY, entries]);
      }
      case T.OBJECT:
        return this.instance(value);
      case T.FLOAT:
        if (!asKey && Number.isNaN(value.value)) return this.instance(value);
        return this.id([value.type, String(value.value)]);
      case T.INT:
      case T.RID:
        return this.id([value.type, value.exactInteger ?? String(BigInt(value.value))]);
      case T.NIL:
      case T.SIGNAL:
      case T.CALLABLE:
        return this.id([value.type]);
      case T.PACKED_INT64_ARRAY:
        return this.id([
          value.type,
          value.value.map((n, i) => value.exactIntegers?.[i] ?? String(BigInt(n))),
        ]);
      default:
        return this.id([value.type, Array.isArray(value.value) ? value.value.map(String) : value.value]);
    }
  }

  private put(entries: Map<number, Entry>, key: VariantValue, value: VariantValue): void {
    const id = this.key(key);
    const previous = entries.get(id);
    if (previous) previous[1] = value;
    else entries.set(id, [key, value]);
  }

  private readonly element = (value: VariantValue, target?: ContainerType): VariantValue => {
    const stored = assignedElement(value, target);
    if (stored.type === T.RID && value.type === T.OBJECT) this.ridObjects.set(stored, value);
    return stored;
  };

  // Resolved on first hash: the owner read waits on the RID source, which only a key needs.
  private resourceRid(value: VariantValue): number | undefined {
    const object = this.ridObjects.get(value);
    if (!object) return undefined;
    let rid = this.resourceRids.get(value);
    if (rid === undefined) {
      const owner = ridOwner(object, this.ridSourceOf);
      rid = owner ? -this.id(['rid-hash', this.instance(owner)]) : null;
      this.resourceRids.set(value, rid);
    }
    return rid ?? undefined;
  }

  /** `array.assign` (variant_parser.cpp:1407); an unverified script keeps all, as its validity decides. */
  array(value: ArrayValue): VariantValue {
    return isUnverifiedScript(value.elementType) ? value : assignedArray(value, this.element);
  }

  /** `object[key] = v` per entry (variant_parser.cpp:1742), then `dict.assign` (:1324) for known types. */
  dictionary(value: Dictionary): Dictionary {
    if (value.entries.length < 2 && !value.keyType && !value.valueType) return value;
    const source = new Map<number, Entry>();
    for (const [k, v] of value.entries) this.put(source, k, v);
    const entries = [...source.values()];
    return {
      ...value,
      entries: this.assigned(entries, knownType(value.keyType), knownType(value.valueType)),
    };
  }

  /** `dict.assign` (variant_parser.cpp:1324) of a deduplicated dictionary, an unverified script as valid. */
  typed(value: Dictionary): Dictionary {
    return { ...value, entries: this.assigned(value.entries, value.keyType, value.valueType) };
  }

  private assigned(
    entries: Dictionary['entries'],
    keyType?: ContainerType,
    valueType?: ContainerType
  ): Dictionary['entries'] {
    if (!keyType && !valueType) return entries;
    const result = new Map<number, Entry>();
    for (const [k, v] of entries) {
      if (!canAssignTypedElement(k, keyType) || !canAssignTypedElement(v, valueType)) return [];
      this.put(result, this.element(k, keyType), this.element(v, valueType));
    }
    return [...result.values()];
  }
}

export function hasAssignedDictionaryEntries(value: Dictionary, ridSourceOf?: RidSourceReading): boolean {
  return new FileContainers(ridSourceOf).typed(value).entries.length > 0;
}
