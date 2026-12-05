import { ridOwner, type RidSourceReading } from './resourceRid.js';
import { fmix32, murmur3One32 } from '../math/hashFuncs.js';
import { assignedArray, assignedElement, canAssignTypedElement } from './variantCast.js';
import { variantKeyHash } from './variantKeyHash.js';
import { VARIANT_TYPE as T } from './variantType.js';
import type { ContainerType, VariantValue } from './variantValue.js';

type Dictionary = Extract<VariantValue, { type: typeof T.DICTIONARY }>;
type Entry = [VariantValue, VariantValue];

// node_path.cpp:394-456 stores names and subnames, dropping redundant separators.
function storedPath(path: string): string {
  const [names = '', ...subnames] = path.split(':');
  if (subnames.at(-1) === '') subnames.pop();
  if (subnames.includes('')) return '';
  const absolute = names.startsWith('/') ? '/' : '';
  return [absolute + names.split('/').filter(Boolean).join('/'), ...subnames].join(':');
}

class FileDictionary {
  private readonly signatures = new Map<string, number>();
  private readonly instances = new WeakMap<VariantValue, number>();
  private readonly hashes = new WeakMap<VariantValue, number>();
  private readonly resourceRids = new WeakMap<VariantValue, number>();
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
    let hash = this.hashes.get(value) ?? this.resourceRids.get(value);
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
    const rid = this.resourceRids.get(value);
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

  private path(value: VariantValue): VariantValue {
    return value.type === T.NODE_PATH ? { type: T.NODE_PATH, value: storedPath(value.value) } : value;
  }

  private readonly element = (value: VariantValue, target?: ContainerType): VariantValue => {
    const stored = assignedElement(value, target);
    if (stored.type === T.RID && value.type === T.OBJECT) {
      const owner = ridOwner(value, this.ridSourceOf);
      if (owner) this.resourceRids.set(stored, -this.id(['rid-hash', this.instance(owner)]));
    }
    return this.path(stored);
  };

  private assigned(value: VariantValue): VariantValue {
    if (value.type === T.DICTIONARY) return this.dictionary(value);
    if (value.type !== T.ARRAY) return this.path(value);
    const elements = value.elements.map((item) => this.assigned(item));
    return assignedArray({ ...value, elements }, this.element);
  }

  dictionary(value: Dictionary): Dictionary {
    const source = new Map<number, Entry>();
    for (const [k, v] of value.entries) this.put(source, this.assigned(k), this.assigned(v));
    if (!value.keyType && !value.valueType) return { type: T.DICTIONARY, entries: [...source.values()] };
    const result = new Map<number, Entry>();
    for (const [k, v] of source.values()) {
      if (!canAssignTypedElement(k, value.keyType) || !canAssignTypedElement(v, value.valueType)) {
        return { type: T.DICTIONARY, entries: [] };
      }
      this.put(result, this.element(k, value.keyType), this.element(v, value.valueType));
    }
    return { type: T.DICTIONARY, entries: [...result.values()] };
  }
}

// variant_parser.cpp:1234-1239 assigns the parsed source dictionary to its declared types.
export function hasAssignedDictionaryEntries(value: Dictionary, ridSourceOf?: RidSourceReading): boolean {
  return new FileDictionary(ridSourceOf).dictionary(value).entries.length > 0;
}
