import { ESLint, Linter } from 'eslint';
import tsparser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';
import { frameGarbagePlugin } from './frameGarbage.mjs';
import { findRepoRoot } from '../repoRoot.mjs';

const linter = new Linter({ configType: 'flat' });
const CONFIG = [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tsparser },
    plugins: { frame: frameGarbagePlugin },
    rules: { 'frame/no-garbage': 'error', 'frame/no-scene-traversal': 'error' },
  },
];

/** The message ids the rule reports on `lines`, joined as one module. */
function reportedOn(...lines) {
  return linter
    .verify(lines.join('\n'), CONFIG, 'sample.ts')
    .map((message) => message.messageId ?? message.message);
}

/** The message ids the rule reports on `lines`, parsed as a `.tsx` module. */
function reportedOnJsx(...lines) {
  const jsxConfig = [
    {
      ...CONFIG[0],
      files: ['**/*.tsx'],
      languageOptions: { parser: tsparser, parserOptions: { ecmaFeatures: { jsx: true } } },
    },
  ];
  return linter
    .verify(lines.join('\n'), jsxConfig, 'sample.tsx')
    .map((message) => message.messageId ?? message.message);
}

const PER_FRAME = '/** @perFrame */';

describe('the per-frame garbage rule, in a function tagged @perFrame', () => {
  it('catches repeated matrix snapshots in uniform bindings and allows retained scene snapshots', () => {
    const binding = (get) =>
      `const table = [{ uniform: "camera", godot: "source", ${PER_FRAME} value: ${get} }];`;
    expect(
      reportedOn(binding('({ mainCamera, camera }) => (mainCamera ?? camera).matrixWorld.clone()'))
    ).toEqual(['bindingMatrixClone']);
    expect(reportedOn(binding('frame => { return frame.camera.projectionMatrixInverse.clone(); }'))).toEqual([
      'bindingMatrixClone',
    ]);
    expect(reportedOn(binding('({ camera }) => matrixOf(camera, camera.matrixWorld)'))).toEqual([]);
    expect(reportedOn(binding('frame => frame.colour.clone()'))).toEqual([]);
    expect(reportedOn(PER_FRAME, 'function snapshot(light) { return light.matrixWorld.clone(); }')).toEqual(
      []
    );
  });

  it('catches a fresh vector or singleton array returned for every surface of a binding', () => {
    const direct = (get) =>
      reportedOn(
        "import * as THREE from 'three';",
        `const bindings = [{ uniform: 'size', godot: 'source', ${PER_FRAME} value: ${get} }];`
      );
    expect(direct('({ width, height }) => new THREE.Vector2(width, height)')).toEqual(['bindingVector']);
    expect(direct('frame => { return new THREE.Vector4(frame.r, frame.g, frame.b, 1); }')).toEqual([
      'bindingVector',
    ]);
    expect(direct('frame => [frame.projection]')).toEqual(['bindingList']);
    expect(direct('frame => retained(frame.camera, frame.width, frame.height)')).toEqual([]);
    expect(direct('frame => listOf(frame.projection)')).toEqual([]);
    expect(direct('frame => new Local.Vector2(frame.width, frame.height)')).toEqual([]);
    expect(
      reportedOn(
        "import { Vector2 } from 'three';",
        PER_FRAME,
        'function snapshot(size) { return new Vector2(size.x, size.y); }'
      )
    ).toEqual([]);
    expect(reportedOn(PER_FRAME, 'function snapshot(frame) { return [frame.view]; }')).toEqual([]);
  });

  it('refuses for...of', () => {
    expect(reportedOn(PER_FRAME, 'function draw(set) { for (const item of set) item(); }')).toEqual([
      'forOf',
    ]);
  });

  it('refuses array destructuring', () => {
    expect(reportedOn(PER_FRAME, 'function draw(pair) { const [a, b] = pair; return a + b; }')).toEqual([
      'arrayPattern',
    ]);
  });

  it('refuses a function built inside it', () => {
    expect(reportedOn(PER_FRAME, 'function draw(list) { return list.every((item) => item.ok); }')).toEqual([
      'closure',
    ]);
  });

  it('refuses a length write', () => {
    expect(reportedOn(PER_FRAME, 'function draw(list, count) { list.length = count; }')).toEqual([
      'lengthWrite',
    ]);
  });

  it('follows calls on a class cached per renderer, both direct and through a local name', () => {
    expect(
      reportedOn(
        "import { perObject as byOwner } from '@textscene/utils/perObject';",
        'class Units {',
        '  begin() { this.targets.length = 0; }',
        '  finish() { this.textures.length = 0; }',
        '  dispose() { this.unused.length = 0; }',
        '}',
        'const unitsOf = byOwner((gl) => new Units(gl));',
        PER_FRAME,
        'function draw(gl) {',
        '  unitsOf(gl).begin();',
        '  const units = unitsOf(gl);',
        "  units['finish']();",
        '}',
        'function teardown(gl) { unitsOf(gl).dispose(); }'
      )
    ).toEqual(['lengthWrite', 'lengthWrite']);
  });

  it('accepts retaining capacity, cold methods, shadowed names and unrelated factories', () => {
    expect(
      reportedOn(
        "import { perObject } from '@textscene/utils/perObject';",
        "import { perObject as other } from './cache';",
        'class Units {',
        '  begin() { truncate(this.targets, 0); }',
        '  /** @notPerFrame a new target needs storage */',
        '  grow() { this.targets.length = 0; }',
        '  teardown() { this.targets.length = 0; }',
        '}',
        'const unitsOf = perObject(() => new Units());',
        'const unrelated = other(() => new Units());',
        PER_FRAME,
        'function draw(gl, key) { unitsOf(gl).begin(); unitsOf(gl).grow(); unitsOf(gl)[key](); unrelated(gl).teardown(); }',
        PER_FRAME,
        'function tick(unitsOf, gl) { unitsOf(gl).teardown(); }'
      )
    ).toEqual([]);
  });

  it('refuses a spread', () => {
    expect(reportedOn(PER_FRAME, 'function draw(list) { return [...list]; }')).toEqual(['spread']);
  });

  it('refuses a new collection', () => {
    expect(reportedOn(PER_FRAME, 'function draw() { return new Set(); }')).toEqual(['newCollection']);
  });

  it('refuses to make a draw input the prototype of a new object', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(scene) { Object.assign(Object.create(scene), {}); Object.create({}); }'
      )
    ).toEqual(['newPrototype', 'newPrototype']);
  });

  it('accepts fixed prototypes, dictionaries and unrelated create functions', () => {
    expect(
      reportedOn(
        'const base = {};',
        PER_FRAME,
        'function draw() { Object.create(base); Object.create(Foo.prototype); Object.create(null); }',
        PER_FRAME,
        'function alsoDraw(Object, scene) { Object.create(scene); factory.create(scene); }'
      )
    ).toEqual([]);
  });

  it('refuses temporary three bounds through namespace and named imports', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        "import { Sphere as Ball, Box2 } from 'three';",
        'function bounds() { return new T.Box3(); }',
        "useFrame(() => { bounds(); new Ball(); new Box2(); new T['Frustum'](); });"
      )
    ).toEqual(['newBounds', 'newBounds', 'newBounds', 'newBounds']);
  });

  it('accepts owned bounds, unrelated constructors and shadowed imports', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        "import { Sphere } from './geometry';",
        'const box = new T.Box3();',
        PER_FRAME,
        'function draw(T) { box.makeEmpty(); new Sphere(); new T.Box3(); }'
      )
    ).toEqual([]);
  });

  it('finds temporary three matrices through chained transforms, aliases and a conditional', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        "import { Matrix3 as Basis } from 'three';",
        PER_FRAME,
        'function draw(source, sky) {',
        '  const view = new T.Matrix4().copy(source).invert();',
        '  const rotation = new Basis().setFromMatrix4(view);',
        "  const fallback = sky ? rotation : new T['Matrix3']();",
        '}'
      )
    ).toEqual(['newMatrix', 'newMatrix', 'newMatrix']);
  });

  it('finds local three.js vectors, colours and rotations, including chained calls', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        "import { Color as Tint, Vector2 as UV } from 'three';",
        PER_FRAME,
        'function draw(point, angle, input) {',
        '  const uv = new UV().set(2, 3);',
        '  const position = new T.Vector3().copy(point).normalize();',
        '  const clip = input ? new T.Vector4() : null;',
        '  const tint = new Tint().setRGB(0, 1, 0);',
        '  const rotation = new T.Quaternion().setFromEuler(angle);',
        "  const euler = new T['Euler']();",
        '}'
      )
    ).toEqual(Array(6).fill('newMathValue'));
  });

  it('finds temporary three.js vectors passed to renderer size and viewport queries', () => {
    expect(
      reportedOn(
        "import * as THREE from 'three';",
        "import { Vector4 as Bounds } from 'three';",
        PER_FRAME,
        'function draw(renderer) {',
        '  const { x, y } = renderer.getDrawingBufferSize(new THREE.Vector2());',
        '  const { width } = renderer.getRenderTarget() ?? renderer.getDrawingBufferSize(new THREE.Vector2());',
        "  const viewport = renderer['getViewport'](new Bounds());",
        '  const scissor = renderer.getScissor(new Bounds()).z;',
        '  const { height } = renderer.getCurrentViewport(new Bounds());',
        '}'
      )
    ).toEqual(Array(5).fill('newMathValue'));
  });

  it('checks renderer size and clear colour targets without flagging returned targets', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        PER_FRAME,
        'function draw(renderer) {',
        '  const width = renderer.getSize(new T.Vector2()).x;',
        '  const red = renderer.getClearColor(new T.Color()).r;',
        '  return { width, red };',
        '}'
      )
    ).toEqual(['newMathValue', 'newMathValue']);
    expect(
      reportedOn(
        "import * as T from 'three';",
        PER_FRAME,
        'function draw(renderer) {',
        '  const size = new T.Vector2();',
        '  const colour = new T.Color();',
        '  return { size: renderer.getSize(size), colour: renderer.getClearColor(colour) };',
        '}'
      )
    ).toEqual([]);
  });

  it('follows a temporary renderer target through optional draws and chained fallbacks', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        PER_FRAME,
        'function draw(renderer, target, spare) {',
        '  const { width } = target ?? renderer?.getDrawingBufferSize(new T.Vector2()) ?? spare;',
        '  const { height } = target || renderer?.getDrawingBufferSize(new T.Vector2()) || spare;',
        '}'
      )
    ).toEqual(['newMathValue', 'newMathValue']);
  });

  it('flags a temporary when only its scalar result reaches the caller', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        PER_FRAME,
        'function draw(renderer, matrix, point, axis) {',
        '  const length = new T.Vector3().copy(point).length();',
        '  const depth = new T.Vector3().setFromMatrixPosition(matrix).z;',
        "  const width = renderer.getDrawingBufferSize(new T.Vector2())['width'];",
        '  const area = new T.Vector2().cross(axis);',
        '  return { length: length || 1, depth: depth ?? 0, width, area };',
        '}'
      )
    ).toEqual(Array(4).fill('newMathValue'));
  });

  it('allows returned vectors after methods that write into them', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        PER_FRAME,
        'function draw(renderer, point, axis) {',
        '  const normal = new T.Vector3().copy(point).cross(axis).normalize();',
        '  const dimensions = renderer?.getDrawingBufferSize(new T.Vector2())?.round();',
        '  return { normal: normal || axis, dimensions: dimensions ?? point };',
        '}'
      )
    ).toEqual([]);
  });

  it('tracks a named target through renderer queries and chained methods', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        PER_FRAME,
        'function draw(renderer) {',
        '  const size = new T.Vector2();',
        '  const viewport = renderer.getViewport(new T.Vector4());',
        '  return { size: renderer.getDrawingBufferSize(size), viewport: viewport.round() };',
        '}'
      )
    ).toEqual([]);
    expect(
      reportedOn(
        "import * as T from 'three';",
        PER_FRAME,
        'function draw(renderer) {',
        '  const size = new T.Vector2();',
        '  const viewport = renderer.getViewport(new T.Vector4());',
        '  return { width: renderer.getDrawingBufferSize(size).x, length: viewport.round().length() };',
        '}'
      )
    ).toEqual(['newMathValue', 'newMathValue']);
  });

  it('keeps a vector that can reach the caller through a chained fallback', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        PER_FRAME,
        'function draw(renderer, target, spare) {',
        '  const { width } = target ?? renderer?.getDrawingBufferSize(spare) ?? spare;',
        '  const owned = target ?? renderer?.getDrawingBufferSize(new T.Vector2());',
        '  return owned ?? spare;',
        '}'
      )
    ).toEqual([]);
  });

  it('allows reused or retained renderer targets and arguments of unrelated calls', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        'const size = new T.Vector2();',
        PER_FRAME,
        'function draw(renderer) {',
        '  const { x, y } = renderer.getDrawingBufferSize(size);',
        '  const { width } = renderer.getRenderTarget() ?? renderer.getDrawingBufferSize(size);',
        '  const owned = renderer.getDrawingBufferSize(new T.Vector2());',
        '  const handle = renderer.register(new T.Vector2());',
        '  return renderer.getRenderTarget() ?? owned;',
        '}',
        PER_FRAME,
        'function other(renderer, T) { const { width } = renderer.getDrawingBufferSize(new T.Vector2()); }'
      )
    ).toEqual([]);
  });

  it('allows owned targets, returned values and constructors outside three.js', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        "import { Color } from './palette';",
        'const axis = new T.Vector3();',
        PER_FRAME,
        'function draw(owner, point) {',
        '  owner.start ??= new T.Vector3();',
        '  const tint = new Color();',
        '  const position = axis.copy(point).normalize();',
        '  return new T.Vector3(position.x, position.y, position.z);',
        '}',
        PER_FRAME,
        'function other(T) { const axis = new T.Vector3(); }'
      )
    ).toEqual([]);
  });

  it('distinguishes a retained vector from the scratch used to produce it', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        PER_FRAME,
        'function project(owner, camera) {',
        '  const axis = new T.Vector3(0, 0, 1);',
        '  const basis = new T.Quaternion().copy(camera.quaternion);',
        '  owner.rotation = basis;',
        '  const target = new T.Vector3().add(axis);',
        '  return camera.visible ? target : null;',
        '}',
        PER_FRAME,
        'function snapshot() {',
        '  const rotation = new T.Euler();',
        '  const offset = new T.Vector3();',
        '  return { rotation, distance: offset.length() };',
        '}'
      )
    ).toEqual(['newMathValue', 'newMathValue']);
  });

  it('keeps matrices created for an owner and ignores unrelated names', () => {
    expect(
      reportedOn(
        "import * as T from 'three';",
        "import { Matrix3 } from './other';",
        'const local = new T.Matrix4();',
        PER_FRAME,
        'function draw(owner, source) {',
        '  owner.initial ??= new T.Matrix4();',
        '  const other = new Matrix3();',
        '  const view = local.copy(source).invert();',
        '}',
        PER_FRAME,
        'function paint(T) { const tmp = new T.Matrix4(); }'
      )
    ).toEqual([]);
  });

  it('refuses temporary arrays passed to set and accepts an existing source', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function pack(words, start, value) { words.set([value, 0], start); words.set(value, start); }'
      )
    ).toEqual(['temporaryArray']);
  });

  it('finds a temporary array at any argument position, including a typed or conditional source', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(batch, command, texture, held) {',
        '  batch.setCommands([command]);',
        '  batch.setSource(texture, [command] as const);',
        '  drawMesh(texture, held ?? []);',
        '  batch?.setCommands(texture ? held : [command] satisfies Command[]);',
        '}'
      )
    ).toEqual(Array(4).fill('temporaryArray'));
  });

  it('allows a retained command list and a literal created when its owner is built', () => {
    expect(
      reportedOn(
        'function makeDraw(batch, texture, command) {',
        '  const commands = [command];',
        '  useFrame(() => batch.setSource(texture, commands));',
        '  batch.setCommands([command]);',
        '}'
      )
    ).toEqual([]);
  });

  it('allows arrays stored in a collection or passed as the returned destination', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function build(items, map, key, source) {',
        '  items.push([key, source]);',
        '  map.set(key, [source]);',
        '  return copyInto([], source);',
        '}'
      )
    ).toEqual([]);
  });

  it('catches local lists pushed and read by index on each draw', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function filter(object) {',
        '  const hidden: object[] = [];',
        '  if (object.visible) hidden.push(object);',
        '  for (let i = 0; i < hidden.length; i++) hidden[i]!.visible = true;',
        '  const ids = [] as number[];',
        '  ids.push(object.id);',
        '  return ids[0];',
        '}'
      )
    ).toEqual(['localList', 'localList']);
  });

  it('leaves shared, returned, stored and passed lists alone', () => {
    expect(
      reportedOn(
        'const kept: number[] = [];',
        PER_FRAME,
        'function collect(view) {',
        '  kept.push(1);',
        '  const sent = []; sent.push(2); send(sent);',
        '  const stored = []; stored.push(3); view.list = stored;',
        '  const saved = []; saved.push(4); view.saved = saved.sort();',
        '  const returned = []; returned.push(5);',
        '  { const returned = []; returned.push(6); view.inner = returned; }',
        '  return returned;',
        '}'
      )
    ).toEqual([]);
  });

  it('catches delete and reinsert on the same key to refresh draw order', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function read(cache, key, value) {',
        '  cache.delete(key);',
        '  cache.set(key, value);',
        '  this.drawn.delete(value.id);',
        '  this.drawn.add(value.id);',
        '}'
      )
    ).toEqual(['reinsertedKey', 'reinsertedKey']);
  });

  it('leaves eviction, transfers between caches and guarded replacements alone', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function read(a, b, first, key, value) {',
        '  a.delete(first);',
        '  a.set(key, value);',
        '  a.delete(key);',
        '  b.set(key, value);',
        '  if (value) b.delete(key);',
        '  b.set(key, value);',
        '  a.delete(key);',
        '  key = first;',
        '  a.set(key, value);',
        '}'
      )
    ).toEqual([]);
  });

  it('catches rebuilding the item lists after a clear in the same frame', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function collect(groups, items, bounds, key) {',
        '  items.clear();',
        '  for (let i = 0; i < groups.length; i++) items.set(groups[i], []);',
        '  bounds.byGroup.clear();',
        '  if (key) { bounds.byGroup.set(key, [key] as const); }',
        '}'
      )
    ).toEqual(['recreatedList', 'recreatedList']);
  });

  it('pairs computed set and clear calls only on the same known receiver', () => {
    expect(
      reportedOn(
        "const write = 'set' as const;",
        "const reset = 'clear' as const;",
        PER_FRAME,
        'function collect(items, other, groups, key, current, next) {',
        '  items.clear();',
        '  items[write](key, []);',
        '  other[write](key, []);',
        '  other[reset]();',
        '  other.set(key, []);',
        "  groups['visible'][reset]();",
        '  groups.visible[write](key, []);',
        '  groups[current].clear();',
        '  groups[next][write](key, []);',
        '}'
      )
    ).toEqual(['recreatedList', 'recreatedList', 'recreatedList']);
  });

  it('pairs statically indexed receivers across type assertions and numeric property spellings', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function collect(groups: Map<string, number[]>[], key: string) {',
        '  groups[0]!.clear();',
        "  groups[0]!['set'](key, []);",
        "  groups['0']!['set'](key, []);",
        "  groups['1']!['set'](key, []);",
        '  (groups[0] as Map<string, number[]>).set(key, []);',
        '}'
      )
    ).toEqual(Array(3).fill('recreatedList'));
  });

  it('leaves retained lists alone across receivers, scopes and conditional clears', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function collect(a, b, items, key, kept) {',
        '  items.clear();',
        '  items.set(key, kept);',
        '  a.byGroup.clear();',
        '  b.byGroup.set(key, []);',
        '  if (key) { const items = b; items.set(key, []); }',
        '  if (key) a.other.clear();',
        '  a.other.set(key, []);',
        '}'
      )
    ).toEqual([]);
  });

  it('recognises set with a typed literal even if its caller returns the result', () => {
    expect(reportedOn(PER_FRAME, 'function draw(words) { return words.set([1, 2] as const); }')).toEqual([
      'temporaryArray',
    ]);
  });

  it('requires a destination for toArray inside a draw', () => {
    expect(reportedOn(PER_FRAME, 'function draw(v, target) { v.toArray(); v.toArray(target, 2); }')).toEqual([
      'missingTarget',
    ]);
  });

  it('reports a new list from a collection or its keys', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(obj, list) { Array.from(list); Array.of(1); Object.entries(obj); Object.keys(obj); Object.values(obj); }'
      )
    ).toEqual(Array(5).fill('arrayCopy'));
  });

  it('leaves unrelated and local factories alone', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(Array, Object, data) { Array.from(data); Object.keys(data); data.values(); data.from(4); }'
      )
    ).toEqual([]);
  });

  it.each(['toSorted', 'toReversed', 'toSpliced'])('refuses the array copy from %s', (method) => {
    expect(reportedOn(PER_FRAME, `function draw(a) { return a.${method}(); }`)).toEqual(['arrayCopy']);
  });

  it.each(['setTimeout', 'window.setTimeout', 'globalThis.setInterval', "self['setTimeout']"])(
    'catches a new timer per draw through %s',
    (schedule) => {
      expect(reportedOn(PER_FRAME, `function draw() { ${schedule}(update, 10); }`)).toEqual(['frameTimer']);
    }
  );

  it('leaves owner schedules, unknown computed keys and shadowed globals alone', () => {
    expect(
      reportedOn(
        'const timer = setTimeout(flush, 5);',
        PER_FRAME,
        'function draw(setTimeout, window, key, work) {',
        '  setTimeout(flush);',
        '  window.setTimeout(flush);',
        '  globalThis[key](flush);',
        '  work.setInterval(5);',
        '  clearTimeout(timer);',
        '}'
      )
    ).toEqual([]);
  });

  it('refuses an array copy', () => {
    expect(reportedOn(PER_FRAME, 'function draw(list) { return list.slice(1); }')).toEqual(['arrayCopy']);
  });

  it('refuses a function tagged both ways', () => {
    expect(reportedOn('/** @perFrame\n * @notPerFrame a cache miss */', 'function draw() {}')).toEqual([
      'bothTags',
    ]);
  });

  it('refuses a bind', () => {
    expect(reportedOn(PER_FRAME, 'function draw(pass) { return pass.render.bind(pass); }')).toEqual(['bind']);
  });

  it('flags local views over existing bytes, including offset and typed buffer arguments', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(words) {',
        '  const a = new Float32Array(words.buffer, words.byteOffset, words.length);',
        "  const b = new DataView(words['buffer'] as ArrayBuffer);",
        '  const c = words.length ? new Uint32Array(words.buffer!) : null;',
        '}'
      )
    ).toEqual(['newBufferView', 'newBufferView', 'newBufferView']);
  });

  it('catches temporary views passed directly to uploads and local subarray views', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(upload, input, target) {',
        '  upload?.write(new Uint32Array(input.buffer));',
        '  const first = input.subarray(0, 8);',
        '  const second = input?.subarray(8);',
        "  target.set(input['subarray'](0, 4));",
        '  upload(input.subarray(0, 4) as Uint8Array);',
        '}'
      )
    ).toEqual(Array(5).fill('newBufferView'));
  });

  it('keeps retained views and unrelated methods outside the temporary view check', () => {
    expect(
      reportedOn(
        'const first = input.subarray(0, 4);',
        PER_FRAME,
        'function draw(cache, data, subarray, key) {',
        '  cache.first ??= data.subarray(0, 1);',
        '  cache.set(key, data.subarray(2));',
        '  const custom = data[subarray](data);',
        '  const own = subarray(data);',
        '  return data.subarray(4);',
        '}'
      )
    ).toEqual([]);
  });

  it('flags temporary typed arrays and buffers even without an explicit .buffer', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(input, upload, target) {',
        '  const initial = new Float32Array(4);',
        '  const copy = new Float32Array(input);',
        '  const bytes = input ? new ArrayBuffer(64) : null;',
        '  const view = new DataView(bytes);',
        '  const shared = new SharedArrayBuffer(32);',
        '  upload?.write(new Uint8ClampedArray(input));',
        '  target.set(Uint16Array.from(input));',
        "  const preset = BigInt64Array['of'](1n);",
        '  const pair = Float16Array.of(0, 1);',
        '}'
      )
    ).toEqual(['newStorage', 'newStorage', 'newStorage', 'newBufferView', ...Array(5).fill('newStorage')]);
  });

  it('reports temporary storage when a scalar taken from it has a fallback', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(input) {',
        '  const count = new Float32Array(input).length;',
        '  const size = new Float32Array(input).length || 1;',
        '  const byte = Uint8Array.from(input)[0] ?? 0;',
        '  const capacity = new ArrayBuffer(4).byteLength || 1;',
        '  return { count: count || 1, size, byte, capacity };',
        '}'
      )
    ).toEqual(Array(4).fill('newStorage'));
  });

  it('allows arrays and backing storage kept through a fallback', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(input, spare) {',
        '  const buffer = new Float32Array(input);',
        '  const backup = spare ?? new Uint8Array(4).fill(1);',
        '  const bytes = Float32Array.of(1).buffer;',
        '  return { buffer: buffer ?? spare, backup, bytes: bytes || spare };',
        '}'
      )
    ).toEqual([]);
  });

  it('keeps a snapshot through valueOf and a constant backing buffer key but flags index reads', () => {
    expect(
      reportedOn(
        "const backing = 'buffer' as const;",
        'const key = backing;',
        PER_FRAME,
        'function draw(input) {',
        '  const first = new Uint8Array(input).valueOf();',
        '  return { first, second: new Uint8Array(input)[key] };',
        '}'
      )
    ).toEqual([]);
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(input, index) {',
        '  const first = new Uint8Array(input).valueOf()[index];',
        '  return { first, second: new Uint8Array(input)[index] };',
        '}'
      )
    ).toEqual(['newStorage', 'newStorage']);
  });

  it('follows typed array receivers into an upload but lets a collection keep the result', () => {
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(target, input) {',
        '  target.set(new Uint8Array(input).valueOf());',
        '  target.set(Uint8Array.of(1).fill(0).reverse());',
        '  target.set(input.subarray(1).valueOf());',
        '}'
      )
    ).toEqual(['newStorage', 'newStorage', 'newBufferView']);
    expect(
      reportedOn(
        PER_FRAME,
        'function draw(items, input) {',
        '  items.push(new Uint8Array(input).valueOf());',
        '  items.unshift(Uint8Array.of(1).fill(0));',
        '}'
      )
    ).toEqual([]);
  });

  it('recognises an upload through a constant method key even in a returned expression', () => {
    expect(
      reportedOn(
        "const write = 'set' as const;",
        PER_FRAME,
        'function draw(target: Uint8Array) { return target[write](Uint8Array.of(1).fill(0)); }'
      )
    ).toEqual(['newStorage']);
  });

  it('allows lists, sets and maps to keep a typed array', () => {
    expect(
      reportedOn(
        "const append = 'push' as const;",
        'const records = new Map<Uint8Array, number>();',
        'const alias = records;',
        'const snapshots = new Set<Uint8Array>();',
        PER_FRAME,
        'function draw(items: Uint8Array[], cache: WeakMap<Uint8Array, number>) {',
        '  items[append](Uint8Array.of(1).fill(0));',
        '  snapshots.add(Uint8Array.of(1).fill(0));',
        '  records.set(Uint8Array.of(1).fill(0), 0);',
        '  alias.set(Uint8Array.of(1).fill(0), 0);',
        '  cache.set(Uint8Array.of(1).fill(0), 1);',
        '}'
      )
    ).toEqual([]);
  });

  it('does not exempt a typed array constructor named Map by its caller', () => {
    expect(
      reportedOn(
        'const Map = Uint8Array;',
        'const target = new Map(64);',
        PER_FRAME,
        'function draw() { target.set(Uint8Array.of(1).fill(0), 0); }'
      )
    ).toEqual(['newStorage']);
  });

  it('permits retained views, stored values and unrelated names', () => {
    expect(
      reportedOn(
        'const a = new Uint32Array(input.buffer);',
        PER_FRAME,
        'function draw(owner, input, DataView, ArrayBuffer, Uint8Array) {',
        '  owner.words ??= new Uint32Array(input.buffer);',
        '  const custom = new DataView(input.buffer);',
        '  const other = new TupleArray(input.buffer);',
        '  const customStorage = new ArrayBuffer(16);',
        '  const own = Uint8Array.from(input);',
        '  const ownCopy = new Uint8Array(input);',
        '  const next = Float32Array.from(input);',
        '  owner.vertices = next;',
        '  owner.bytes ??= new SharedArrayBuffer(16);',
        '  owner.set(input, new Float64Array(8));',
        '  return new Int16Array(input.buffer);',
        '}'
      )
    ).toEqual([]);
  });

  it('accepts a new value type and a typed array', () => {
    expect(
      reportedOn(PER_FRAME, 'function draw() { const data = new Float32Array(8); return { data }; }')
    ).toEqual([]);
    expect(reportedOn(PER_FRAME, 'function draw() { return [new Vector3(), new Float32Array(4)]; }')).toEqual(
      []
    );
  });

  it('accepts an index loop, a kept callback and a truncate', () => {
    const code = [
      'const run = (step) => step();',
      PER_FRAME,
      'function draw(list, set) {',
      '  for (let i = 0; i < list.length; i++) list[i]();',
      '  set.forEach(run);',
      '  truncate(list, 3);',
      '}',
    ];
    expect(reportedOn(...code)).toEqual([]);
  });

  it('checks only the method handed to a frame hook by a local factory', () => {
    expect(
      reportedOn(
        'function make(queue) { return { advance() { setTimeout(queue.tick, 1); }, dispose() { new Map(); } }; }',
        'const work = useMemo(() => make(queue), [queue]);',
        'useFrame(work.advance);'
      )
    ).toEqual(['frameTimer']);
  });

  it('follows named callbacks, inline members and static property keys', () => {
    expect(
      reportedOn(
        'const each = () => new Set();',
        'const controls = { each, stop() { new Map(); } };',
        "useFrame(controls['each']);",
        'useFrame(({ paint() { return [...values]; } }).paint);'
      )
    ).toEqual(['newCollection', 'spread']);
  });

  it('leaves a shadowed, computed, replaced or unknown member alone', () => {
    expect(
      reportedOn(
        'const a = { step() { new Map(); }, ...overrides };',
        'const b = { step() { new Map(); }, [key]: noOp };',
        'const c = { step() { new Map(); } };',
        'let d = { step() { new Map(); } };',
        'function useIt(c) { useFrame(c.step); }',
        'useFrame(a.step); useFrame(b.step); useFrame(c[key]); useFrame(d.step);'
      )
    ).toEqual([]);
  });

  it('accepts a tagged arrow and a tagged method', () => {
    const code = [
      PER_FRAME,
      'const draw = (set) => { for (const item of set) item(); };',
      'class Pass {',
      `  ${PER_FRAME}`,
      '  draw(set) { for (const item of set) item(); }',
      '}',
    ];
    expect(reportedOn(...code)).toEqual(['forOf', 'forOf']);
  });
});

describe('the per-frame garbage rule, outside a per-frame function', () => {
  it('leaves an untagged function alone', () => {
    expect(reportedOn('function build(set) { for (const item of set) item(); }')).toEqual([]);
  });

  it('leaves module-level code alone', () => {
    expect(reportedOn('const [a, b] = [1, 2];', 'for (const item of [a, b]) console.log(item);')).toEqual([]);
  });

  it('reads @perFrame only in the comment right before the function', () => {
    const code = [PER_FRAME, 'const x = 1;', 'function build(set) { for (const item of set) item(); }'];
    expect(reportedOn(...code)).toEqual([]);
  });
});

describe('the per-frame garbage rule, along the calls of one module', () => {
  it('checks a function a per-frame function calls', () => {
    const code = [
      'function step(set) { for (const item of set) item(); }',
      PER_FRAME,
      'function draw(set) { step(set); }',
    ];
    expect(reportedOn(...code)).toEqual(['forOf']);
  });

  it('checks a function a per-frame function hands on as a callback', () => {
    const code = [
      'const run = (pair) => { const [a] = pair; a(); };',
      PER_FRAME,
      'function draw(map) { map.forEach(run); }',
    ];
    expect(reportedOn(...code)).toEqual(['arrayPattern']);
  });

  it('checks a function a closure inside a per-frame function calls', () => {
    const code = [
      'function step(set) { for (const item of set) item(); }',
      PER_FRAME,
      'function draw(set) { withFrame(() => step(set)); }',
    ];
    expect(reportedOn(...code).sort()).toEqual(['closure', 'forOf']);
  });

  it('stops at a function tagged @notPerFrame, which runs only on a cache miss', () => {
    const code = [
      '/** @notPerFrame builds a program once a material */',
      'function build(set) { for (const item of set) item(); }',
      PER_FRAME,
      'function draw(set) { build(set); }',
    ];
    expect(reportedOn(...code)).toEqual([]);
  });

  it('refuses @notPerFrame with no reason', () => {
    const code = ['/** @notPerFrame */', 'function build(set) {}'];
    expect(reportedOn(...code)).toEqual(['noReason']);
  });

  it('follows the calls further down', () => {
    const code = [
      'function leaf(set) { for (const item of set) item(); }',
      'function middle(set) { leaf(set); }',
      PER_FRAME,
      'function draw(set) { middle(set); }',
    ];
    expect(reportedOn(...code)).toEqual(['forOf']);
  });

  it('reports a function reached twice once', () => {
    const code = [
      'function leaf(set) { for (const item of set) item(); }',
      PER_FRAME,
      'function draw(set) { leaf(set); leaf(set); }',
      PER_FRAME,
      'function drawAgain(set) { leaf(set); }',
    ];
    expect(reportedOn(...code)).toEqual(['forOf']);
  });
});

describe('the per-frame garbage rule, at the draw hooks and frame callbacks', () => {
  it('checks a function given to onBeforeRender', () => {
    const code = [
      'function make(mesh) {',
      '  mesh.onBeforeRender = (r) => { const [a] = r.list; a(); };',
      '}',
    ];
    expect(reportedOn(...code)).toEqual(['arrayPattern']);
  });

  it('checks an onBeforeRender method of an object', () => {
    const code = ['const hooks = { onBeforeRender(r) { for (const a of r.list) a(); } };'];
    expect(reportedOn(...code)).toEqual(['forOf']);
  });

  it('checks a module function named as onBeforeRender', () => {
    const code = [
      'const draw = (r) => { const [a] = r.list; a(); };',
      'function make(mesh) { mesh.onBeforeRender = draw; }',
    ];
    expect(reportedOn(...code)).toEqual(['arrayPattern']);
  });

  it('checks a useCallback given to an onBeforeRender prop', () => {
    const code = [
      'function Item() {',
      '  const draw = useCallback((r) => { for (const a of r.list) a(); }, []);',
      '  return <mesh onBeforeRender={draw} />;',
      '}',
    ];
    expect(reportedOnJsx(...code)).toEqual(['forOf']);
  });

  it('checks a function given to a uniform update', () => {
    const code = [
      'const flip = uniform(0).onObjectUpdate(({ object }) => { const [a] = object.list; return a; });',
    ];
    expect(reportedOn(...code)).toEqual(['arrayPattern']);
  });

  it('checks the update method of a three node that declares an update type', () => {
    const code = [
      'class Rows extends Node {',
      '  updateType = NodeUpdateType.OBJECT;',
      '  update(frame) { for (const a of frame.list) a(); }',
      '  updateBefore(frame) { for (const a of frame.list) a(); }',
      '}',
    ];
    expect(reportedOn(...code)).toEqual(['forOf']);
  });

  it('checks a function given to useFrame', () => {
    const code = [
      'function Item(props) {',
      '  useFrame((state) => { for (const a of state.list) a(); });',
      '}',
    ];
    expect(reportedOn(...code)).toEqual(['forOf']);
  });
});

describe('the renderer box transform rule', () => {
  const checked = (...lines) =>
    linter
      .verify(
        lines.join('\n'),
        [
          {
            ...CONFIG[0],
            rules: { 'frame/use-box-transform': 'error' },
          },
        ],
        'sample.ts'
      )
      .map((message) => message.messageId ?? message.message);

  it('recognises imported boxes through copy chains, aliases and typed arguments', () => {
    expect(
      checked(
        "import * as T from 'three';",
        "import { Box3 as Bounds } from 'three';",
        'const box = new T.Box3();',
        'box.copy(source).expandByScalar(margin).applyMatrix4(matrix);',
        'function draw(box: T.Box3, other: Bounds) {',
        '  box.applyMatrix4(matrix);',
        "  other.copy(box)['applyMatrix4'](matrix);",
        '}',
        'new Bounds().applyMatrix4(matrix);'
      )
    ).toEqual(['corners', 'corners', 'corners', 'corners']);
  });

  it('recognises a box kept per object', () => {
    expect(
      checked(
        "import { perObject } from '@textscene/utils/perObject';",
        "import { Box3 } from 'three';",
        'const scratch = perObject(() => new Box3());',
        'scratch(mesh).copy(source).applyMatrix4(world);'
      )
    ).toEqual(['corners']);
  });

  it('leaves vectors, unrelated classes and shadowed identifiers alone', () => {
    expect(
      checked(
        "import { Box3 as Bounds, Vector3 } from 'three';",
        "import { Box3 } from './other';",
        'const box = new Bounds();',
        'box.getCenter(v).applyMatrix4(matrix);',
        'new Vector3().copy(v).applyMatrix4(matrix);',
        'new Box3().applyMatrix4(matrix);',
        'function other(box, Bounds) { box.applyMatrix4(m); new Bounds().applyMatrix4(m); }',
        'transformBox(box, matrix);'
      )
    ).toEqual([]);
  });
});

describe('the per-frame scene traversal rule', () => {
  it.each([
    "scene.getObjectByName('Sun')",
    'root?.getObjectById(id)',
    "root.getObjectByProperty('castShadow', true)",
    "root['getObjectsByProperty']('castShadow', true, casters)",
  ])('detects the recursive three lookup %s even without an explicit traverse', (expression) => {
    expect(reportedOn(PER_FRAME, 'function shadowView() { return ' + expression + '; }')).toEqual([
      'sceneTraversal',
    ]);
  });

  it('permits a tracked list, a map lookup and a tree search while loading', () => {
    expect(
      reportedOn(
        "const sun = scene.getObjectByName('Sun');",
        PER_FRAME,
        'function drawView() { draw(sun, casters.objects, cached.get(sun.id)); }'
      )
    ).toEqual([]);
  });

  it('flags the former depth and shadow passes, including a helper called by a frame hook', () => {
    expect(reportedOn(PER_FRAME, 'function depth(scene) { scene.traverseVisible(collect); }')).toEqual([
      'sceneTraversal',
    ]);
    expect(
      reportedOn(
        'function wear(scene) { scene.traverse(wearCaster); }',
        'useFrame(({scene}) => wear(scene));'
      )
    ).toEqual(['sceneTraversal']);
    expect(reportedOn("useFrame(state => state.scene['traverseVisible'](visit));")).toEqual([
      'sceneTraversal',
    ]);
    expect(reportedOn('useFrame(() => views.forEach(view => view.scene.traverse(draw)));')).toContain(
      'sceneTraversal'
    );
  });

  it('follows calls on this through a private method and an arrow field of the same pass', () => {
    expect(
      reportedOn(
        'class Pass {',
        PER_FRAME,
        '  render() { this.#collect(); }',
        '  #collect() { this.walk(); }',
        '  walk = () => this.scene.traverseVisible(draw);',
        '}'
      )
    ).toEqual(['sceneTraversal']);
  });

  it('follows the implementation of an overloaded traversal method', () => {
    expect(
      reportedOn(
        'class Pass {',
        PER_FRAME,
        '  render() { this.walk(1); }',
        '  walk(value: string): void;',
        '  walk(value: number): void;',
        '  walk(value: unknown) { this.scene.traverse(draw); }',
        '}'
      )
    ).toEqual(['sceneTraversal']);
  });

  it('keeps a different receiver and a tagged rebuild outside the frame walk', () => {
    expect(
      reportedOn(
        'class Pass {',
        PER_FRAME,
        '  render() { this.collect(); this.rebuild(); }',
        '  static collect() { this.scene.traverse(draw); }',
        '  collect() { this.tracked.draw(); }',
        '  draw() { this.scene.traverse(draw); }',
        '  /** @notPerFrame only after a child joins or leaves */',
        '  rebuild() { this.walk(); }',
        '  walk() { this.scene.traverse(draw); }',
        '}'
      )
    ).toEqual([]);
    expect(
      reportedOn(
        'useFrame(({scene}) => {',
        '  /** @notPerFrame only after a child joins or leaves */',
        '  function rebuild() { scene.traverse(visit); }',
        '  if (changed) rebuild();',
        '});'
      )
    ).toEqual(['closure']);
  });

  it('allows a tracked list, a one-time walk and a walk on a hierarchy change', () => {
    expect(
      reportedOn(
        'function mount(scene) { scene.traverse(attach); }',
        '/** @notPerFrame only after a child joins or leaves */',
        'function rebuild(scene) { scene.traverse(visit); }',
        'useFrame(({scene}) => { if (changed) rebuild(scene); tracked.current().forEach(draw); });'
      )
    ).toEqual([]);
  });
});

describe('the repo config', () => {
  it('applies the rule to core sources', async () => {
    const eslint = new ESLint({ cwd: findRepoRoot() });
    const config = await eslint.calculateConfigForFile('packages/textscene-core/src/r3f/sample.ts');
    expect(config.rules?.['frame/no-garbage']?.[0]).toBe(2);
    expect(config.rules?.['frame/use-box-transform']?.[0]).toBe(2);
    expect(config.rules?.['frame/no-scene-traversal']?.[0]).toBe(2);
    const shader = await eslint.calculateConfigForFile('packages/textscene-core/src/shaders/example.ts');
    expect(shader.rules?.['frame/use-box-transform']?.[0]).toBe(2);
    expect(shader.rules?.['frame/no-scene-traversal']?.[0]).toBe(2);
    const node = await eslint.calculateConfigForFile('packages/textscene-core/src/nodes/example.tsx');
    expect(node.rules?.['frame/no-scene-traversal']?.[0]).toBe(2);
    const godot = await eslint.calculateConfigForFile('packages/textscene-core/src/godot/example.ts');
    expect(godot.rules?.['frame/use-box-transform']).toBeUndefined();
    expect(godot.rules?.['frame/no-scene-traversal']).toBeUndefined();
  });
});

describe('direct world draws', () => {
  const eslint = new ESLint({ cwd: findRepoRoot() });
  async function reports(code, file) {
    const [result] = await eslint.lintText(code, { filePath: 'packages/textscene-core/src/' + file });
    return result.messages.filter(
      (message) => message.fatal || message.ruleId === 'frame/no-direct-scene-render'
    );
  }

  it('catches a probe or viewport that bypasses world culling', async () => {
    for (const [draw, file] of [
      ['this.renderer.render(this.scene, camera);', 'r3f/reflectionProbe/sceneProbes.ts'],
      ['gl.render(scene, camera);', 'r3f/viewportRender/OffscreenViewportPass.tsx'],
      ['gl.render(this.scene!, camera);', 'r3f/anotherPass.ts'],
      ['renderer.render(scene as THREE.Scene, camera);', 'nodes/example.tsx'],
      ['gl.render(view?.scene, camera);', 'r3f/anotherPass.ts'],
      ['gl.render(view.world! satisfies THREE.Scene, camera);', 'r3f/anotherPass.ts'],
      ['gl.render(<THREE.Scene>view.probeScene, camera);', 'r3f/anotherPass.ts'],
      ["renderer['render'](view.worldScene, camera);", 'nodes/example.tsx'],
    ]) {
      expect(await reports(draw, file)).toMatchObject([{ messageId: 'directRender' }]);
    }
  });

  it('allows the owner, canvas draws, full-screen geometry and the viewport wrapper', async () => {
    for (const file of ['r3f/sceneCull/renderScene3D.ts', 'r3f/world2D/canvasFrame.ts'])
      expect(await reports('gl.render(scene, camera);', file)).toEqual([]);
    expect(await reports('renderer.render(mesh, quadCamera);', 'r3f/anotherPass.ts')).toEqual([]);
    expect(await reports('frame.render(gl, scene, camera, transfer);', 'r3f/example.ts')).toEqual([]);
  });
});

describe('grouping renderer inputs by key', () => {
  const eslint = new ESLint({ cwd: findRepoRoot() });
  const reports = async (code, file = 'r3f/example.ts') => {
    const [result] = await eslint.lintText(code, { filePath: 'packages/textscene-core/src/' + file });
    return result.messages.filter((message) => message.fatal || message.ruleId === 'frame/no-group-copy');
  };
  const append = 'groups.set(key, [...(groups.get(key) ?? []), item]);';
  it('rejects repeated copies of the same group', async () => {
    expect(await reports('for (const item of items) if (key) ' + append)).toMatchObject([
      { messageId: 'groupCopy' },
    ]);
    expect(
      await reports(
        'while (ready) this.groups.set(item.id, [...this.groups.get(item.id), item]);',
        'nodes/example.tsx'
      )
    ).toMatchObject([{ messageId: 'groupCopy' }]);
  });
  it('allows different inputs, a single copy and appending in place', async () => {
    expect(
      await reports(
        append +
          `
      for (const item of items) {
        groups.set(key, [...other.get(key), item]);
        groups.set(key, [...groups.get(otherKey), item]);
        groups.get(key).push(item);
        const later = () => ${append}
      }`
      )
    ).toEqual([]);
    expect(await reports('for (const item of items) ' + append, 'r3f/example.test.ts')).toEqual([]);
  });
});
