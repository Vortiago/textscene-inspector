import type { RidSourceReading } from './resourceRid.js';
import { FileContainers } from './fileContainers.js';
import { VARIANT_TYPE, variantTypeName } from './variantType.js';
import {
  COMPONENT_COUNTS,
  NIL_VALUE,
  nodePathValue,
  type ComponentType,
  type ContainerType,
  type PackedNumberType,
  type ResourceReference,
  type VariantValue,
} from './variantValue.js';
import { GodotError, ParseError, refusalOf } from './parseError.js';
import { narrowFloatToInt32 } from './intReader.js';
import { narrowFloatToInt64, toInt32 } from './intWidth.js';
import {
  EXPECTED_TAG_OPEN,
  expectedValue,
  Tokens,
  UNTERMINATED_STRING,
  VALUE_STARTS,
  type GodotStream,
  type Token,
} from './tokens.js';

const T = VARIANT_TYPE;

/** `stor_fix`: the identifiers a number slot reads as a number, or undefined. */
function namedNumber(text: string): number | undefined {
  if (text === 'inf') return Infinity;
  if (text === '-inf' || text === 'inf_neg') return -Infinity;
  if (text === 'nan') return NaN;
  return undefined;
}

/** How a constructor argument is stored: `real_t` and `float` are single precision. */
type Store = 'real' | 'int32' | 'int64' | 'uint8' | 'double';

/** `(int64_t)` of an infinity or a NaN is INT64_MIN on x86, whose low 8 bits are 0. */
function truncated(value: number): bigint {
  return Number.isFinite(value) ? BigInt(Math.trunc(value)) : 0n;
}

function stored(value: number, isFloat: boolean, store: Store): number {
  switch (store) {
    case 'real':
      return Math.fround(value);
    case 'double':
      return value;
    case 'int64':
      return isFloat ? narrowFloatToInt64(value) : value;
    case 'int32':
      return isFloat ? narrowFloatToInt32(value) : toInt32(value);
    case 'uint8':
      return Number(BigInt.asUintN(8, truncated(value)));
  }
}

const COMPONENT_STORES: Readonly<Record<ComponentType, Store>> = {
  [T.VECTOR2]: 'real',
  [T.VECTOR2I]: 'int32',
  [T.RECT2]: 'real',
  [T.RECT2I]: 'int32',
  [T.VECTOR3]: 'real',
  [T.VECTOR3I]: 'int32',
  [T.TRANSFORM2D]: 'real',
  [T.VECTOR4]: 'real',
  [T.VECTOR4I]: 'int32',
  [T.PLANE]: 'real',
  [T.QUATERNION]: 'real',
  [T.AABB]: 'real',
  [T.BASIS]: 'real',
  [T.TRANSFORM3D]: 'real',
  [T.PROJECTION]: 'real',
  [T.COLOR]: 'real',
};

/** Each constructor name the parser reads, the compatibility spellings included. */
const COMPONENT_CONSTRUCTORS: Readonly<Record<string, ComponentType>> = {
  Vector2: T.VECTOR2,
  Vector2i: T.VECTOR2I,
  Rect2: T.RECT2,
  Rect2i: T.RECT2I,
  Vector3: T.VECTOR3,
  Vector3i: T.VECTOR3I,
  Vector4: T.VECTOR4,
  Vector4i: T.VECTOR4I,
  Transform2D: T.TRANSFORM2D,
  Matrix32: T.TRANSFORM2D,
  Plane: T.PLANE,
  Quaternion: T.QUATERNION,
  Quat: T.QUATERNION,
  AABB: T.AABB,
  Rect3: T.AABB,
  Basis: T.BASIS,
  Matrix3: T.BASIS,
  Transform3D: T.TRANSFORM3D,
  Transform: T.TRANSFORM3D,
  Projection: T.PROJECTION,
  Color: T.COLOR,
};

const PACKED_CONSTRUCTORS: Readonly<Record<string, { type: PackedNumberType; store: Store }>> = {
  PackedInt32Array: { type: T.PACKED_INT32_ARRAY, store: 'int32' },
  PackedIntArray: { type: T.PACKED_INT32_ARRAY, store: 'int32' },
  PoolIntArray: { type: T.PACKED_INT32_ARRAY, store: 'int32' },
  IntArray: { type: T.PACKED_INT32_ARRAY, store: 'int32' },
  PackedInt64Array: { type: T.PACKED_INT64_ARRAY, store: 'int64' },
  PackedFloat32Array: { type: T.PACKED_FLOAT32_ARRAY, store: 'real' },
  PackedRealArray: { type: T.PACKED_FLOAT32_ARRAY, store: 'real' },
  PoolRealArray: { type: T.PACKED_FLOAT32_ARRAY, store: 'real' },
  FloatArray: { type: T.PACKED_FLOAT32_ARRAY, store: 'real' },
  PackedFloat64Array: { type: T.PACKED_FLOAT64_ARRAY, store: 'double' },
  PackedVector2Array: { type: T.PACKED_VECTOR2_ARRAY, store: 'real' },
  PoolVector2Array: { type: T.PACKED_VECTOR2_ARRAY, store: 'real' },
  Vector2Array: { type: T.PACKED_VECTOR2_ARRAY, store: 'real' },
  PackedVector3Array: { type: T.PACKED_VECTOR3_ARRAY, store: 'real' },
  PoolVector3Array: { type: T.PACKED_VECTOR3_ARRAY, store: 'real' },
  Vector3Array: { type: T.PACKED_VECTOR3_ARRAY, store: 'real' },
  PackedVector4Array: { type: T.PACKED_VECTOR4_ARRAY, store: 'real' },
  PoolVector4Array: { type: T.PACKED_VECTOR4_ARRAY, store: 'real' },
  Vector4Array: { type: T.PACKED_VECTOR4_ARRAY, store: 'real' },
  PackedColorArray: { type: T.PACKED_COLOR_ARRAY, store: 'real' },
  PoolColorArray: { type: T.PACKED_COLOR_ARRAY, store: 'real' },
  ColorArray: { type: T.PACKED_COLOR_ARRAY, store: 'real' },
};

const BYTE_ARRAY_NAMES = new Set(['PackedByteArray', 'PoolByteArray', 'ByteArray']);
const STRING_ARRAY_NAMES = new Set(['PackedStringArray', 'PoolStringArray', 'StringArray']);

/** The builtin types a typed container names, Nil left out: `variant_parser.cpp:1245-1250`. */
const BUILTIN_TYPES: ReadonlyMap<string, number> = new Map(
  Object.values(VARIANT_TYPE)
    .filter((type) => type !== T.NIL)
    .map((type) => [variantTypeName(type)!, type])
);

/** What the reader asks its caller: which classes exist, and the file a resource id names. */
export interface VariantReading {
  /** Every class exists where it is absent. */
  readonly classExists?: (className: string) => boolean;
  /** The file an `ExtResource` or a `SubResource` id names. Absent reads the id as a path. */
  readonly resourceOf?: (kind: 'ExtResource' | 'SubResource', id: string) => ResourceReference | null;
  readonly resourceAt?: (path: string) => ResourceReference | null;
  readonly ridSourceOf?: RidSourceReading;
  readonly isScript?: (resource: ResourceReference) => boolean;
  /** Observes a Resource path read and the offset of its closing token. */
  readonly onResourcePath?: (resource: ResourceReference, closingAt: number) => void;
  /** The stream the text comes from. Absent reads it as a file's. */
  readonly stream?: GodotStream;
}

/** The calls a type argument may be, naming a script. A bare `Resource` before `]` or `,` is the class. */
const SCRIPT_TYPE_CALLS = new Set(['Resource', 'SubResource', 'ExtResource']);

export class ValueReader {
  private readonly classExists: (className: string) => boolean;
  private fileContainers: FileContainers | undefined;

  constructor(
    private readonly tokens: Tokens,
    private readonly reading: VariantReading
  ) {
    this.classExists = reading.classExists ?? (() => true);
  }

  // Lazy: most values hold no container, and the containers keep several maps.
  private get containers(): FileContainers {
    return (this.fileContainers ??= new FileContainers(this.reading.ridSourceOf));
  }

  private expect(kind: Token['kind'], message: string): Token {
    const token = this.tokens.next();
    if (token.kind !== kind) throw new ParseError(message);
    return token;
  }

  value(token: Token): VariantValue {
    switch (token.kind) {
      case 'curlyOpen':
        return this.containers.dictionary({ type: T.DICTIONARY, entries: this.dictionaryBody() });
      case 'bracketOpen':
        return { type: T.ARRAY, elements: this.arrayBody() };
      case 'identifier':
        return this.identified(token.text);
      case 'number':
        if (token.integer64 !== undefined) {
          return { type: T.INT, value: token.value, exactInteger: String(token.integer64) };
        }
        return { type: token.isFloat ? T.FLOAT : T.INT, value: token.value };
      case 'string':
        return { type: T.STRING, value: token.text };
      case 'stringName':
        return { type: T.STRING_NAME, value: token.text };
      case 'color':
        return { type: T.COLOR, value: token.value };
      default:
        throw new ParseError(expectedValue(token.kind));
    }
  }

  private identified(id: string): VariantValue {
    if (id === 'true' || id === 'false') return { type: T.BOOL, value: id === 'true' };
    if (id === 'null' || id === 'nil') return NIL_VALUE;
    const named = namedNumber(id);
    if (named !== undefined) return { type: T.FLOAT, value: named };
    const component = COMPONENT_CONSTRUCTORS[id];
    if (component !== undefined) return this.components(component);
    const packed = PACKED_CONSTRUCTORS[id];
    if (packed) {
      const exactIntegers: Record<number, string> | undefined = packed.store === 'int64' ? {} : undefined;
      const value = this.numbers(packed.store, 'Expected float in constructor', exactIntegers);
      return exactIntegers && Object.keys(exactIntegers).length
        ? { type: packed.type, value, exactIntegers }
        : { type: packed.type, value };
    }
    if (BYTE_ARRAY_NAMES.has(id)) return { type: T.PACKED_BYTE_ARRAY, value: this.bytes() };
    if (STRING_ARRAY_NAMES.has(id)) return { type: T.PACKED_STRING_ARRAY, value: this.strings() };
    switch (id) {
      case 'NodePath':
        return nodePathValue(this.oneString('Expected string as argument for NodePath()'));
      case 'RID':
        return this.rid();
      case 'Signal':
      case 'Callable':
        this.expect('parenOpen', "Expected '('");
        this.expect('parenClose', "Expected ')'");
        return { type: id === 'Signal' ? T.SIGNAL : T.CALLABLE };
      case 'Object':
        return this.object();
      case 'SubResource':
      case 'ExtResource':
        return this.reading.resourceOf ? this.parsedResource(id) : this.resource();
      case 'Resource':
        return this.resource();
      case 'Dictionary':
        return this.typedDictionary();
      case 'Array':
        return this.typedArray();
    }
    throw new ParseError(`Unexpected identifier '${id}'`);
  }

  private components(type: ComponentType): VariantValue {
    const value = this.numbers(COMPONENT_STORES[type], 'Expected float in constructor');
    const count = COMPONENT_COUNTS[type];
    if (value.length !== count) throw new ParseError(`Expected ${count} arguments for constructor`);
    return { type, value };
  }

  /** `_parse_construct`: numbers in parentheses, `inf` and `nan` among them. */
  private numbers(store: Store, message: string, exactIntegers?: Record<number, string>): number[] {
    this.expect('parenOpen', "Expected '(' in constructor");
    const numbers: number[] = [];
    for (let first = true; ; first = false) {
      if (!first) {
        const separator = this.tokens.next();
        if (separator.kind === 'parenClose') break;
        if (separator.kind !== 'comma') throw new ParseError("Expected ',' or ')' in constructor");
      }
      const token = this.tokens.next();
      if (first && token.kind === 'parenClose') break;
      const number = this.number(token, store, message);
      if (exactIntegers && !Number.isSafeInteger(number)) {
        const exact = token.kind === 'number' ? token.integer64 : undefined;
        exactIntegers[numbers.length] = String(exact ?? BigInt(number));
      }
      numbers.push(number);
    }
    return numbers;
  }

  private number(token: Token, store: Store, message: string): number {
    if (token.kind === 'number') {
      if (token.integer64 !== undefined) {
        if (store === 'int32') return Number(BigInt.asIntN(32, token.integer64));
        if (store === 'uint8') return Number(BigInt.asUintN(8, token.integer64));
      }
      return stored(token.value, token.isFloat, store);
    }
    const named = token.kind === 'identifier' ? namedNumber(token.text) : undefined;
    if (named === undefined) throw new ParseError(message);
    return stored(named, true, store);
  }

  /** `_parse_byte_array`: a base64 string, or a list of numbers (`variant_parser.cpp:592-674`). */
  private bytes(): number[] {
    this.expect('parenOpen', "Expected '(' in constructor");
    let token = this.tokens.next();
    if (token.kind === 'parenClose') return [];
    if (token.kind === 'string') {
      const bytes = base64Bytes(token.text);
      this.expect('parenClose', "Expected ')' in constructor");
      return bytes;
    }
    if (token.kind !== 'number' && token.kind !== 'identifier')
      throw new ParseError('Expected base64 string, or list of numbers in constructor');
    const bytes: number[] = [];
    for (;;) {
      bytes.push(this.number(token, 'uint8', 'Expected number in constructor'));
      const separator = this.tokens.next();
      if (separator.kind === 'parenClose') return bytes;
      if (separator.kind !== 'comma') throw new ParseError("Expected ',' or ')' in constructor");
      token = this.tokens.next();
    }
  }

  private strings(): string[] {
    this.expect('parenOpen', "Expected '('");
    const strings: string[] = [];
    for (let first = true; ; first = false) {
      if (!first) {
        const separator = this.tokens.next();
        if (separator.kind === 'parenClose') break;
        if (separator.kind !== 'comma') throw new ParseError("Expected ',' or ')'");
      }
      const token = this.tokens.next();
      if (token.kind === 'parenClose') break;
      if (token.kind !== 'string') throw new ParseError('Expected string');
      strings.push(token.text);
    }
    return strings;
  }

  private oneString(message: string): string {
    this.expect('parenOpen', "Expected '('");
    const token = this.tokens.next();
    if (token.kind !== 'string') throw new ParseError(message);
    this.expect('parenClose', "Expected ')'");
    return token.text;
  }

  private rid(): VariantValue {
    this.expect('parenOpen', "Expected '('");
    const token = this.tokens.next();
    if (token.kind === 'parenClose') return { type: T.RID, value: 0 };
    if (token.kind !== 'number') throw new ParseError("Expected number as argument or ')'");
    this.expect('parenClose', "Expected ')'");
    // variant_parser.cpp:957 reads a uint64; on x86_64 a FLOAT above its range produces zero.
    const narrowed = token.value >= 2 ** 64 ? 0 : Math.max(-(2 ** 63), Math.trunc(token.value));
    const id = BigInt.asIntN(64, token.integer64 ?? BigInt(narrowed));
    const value = Number(id);
    return Number.isSafeInteger(value)
      ? { type: T.RID, value }
      : { type: T.RID, value, exactInteger: String(id) };
  }

  /** `Object(Class, "property": value, …)` (`variant_parser.cpp:1005-1094`). */
  private object(): VariantValue {
    this.expect('parenOpen', "Expected '('");
    const type = this.tokens.next();
    if (type.kind !== 'identifier') throw new ParseError('Expected identifier with type of object');
    if (!this.classExists(type.text))
      throw new ParseError(`Can't instantiate Object() of type '${type.text}'`);
    this.expect('comma', "Expected ',' after object type");
    const properties: [string, VariantValue][] = [];
    for (let needsComma = false; ;) {
      const token = this.containerToken('Object()');
      if (token.kind === 'parenClose') return { type: T.OBJECT, className: type.text, properties };
      if (needsComma) {
        if (token.kind !== 'comma') throw new ParseError("Expected '}' or ','");
        needsComma = false;
        continue;
      }
      if (token.kind !== 'string') throw new ParseError('Expected property name as string');
      this.expectChecked('colon', "Expected ':'");
      properties.push([token.text, this.value(this.checkedToken())]);
      needsComma = true;
    }
  }

  /** Godot loads the file here (`variant_parser.cpp:1131-1189`). This keeps the reference to load later. */
  private resource(): VariantValue {
    this.expect('parenOpen', "Expected '('");
    const first = this.tokens.next();
    if (first.kind !== 'string') throw new ParseError('Expected string as argument for Resource()');
    let path = first.text;
    let uid = '';
    if (path.startsWith('uid://')) {
      uid = path;
      path = '';
    }
    let token = this.tokens.next();
    if (token.kind === 'comma') {
      const extra = this.tokens.next();
      if (extra.kind !== 'string') throw new ParseError('Expected string in Resource reference');
      if (extra.text.startsWith('uid://')) {
        if (uid) throw new ParseError('Two uid:// paths in one Resource reference');
        uid = extra.text;
      } else {
        if (path) throw new ParseError('Two non-uid paths in one Resource reference');
        path = extra.text;
      }
      token = this.tokens.next();
    }
    if (!path) throw new ParseError(`Can't load resource at path:  with uid: ${uid}`);
    if (token.kind !== 'parenClose') throw new ParseError("Expected ')'");
    const resource = uid ? { path, uid } : { path };
    this.reading.onResourcePath?.(resource, this.tokens.tokenStart.offset);
    const resolved = this.reading.resourceAt ? this.reading.resourceAt(path) : resource;
    return resolved ? { type: T.OBJECT, resource: resolved } : NIL_VALUE;
  }

  /** `ext_func` and `sub_func` (`variant_parser.cpp:1104-1124`): an id the file declares, or null. */
  private parsedResource(kind: 'ExtResource' | 'SubResource'): VariantValue {
    this.expect('parenOpen', "Expected '('");
    const id = this.tokens.next();
    const text = id.kind === 'string' ? id.text : id.kind === 'number' ? String(id.value) : null;
    if (text === null) throw new ParseError(`Expected string or number as ${kind} id`);
    this.expect('parenClose', "Expected ')'");
    const resource = this.reading.resourceOf!(kind, text);
    return resource ? { type: T.OBJECT, resource } : NIL_VALUE;
  }

  /** `variant_parser.cpp:1252-1287`. */
  private containerType(): ContainerType | undefined {
    const token = this.tokens.next();
    if (token.kind !== 'identifier') throw new ParseError('Expected type identifier');
    const builtin = BUILTIN_TYPES.get(token.text);
    if (builtin !== undefined) return { builtin };
    if (SCRIPT_TYPE_CALLS.has(token.text) && this.tokens.opensParen()) return this.scriptType(token);
    return this.classExists(token.text) ? { className: token.text } : undefined;
  }

  // variant_parser.cpp:1366-1369 checks the script before using it as a type.
  private scriptType(call: Token): ContainerType | undefined {
    const value = this.value(call);
    if (value.type === T.OBJECT && value.resource && this.reading.isScript?.(value.resource)) {
      return { unverifiedScript: value.resource };
    }
    return undefined;
  }

  private typedArray(): VariantValue {
    this.expect('bracketOpen', EXPECTED_TAG_OPEN);
    const elementType = this.containerType();
    this.expect('bracketClose', "Expected ']'");
    this.expect('parenOpen', "Expected '('");
    this.expect('bracketOpen', EXPECTED_TAG_OPEN);
    const elements = this.arrayBody();
    this.expect('parenClose', "Expected ')'");
    return elementType
      ? this.containers.array({ type: T.ARRAY, elements, elementType })
      : { type: T.ARRAY, elements };
  }

  private typedDictionary(): VariantValue {
    this.expect('bracketOpen', EXPECTED_TAG_OPEN);
    const keyType = this.containerType();
    this.expect('comma', "Expected ',' after key type");
    const valueType = this.containerType();
    this.expect('bracketClose', "Expected ']'");
    this.expect('parenOpen', "Expected '('");
    this.expect('curlyOpen', "Expected '{'");
    const entries = this.dictionaryBody();
    this.expect('parenClose', "Expected ')'");
    return this.containers.dictionary({
      type: T.DICTIONARY,
      entries,
      ...(keyType ? { keyType } : {}),
      ...(valueType ? { valueType } : {}),
    });
  }

  private arrayBody(): VariantValue[] {
    const elements: VariantValue[] = [];
    for (let needsComma = false; ;) {
      const token = this.containerToken('array');
      if (token.kind === 'bracketClose') return elements;
      if (needsComma) {
        if (token.kind !== 'comma') throw new ParseError("Expected ','");
        needsComma = false;
        continue;
      }
      elements.push(this.value(token));
      needsComma = true;
    }
  }

  /** The entries in source order, a repeated key kept as written: `containers.dictionary` settles it. */
  private dictionaryBody(): [VariantValue, VariantValue][] {
    const entries: [VariantValue, VariantValue][] = [];
    for (let needsComma = false; ;) {
      const token = this.containerToken('dictionary');
      if (token.kind === 'curlyClose') return entries;
      if (needsComma) {
        if (token.kind !== 'comma') throw new ParseError("Expected '}' or ','");
        needsComma = false;
        continue;
      }
      const key = this.value(token);
      this.expectChecked('colon', "Expected ':'");
      entries.push([key, this.value(this.checkedToken())]);
      needsComma = true;
    }
  }

  /** `is_eof` before the read (variant_parser.cpp:1647): `[1, "a"` ends on a missing `,`, `[1, 2` on EOF. */
  private containerToken(container: string): Token {
    if (this.tokens.isEof)
      throw new ParseError(`Unexpected EOF while parsing ${container}`, GodotError.FileCorrupt);
    return this.checkedToken();
  }

  /** For a caller that returns `get_token`'s `Error`: a refused token stops with its own message. */
  private checkedToken(): Token {
    const token = this.tokens.next();
    if (token.kind === 'error') throw new ParseError(token.message);
    return token;
  }

  private expectChecked(kind: Token['kind'], message: string): void {
    if (this.checkedToken().kind !== kind) throw new ParseError(message);
  }
}

function base64Bytes(text: string): number[] {
  try {
    return [...atob(text)].map((c) => c.charCodeAt(0));
  } catch {
    throw new ParseError('Invalid base64-encoded string');
  }
}

/** A value read from `text`, or the message Godot's parser stops with. */
export type VariantRead = { readonly value: VariantValue } | { readonly error: string };

/** `VariantParser::parse`: the first value, the rest unread. */
export function readVariant(text: string, reading: VariantReading = {}): VariantRead {
  const tokens = new Tokens(text, 0, 1, reading.stream);
  const first = tokens.next();
  // `parse` returns `get_token`'s own error, so `"abc` stops with `Unterminated string`.
  if (first.kind === 'error') return { error: first.message };
  try {
    return { value: new ValueReader(tokens, reading).value(first) };
  } catch (error) {
    return { error: refusalOf(error).message };
  }
}

/** `parse_value`'s refusal of the token after `=` at `at`, or null: the end and an open string are not. */
export function firstTokenRefusal(text: string, at: number): { message: string; offset: number } | null {
  const tokens = new Tokens(text, at);
  const first = tokens.next();
  if (VALUE_STARTS.has(first.kind) || first.kind === 'eof') return null;
  if (first.kind === 'error' && first.message === UNTERMINATED_STRING) return null;
  return { message: expectedValue(first.kind), offset: tokens.tokenStart.offset };
}

/** The offset past the first value in `text`, where `parse_tag_assign_eof` returns, or null. */
export function variantEnd(text: string, reading: VariantReading): number | null {
  const tokens = new Tokens(text, 0, 1, reading.stream);
  const first = tokens.next();
  if (first.kind === 'error') return null;
  try {
    new ValueReader(tokens, reading).value(first);
    return tokens.offset;
  } catch (error) {
    refusalOf(error);
    return null;
  }
}

/** A value as Godot's parser reads it, from a file unless `reading` names a stream, or Nil if refused. */
export function strToVar(text: string, reading?: VariantReading): VariantValue {
  const read = readVariant(text, reading);
  return 'value' in read ? read.value : NIL_VALUE;
}
