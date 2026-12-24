/* global Document, HTMLCanvasElement, document */
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callSource } from '../../e2e/runFirstInWorkers.mjs';
import { installDrawRecorder, installPageRecorder } from './pageRecorder.mjs';

const PREFIX = '[test] ';

const NoopObserver = class {
  observe() {}
};

let events;
let FakeGL;
let canvases;
let observers;

/** Stubs the globals of a page, or of a frame inside one, whose location has `protocol` and `search`. */
function stubWindow({ isFrame = false, protocol = 'http:', search = '?fixture=lit.tscn' } = {}) {
  const window = { location: { protocol, search }, addEventListener() {} };
  window.top = isFrame ? {} : window;
  vi.stubGlobal('window', window);
  return window;
}

/** Puts a canvas in the document and tells each watching observer. */
function insertCanvas() {
  canvases.push({});
  for (const observer of observers) observer.callback();
}

/** A document of the page, whose canvases are the module's `canvases`. */
function stubDocument(title) {
  vi.stubGlobal(
    'document',
    Object.assign(new Document(), { title, documentElement: {}, getElementsByTagName: () => canvases })
  );
}

/** Opens the document for a written page, as VS Code's webview does: `document.open` erases its listeners. */
function openDocument() {
  canvases = [];
  observers = [];
  stubDocument('TextScene Inspector');
  document.open();
}

/** Navigates the window to a page of its own origin, which keeps the window and erases its listeners. */
function navigateDocument() {
  canvases = [];
  observers = [];
  stubDocument('Child');
}

/** Puts a canvas in the document unseen by any observer, then asks it for a WebGL 2 context. */
function insertDrawnCanvas() {
  const canvas = new HTMLCanvasElement();
  canvases.push(canvas);
  canvas.getContext('webgl2');
}

/** Writes a page into the window: opens the document, then closes it. */
function writeDocument() {
  openDocument();
  document.close();
}

beforeEach(() => {
  events = [];
  canvases = [];
  observers = [];
  vi.spyOn(console, 'log').mockImplementation((line) => events.push(JSON.parse(line.slice(PREFIX.length))));
  // New for each test, as the recorder wraps the prototype it finds.
  FakeGL = class {
    shaderSource() {}
    attachShader() {}
    useProgram() {}
    drawArrays() {}
    drawElements() {}
    drawArraysInstanced() {}
    drawElementsInstanced() {}
    drawRangeElements() {}
    PACK_ROW_LENGTH = 0x0d02;
    PACK_SKIP_ROWS = 0x0d03;
    PACK_SKIP_PIXELS = 0x0d04;
    getExtension(name) {
      return name === 'WEBGL_multi_draw' ? { multiDrawElementsWEBGL() {} } : null;
    }
    pixelStorei(parameter, value) {
      this.pack = { ...this.pack, [parameter]: value };
    }
    getParameter(parameter) {
      return this.pack?.[parameter] ?? null;
    }
    bindFramebuffer() {}
    bindBuffer() {}
    readPixels() {}
  };
  vi.stubGlobal('WebGL2RenderingContext', FakeGL);
  vi.stubGlobal(
    'HTMLCanvasElement',
    class {
      getContext() {}
    }
  );
  vi.stubGlobal(
    'Document',
    class {
      open() {}
      close() {}
    }
  );
  stubDocument('');
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback) {
        this.callback = callback;
      }
      observe() {
        observers.push(this);
      }
      disconnect() {
        observers = observers.filter((observer) => observer !== this);
      }
    }
  );
  vi.stubGlobal('PerformanceObserver', NoopObserver);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Links a program of shaders with the given source lengths, then draws it twice. */
function drawProgramTwice(gl, vertexLength, fragmentLength) {
  const [program, vertex, fragment] = [{}, {}, {}];
  gl.shaderSource(vertex, 'v'.repeat(vertexLength));
  gl.shaderSource(fragment, 'f'.repeat(fragmentLength));
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.useProgram(program);
  gl.drawElements();
  gl.drawElements();
}

describe('the serialized draw recorder in a worker', () => {
  it('reports one draw on the embedding frame clock without a document', () => {
    const pageOrigin = performance.timeOrigin - 730;
    const script = callSource([installDrawRecorder, { prefix: PREFIX, frame: 'view', pageOrigin }]);
    runInNewContext(script, { performance, console, WebGL2RenderingContext: FakeGL });
    const start = Math.round(performance.now() + 730);
    drawProgramTwice(new FakeGL(), 5, 11);
    const end = Math.round(performance.now() + 730);
    expect(events).toMatchObject([
      { frame: 'view', kind: 'first-draw', worker: true, shaderLengths: [5, 11] },
    ]);
    expect(events[0].at).toBeGreaterThanOrEqual(start);
    expect(events[0].at).toBeLessThanOrEqual(end);
  });

  it('skips workers without WebGL', () => {
    runInNewContext(callSource([installDrawRecorder, { prefix: PREFIX }]));
    expect(events).toEqual([]);
  });
});

describe('installPageRecorder in a page', () => {
  beforeEach(() => {
    stubWindow();
    installPageRecorder(PREFIX);
  });

  it('records the navigation first', () => {
    expect(events[0]).toMatchObject({ kind: 'navigate', label: '?fixture=lit.tscn' });
  });

  it('records the canvas once, when it is inserted', () => {
    insertCanvas();
    insertCanvas();
    expect(events.filter((event) => event.kind === 'canvas')).toHaveLength(1);
  });

  it('records one first draw for each program', () => {
    const gl = new FakeGL();
    drawProgramTwice(gl, 12, 34);
    drawProgramTwice(gl, 5, 6);
    expect(events.filter((event) => event.kind === 'first-draw')).toHaveLength(2);
  });

  it('records the source length of each shader of the program drawn', () => {
    drawProgramTwice(new FakeGL(), 12, 34);
    expect(events.find((event) => event.kind === 'first-draw').shaderLengths).toEqual([12, 34]);
  });

  it('records the length of a shader whose source arrives after it is attached', () => {
    const gl = new FakeGL();
    const [program, shader] = [{}, {}];
    gl.attachShader(program, shader);
    gl.shaderSource(shader, 'v'.repeat(7));
    gl.useProgram(program);
    gl.drawArrays();
    expect(events.find((event) => event.kind === 'first-draw').shaderLengths).toEqual([7]);
  });

  it('keeps the program each context uses apart', () => {
    const [main, other] = [new FakeGL(), new FakeGL()];
    main.useProgram({});
    other.useProgram({});
    other.drawArrays();
    main.drawArrays();
    expect(events.filter((event) => event.kind === 'first-draw')).toHaveLength(2);
  });

  it('records the first draw of a program drawn through the multi-draw extension', () => {
    const gl = new FakeGL();
    const program = {};
    gl.useProgram(program);
    gl.getExtension('WEBGL_multi_draw').multiDrawElementsWEBGL();
    expect(events.filter((event) => event.kind === 'first-draw')).toHaveLength(1);
  });

  it('puts back the pack state it zeroes for its read', () => {
    const gl = new FakeGL();
    gl.pixelStorei(gl.PACK_ROW_LENGTH, 7);
    gl.useProgram({});
    gl.drawRangeElements();
    expect(gl.getParameter(gl.PACK_ROW_LENGTH)).toBe(7);
  });
});

describe('installPageRecorder in a frame', () => {
  it('records nothing in a frame that never holds a canvas', () => {
    stubWindow({ isFrame: true });
    installPageRecorder(PREFIX);
    drawProgramTwice(new FakeGL(), 12, 34);
    expect(events).toEqual([]);
  });

  it('starts the load of a frame with the events it held once a canvas is inserted', () => {
    stubWindow({ isFrame: true });
    installPageRecorder(PREFIX);
    insertCanvas();
    drawProgramTwice(new FakeGL(), 12, 34);
    expect(events.map((event) => event.kind)).toEqual(['navigate', 'canvas', 'first-draw']);
  });

  it('marks each event of a frame with one key of its own', () => {
    stubWindow({ isFrame: true });
    installPageRecorder(PREFIX);
    insertCanvas();
    const keys = new Set(events.map((event) => event.frame));
    expect([keys.size, typeof [...keys][0]]).toEqual([1, 'string']);
  });

  it('names the load of a frame by the title of the page written into its blank first window', () => {
    const window = stubWindow({ isFrame: true, protocol: 'about:', search: '' });
    installPageRecorder(PREFIX);
    window.location = { protocol: 'http:', search: '?id=webview' };
    writeDocument();
    insertCanvas();
    expect(events[0]).toMatchObject({ kind: 'navigate', label: 'TextScene Inspector' });
  });

  it('leaves out the events of the blank page a written page replaces', () => {
    stubWindow({ isFrame: true });
    installPageRecorder(PREFIX);
    drawProgramTwice(new FakeGL(), 12, 34);
    writeDocument();
    insertCanvas();
    expect(events.map((event) => event.kind)).toEqual(['navigate', 'canvas']);
  });

  it('keeps the events a written page records before its document closes', () => {
    stubWindow({ isFrame: true });
    installPageRecorder(PREFIX);
    openDocument();
    drawProgramTwice(new FakeGL(), 12, 34);
    document.close();
    insertCanvas();
    expect(events.map((event) => event.kind)).toEqual(['navigate', 'first-draw', 'canvas']);
  });

  it('keeps the newest 200 events of a frame that has no canvas yet', () => {
    stubWindow({ isFrame: true });
    installPageRecorder(PREFIX);
    const gl = new FakeGL();
    for (let index = 0; index < 205; index++) drawProgramTwice(gl, index, 1);
    insertCanvas();
    const draws = events.filter((event) => event.kind === 'first-draw');
    expect([draws.length, draws[0].shaderLengths[0]]).toEqual([200, 5]);
  });

  it('records a frame whose blank first window navigates to a page that draws', () => {
    stubWindow({ isFrame: true, protocol: 'about:', search: '' });
    installPageRecorder(PREFIX);
    navigateDocument();
    insertDrawnCanvas();
    expect(events.map((event) => event.kind)).toEqual(['navigate', 'canvas']);
  });

  it('starts a new load for each page written into a frame', () => {
    stubWindow({ isFrame: true });
    installPageRecorder(PREFIX);
    insertCanvas();
    writeDocument();
    insertCanvas();
    expect(events.filter((event) => event.kind === 'navigate')).toHaveLength(2);
  });

  it('records the canvas a written page inserts before its document closes', () => {
    stubWindow({ isFrame: true });
    installPageRecorder(PREFIX);
    openDocument();
    insertCanvas();
    expect(events.map((event) => event.kind)).toEqual(['navigate', 'canvas']);
  });
});
