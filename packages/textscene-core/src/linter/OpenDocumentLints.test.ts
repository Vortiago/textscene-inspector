import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResourceProvider } from '../resources/ResourceProvider.js';
import { LintSession, type ProjectLint } from './LintSession.js';
import {
  OpenDocumentLints,
  isSameShownList,
  type OpenDocumentHost,
  type ShownDiagnostic,
} from './OpenDocumentLints.js';
import type { Diagnostic } from './types.js';

const URI = 'file:///game/main.tscn';
const OTHER_URI = 'file:///game/other.tscn';
const DEBOUNCE_MS = 300;

interface Root {
  readonly name: string;
  readonly provider: ResourceProvider;
}

function rootNamed(name: string): Root {
  return { name, provider: { loadResource: async () => null } };
}

function diagnostic(message: string): Diagnostic {
  return { severity: 'error', message, nodeName: 'Root', nodeType: 'Node', ruleName: 'test-rule' };
}

class Document {
  constructor(
    public readonly uri: string,
    public text: string,
    public version = 1
  ) {}
  getText(): string {
    return this.text;
  }
}

/** A text with no `crossFile` uses nothing a cross-file rule reads. `finishRead` settles a read. */
interface Finding {
  readonly local: string[];
  readonly crossFile?: string[];
  readonly reads?: string[];
}

/** A host over a map of open documents, whose lints find what `findings` holds for the text. */
class FakeHost implements OpenDocumentHost<string[], Root, Document> {
  readonly documents = new Map<string, Document>();
  readonly published: { uri: string; shown: string[] }[] = [];
  readonly errors: unknown[] = [];
  readonly providersLinted: (ResourceProvider | null)[] = [];
  readonly findings = new Map<string, Finding>();
  readonly reads: { resolve: (messages: Diagnostic[]) => void; reject: (reason: unknown) => void }[] = [];
  rootAnswers: Promise<Root | null>[] = [];
  sessionsMade = 0;

  open(uri: string, text: string): Document {
    const document = new Document(uri, text);
    this.documents.set(uri, document);
    return document;
  }

  newSession = (): LintSession => {
    this.sessionsMade++;
    return new LintSession((content, provider) => this.lintProject(content, provider));
  };

  private lintProject(content: string, provider: ResourceProvider | null): ProjectLint {
    this.providersLinted.push(provider);
    const finding = this.findings.get(content) ?? { local: [] };
    const local = finding.local.map(diagnostic);
    if (provider === null || finding.crossFile === undefined) {
      return { local, gltfUses: new Map(), crossFile: null, reads: [] };
    }
    const crossFile = new Promise<Diagnostic[]>((resolve, reject) => this.reads.push({ resolve, reject }));
    return { local, gltfUses: new Map(), crossFile, reads: finding.reads ?? [] };
  }

  /** Settles the oldest pending read with the cross-file messages of `text`. */
  finishRead(text: string): void {
    this.reads.shift()!.resolve((this.findings.get(text)!.crossFile ?? []).map(diagnostic));
  }

  doc(uri: string): Document {
    return this.documents.get(uri)!;
  }

  keyOf(document: Document): string {
    return document.uri;
  }

  rootOf(): Promise<Root | null> {
    return this.rootAnswers.shift() ?? Promise.resolve(null);
  }

  providerOf(root: Root): ResourceProvider {
    return root.provider;
  }

  toShown(_document: Document, diagnostics: readonly Diagnostic[]): string[] {
    return diagnostics.map((d) => d.message);
  }

  isSameShown(a: string[], b: string[]): boolean {
    return a.join('\n') === b.join('\n');
  }

  publish(document: Document, shown: string[]): void {
    this.published.push({ uri: document.uri, shown });
  }

  onError(_document: Document, reason: unknown): void {
    this.errors.push(reason);
  }

  shownFor(uri: string): string[][] {
    return this.published.filter((entry) => entry.uri === uri).map((entry) => entry.shown);
  }
}

/** Lets every settled promise run its callbacks. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

let host: FakeHost;
let lints: OpenDocumentLints<string[], Root, Document>;

beforeEach(() => {
  vi.useFakeTimers();
  host = new FakeHost();
  lints = new OpenDocumentLints(host.newSession, host, DEBOUNCE_MS);
});

afterEach(() => {
  lints.closeAll();
  vi.useRealTimers();
});

/** Opens `uri` with `text` under `root`, and settles the lint the root's answer starts. */
async function openWithRoot(uri: string, text: string, finding: Finding, root = rootNamed('game')) {
  host.findings.set(text, finding);
  const document = host.open(uri, text);
  host.rootAnswers.push(Promise.resolve(root));
  lints.lintNow(host.doc(uri));
  await settle();
  if (finding.crossFile !== undefined) host.finishRead(text);
  await settle();
  return { document, root };
}

describe('OpenDocumentLints.lintNow', () => {
  it('makes one session for each open document and keeps it across lints', () => {
    host.open(URI, 'a');
    host.open(OTHER_URI, 'b');

    lints.lintNow(host.doc(URI));
    lints.lintNow(host.doc(URI));
    lints.lintNow(host.doc(OTHER_URI));

    expect(host.sessionsMade).toBe(2);
  });

  it('lints the newest object the host hands in for a document', () => {
    host.findings.set('b', { local: ['newer'] });
    host.open(URI, 'a');
    lints.schedule(host.doc(URI));

    lints.lintNow(new Document(URI, 'b'));

    expect(host.shownFor(URI)).toEqual([['newer']]);
  });

  it('makes a new session for a document closed and opened again', () => {
    host.open(URI, 'a');
    lints.lintNow(host.doc(URI));
    lints.close(host.doc(URI));

    lints.lintNow(host.doc(URI));

    expect(host.sessionsMade).toBe(2);
  });

  it('publishes the file-local list now, then the full list once the read lands', async () => {
    host.findings.set('a', { local: ['local'], crossFile: ['gltf'] });
    host.open(URI, 'a');
    host.rootAnswers.push(Promise.resolve(rootNamed('game')));

    lints.lintNow(host.doc(URI));
    await settle();
    expect(host.shownFor(URI)).toEqual([['local']]);
    host.finishRead('a');
    await settle();

    expect(host.shownFor(URI).at(-1)!.slice().sort()).toEqual(['gltf', 'local']);
  });

  it('publishes no full list for a document edited since its lint', async () => {
    const { document } = await openWithRoot(URI, 'a', { local: [], crossFile: ['gltf'] });
    host.published.length = 0;
    host.findings.set('a', { local: [], crossFile: ['newer'] });

    lints.lintNow(host.doc(URI));
    document.version = 2;
    host.finishRead('a');
    await settle();

    expect(host.shownFor(URI)).toEqual([]);
  });

  it('publishes no full list for a document closed and opened again while it was read', async () => {
    await openWithRoot(URI, 'a', { local: [], crossFile: ['gltf'] });
    host.published.length = 0;
    host.findings.set('a', { local: [], crossFile: ['stale'] });

    lints.lintNow(host.doc(URI));
    lints.close(host.doc(URI));
    lints.lintNow(host.doc(URI));
    host.finishRead('a');
    await settle();

    expect(host.shownFor(URI).flat()).not.toContain('stale');
  });

  it('publishes nothing while the shown list stays equal', async () => {
    host.findings.set('a', { local: ['local'] });
    host.open(URI, 'a');

    lints.lintNow(host.doc(URI));
    lints.lintNow(host.doc(URI));
    await settle();
    lints.lintNow(host.doc(URI));

    expect(host.shownFor(URI)).toEqual([['local']]);
  });

  it('lints first with no root, then again with the root once it answers', async () => {
    const root = rootNamed('game');
    host.open(URI, 'a');
    host.rootAnswers.push(Promise.resolve(root));

    lints.lintNow(host.doc(URI));
    await settle();

    expect(host.providersLinted).toEqual([null, root.provider]);
  });

  it('lints once for a document whose root answer is null', async () => {
    host.open(URI, 'a');
    host.rootAnswers.push(Promise.resolve(null));

    lints.lintNow(host.doc(URI));
    await settle();

    expect(host.providersLinted).toEqual([null]);
  });

  it('asks for the root once while an answer is pending', async () => {
    host.open(URI, 'a');
    const rootOf = vi.spyOn(host, 'rootOf');

    lints.lintNow(host.doc(URI));
    lints.lintNow(host.doc(URI));
    await settle();
    lints.lintNow(host.doc(URI));

    expect(rootOf).toHaveBeenCalledTimes(1);
  });

  it('reports a rejected read and publishes nothing for it', async () => {
    await openWithRoot(URI, 'a', { local: [], crossFile: ['gltf'] });
    host.published.length = 0;
    host.findings.set('a', { local: [], crossFile: ['other'] });

    lints.lintNow(host.doc(URI));
    host.reads.shift()!.reject(new Error('read failed'));
    await settle();

    expect(host.errors).toEqual([new Error('read failed')]);
    expect(host.published).toEqual([]);
  });

  it('reports a rejected root answer and lints no further', async () => {
    host.open(URI, 'a');
    host.rootAnswers.push(Promise.reject(new Error('root lookup failed')));

    lints.lintNow(host.doc(URI));
    await settle();

    expect(host.errors).toEqual([new Error('root lookup failed')]);
    expect(host.providersLinted).toEqual([null]);
  });
});

describe('OpenDocumentLints.schedule', () => {
  it('lints once after the debounce, however many times it is called', async () => {
    host.open(URI, 'a');

    lints.schedule(host.doc(URI));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1);
    lints.schedule(host.doc(URI));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 1);
    expect(host.sessionsMade).toBe(1);
    expect(host.providersLinted).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);

    expect(host.providersLinted).toEqual([null]);
  });

  it('uses a debounce set after construction', async () => {
    host.open(URI, 'a');
    lints.debounceMs = 50;

    lints.schedule(host.doc(URI));
    await vi.advanceTimersByTimeAsync(50);

    expect(host.providersLinted).toContain(null);
  });

  it('holds one timer for each document', async () => {
    host.open(URI, 'a');
    host.open(OTHER_URI, 'b');

    lints.schedule(host.doc(URI));
    lints.schedule(host.doc(OTHER_URI));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(host.shownFor(URI)).toEqual([[]]);
    expect(host.shownFor(OTHER_URI)).toEqual([[]]);
  });

  it('reports a lint that throws after the debounce', async () => {
    host.open(URI, 'a');
    vi.spyOn(host, 'toShown').mockImplementation(() => {
      throw new Error('convert failed');
    });

    lints.schedule(host.doc(URI));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(host.errors).toEqual([new Error('convert failed')]);
  });

  it('drops the pending lint of a closed document', async () => {
    host.open(URI, 'a');

    lints.schedule(host.doc(URI));
    lints.close(host.doc(URI));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(vi.getTimerCount()).toBe(0);
    expect(host.published).toEqual([]);
  });

  it('drops every pending lint on closeAll', () => {
    host.open(URI, 'a');
    host.open(OTHER_URI, 'b');

    lints.schedule(host.doc(URI));
    lints.schedule(host.doc(OTHER_URI));
    lints.closeAll();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('OpenDocumentLints.fileChanged', () => {
  it('lints again only the documents whose last lint read the file', async () => {
    await openWithRoot(URI, 'a', { local: [], crossFile: ['gltf'], reads: ['res://tree.glb'] });
    await openWithRoot(OTHER_URI, 'b', { local: [], crossFile: ['gltf'], reads: ['res://rock.glb'] });
    host.providersLinted.length = 0;

    lints.fileChanged((root, resPath) => root.name === 'game' && resPath === 'res://tree.glb');
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(host.providersLinted).toHaveLength(1);
    expect(host.reads).toHaveLength(1);
  });

  it('lints nothing for a document whose root has not answered', () => {
    host.findings.set('a', { local: [], crossFile: ['gltf'], reads: ['res://tree.glb'] });
    host.open(URI, 'a');
    host.rootAnswers.push(new Promise(() => {}));
    lints.lintNow(host.doc(URI));

    lints.fileChanged(() => true);

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('OpenDocumentLints.askRootsAgain', () => {
  it('lints at once a document whose root moved', async () => {
    await openWithRoot(URI, 'a', { local: [] });
    const moved = rootNamed('moved');
    host.rootAnswers.push(Promise.resolve(moved));
    host.providersLinted.length = 0;

    lints.askRootsAgain();
    await settle();

    expect(host.providersLinted).toEqual([moved.provider]);
  });

  it('lints nothing for a document whose root stayed', async () => {
    const { root } = await openWithRoot(URI, 'a', { local: [] });
    host.rootAnswers.push(Promise.resolve(root));
    host.providersLinted.length = 0;

    lints.askRootsAgain();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(host.providersLinted).toEqual([]);
  });

  it("shows none of the old root's cross-file diagnostics once the root moves", async () => {
    await openWithRoot(URI, 'a', { local: [], crossFile: ['old root'] });
    host.rootAnswers.push(Promise.resolve(rootNamed('moved')));
    host.published.length = 0;

    lints.askRootsAgain();
    await settle();

    expect(host.shownFor(URI)).toEqual([[]]);
  });

  it('reports a rejected answer and keeps the root it had', async () => {
    const { root } = await openWithRoot(URI, 'a', { local: [] });
    host.rootAnswers.push(Promise.reject(new Error('root lookup failed')));
    host.providersLinted.length = 0;

    lints.askRootsAgain();
    await settle();
    lints.lintNow(host.doc(URI));

    expect(host.errors).toEqual([new Error('root lookup failed')]);
    expect(host.providersLinted).toEqual([root.provider]);
  });
});

describe('OpenDocumentLints.close', () => {
  it('drops the root answer that lands after the close', async () => {
    host.open(URI, 'a');
    host.rootAnswers.push(Promise.resolve(rootNamed('game')));
    lints.lintNow(host.doc(URI));

    lints.close(host.doc(URI));
    await settle();

    expect(host.providersLinted).toEqual([null]);
  });

  it('leaves the other documents open', async () => {
    host.open(URI, 'a');
    host.open(OTHER_URI, 'b');
    lints.schedule(host.doc(OTHER_URI));

    lints.close(host.doc(URI));
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(host.shownFor(OTHER_URI)).toEqual([[]]);
  });
});

describe('OpenDocumentLints.rootsChanged', () => {
  it('lints again, after the debounce, a document that read from a root whose listing changed', async () => {
    const { root } = await openWithRoot(URI, 'a', {
      local: [],
      crossFile: ['gltf'],
      reads: ['res://tree.glb'],
    });
    host.rootAnswers.push(Promise.resolve(root));
    host.providersLinted.length = 0;

    lints.rootsChanged((changed) => changed === root);
    await settle();
    expect(host.providersLinted).toEqual([]);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(host.providersLinted).toEqual([root.provider]);
  });

  it('leaves a document that read nothing, though its root listing changed', async () => {
    const { root } = await openWithRoot(URI, 'a', { local: [] });
    host.rootAnswers.push(Promise.resolve(root));
    host.providersLinted.length = 0;

    lints.rootsChanged(() => true);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(host.providersLinted).toEqual([]);
  });

  it('keeps a listing change across a newer root question that overtakes its own', async () => {
    const { root } = await openWithRoot(URI, 'a', {
      local: [],
      crossFile: ['gltf'],
      reads: ['res://tree.glb'],
    });
    host.rootAnswers.push(Promise.resolve(root), Promise.resolve(root));
    host.providersLinted.length = 0;

    lints.rootsChanged((changed) => changed === root);
    lints.rootsChanged(() => false);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(host.providersLinted).toEqual([root.provider]);
  });
});

describe('isSameShownList', () => {
  function shown(overrides: Partial<ShownDiagnostic> = {}): ShownDiagnostic[] {
    const range = { start: { line: 1, character: 0 }, end: { line: 1, character: 5 } };
    return [{ code: 'a-rule', severity: 1, message: 'a finding', range, ...overrides }];
  }

  it('holds two lists of equal entries the same', () => {
    expect(isSameShownList(shown(), shown())).toBe(true);
  });

  it.each<[string, Partial<ShownDiagnostic>]>([
    ['message', { message: 'another finding' }],
    ['severity', { severity: 2 }],
    ['code', { code: 'another-rule' }],
    ['line', { range: { start: { line: 2, character: 0 }, end: { line: 2, character: 5 } } }],
    ['line end', { range: { start: { line: 1, character: 0 }, end: { line: 1, character: 9 } } }],
  ])('tells apart two lists whose entry differs in its %s', (_field, overrides) => {
    expect(isSameShownList(shown(), shown(overrides))).toBe(false);
  });

  it('tells apart two lists of different lengths', () => {
    expect(isSameShownList(shown(), [])).toBe(false);
  });
});
