import type { ResourceProvider } from '../resources/ResourceProvider.js';
import type { LintSession } from './LintSession.js';
import type { Diagnostic } from './types.js';

/** What the loop reads of an open document: a host's own document type has both. */
export interface OpenDocument {
  readonly version: number;
  getText(): string;
}

/** `Shown` is the host's diagnostic list, `Root` its view of a `res://` root. */
export interface OpenDocumentHost<Shown, Root, Document extends OpenDocument> {
  /** The URI the host's events name the document by. */
  keyOf(document: Document): string;
  /** The document's `res://` root, or null for a document with no root. */
  rootOf(document: Document): Promise<Root | null>;
  providerOf(root: Root): ResourceProvider;
  toShown(document: Document, diagnostics: readonly Diagnostic[]): Shown;
  isSameShown(a: Shown, b: Shown): boolean;
  publish(document: Document, shown: Shown): void;
  onError(document: Document, reason: unknown): void;
}

/** The fields of a host diagnostic that an editor and an LSP diagnostic share. */
export interface ShownDiagnostic {
  readonly code?: unknown;
  readonly severity?: unknown;
  readonly message: unknown;
  readonly range: {
    readonly start: { readonly line: number; readonly character: number };
    readonly end: { readonly line: number; readonly character: number };
  };
}

/**
 * Compares ranges, not core lines: a range ends at its line's length, which an edit can move.
 *
 * @canonical compare two host diagnostic lists
 */
export function isSameShownList(a: readonly ShownDiagnostic[], b: readonly ShownDiagnostic[]): boolean {
  return a.length === b.length && a.every((d, i) => isSameShownDiagnostic(d, b[i]!));
}

function isSameShownDiagnostic(a: ShownDiagnostic, b: ShownDiagnostic): boolean {
  return (
    a.code === b.code &&
    a.severity === b.severity &&
    a.message === b.message &&
    a.range.start.line === b.range.start.line &&
    a.range.start.character === b.range.start.character &&
    a.range.end.line === b.range.end.line &&
    a.range.end.character === b.range.end.character
  );
}

interface DocumentLint<Shown, Root, Document> {
  /** Replaced when the root moves, so no diagnostic read under the old root is shown. */
  session: LintSession;
  /** The newest object the host handed in, so a lint reads the current text and version. */
  document: Document;
  timer?: ReturnType<typeof setTimeout>;
  /** Undefined until the first root answer lands. */
  root?: Root | null;
  /** The root question in flight. A newer one replaces it, and only the newest answer lands. */
  rootQuestion?: symbol;
  /** Kept until an answer lands, so a newer question cannot lose a listing change. */
  listingChanged?: boolean;
  /** The last list published, so an equal one is not published again. */
  published?: Shown;
}

export class OpenDocumentLints<Shown, Root, Document extends OpenDocument> {
  /** Written by `lintOf`, deleted by `close`, cleared by `closeAll`. */
  private readonly lints = new Map<string, DocumentLint<Shown, Root, Document>>();

  constructor(
    private readonly newSession: () => LintSession,
    private readonly host: OpenDocumentHost<Shown, Root, Document>,
    public debounceMs: number
  ) {}

  /** Publishes `now` at once, then `later` unless an edit or a close overtook it. */
  lintNow(document: Document): void {
    this.lint(this.lintOf(document));
  }

  /** Lints after the debounce. A second call for one document replaces the first. */
  schedule(document: Document): void {
    this.scheduleLint(this.lintOf(document));
  }

  /** Schedules each document whose last lint read a file that `isFile` names under its root. */
  fileChanged(isFile: (root: Root, resPath: string) => boolean): void {
    for (const lint of this.lints.values()) {
      const root = lint.root;
      if (root && lint.session.reads.some((path) => isFile(root, path))) this.scheduleLint(lint);
    }
  }

  /** A folder event can stand in for its files, so a changed listing relints a document that read any. */
  rootsChanged(isListingOf: (root: Root) => boolean): void {
    for (const lint of this.lints.values()) {
      if (lint.root && lint.session.reads.length > 0 && isListingOf(lint.root)) lint.listingChanged = true;
    }
    this.askRootsAgain();
  }

  /** Lints at once each document whose root moved. */
  askRootsAgain(): void {
    for (const lint of this.lints.values()) this.askRoot(lint);
  }

  /** Forgets the document: its timer, its session and its published list. */
  close(document: Document): void {
    const key = this.host.keyOf(document);
    clearTimeout(this.lints.get(key)?.timer);
    this.lints.delete(key);
  }

  closeAll(): void {
    for (const lint of this.lints.values()) clearTimeout(lint.timer);
    this.lints.clear();
  }

  private lintOf(document: Document): DocumentLint<Shown, Root, Document> {
    const key = this.host.keyOf(document);
    let lint = this.lints.get(key);
    if (lint === undefined) {
      lint = { session: this.newSession(), document };
      this.lints.set(key, lint);
    }
    lint.document = document;
    return lint;
  }

  private scheduleLint(lint: DocumentLint<Shown, Root, Document>): void {
    clearTimeout(lint.timer);
    lint.timer = setTimeout(() => this.lintFromTimer(lint), this.debounceMs);
  }

  /** A timer throw reaches no caller, and Node ends the process on it, so the host hears of it instead. */
  private lintFromTimer(lint: DocumentLint<Shown, Root, Document>): void {
    try {
      this.lint(lint);
    } catch (reason) {
      this.host.onError(lint.document, reason);
    }
  }

  private lint(lint: DocumentLint<Shown, Root, Document>): void {
    clearTimeout(lint.timer);
    lint.timer = undefined;
    const { document } = lint;
    const version = document.version;
    const root = lint.root ?? null;
    const { now, later } = lint.session.lint(
      document.getText(),
      root === null ? null : this.host.providerOf(root)
    );
    this.publish(lint, now);
    later
      ?.then((complete) => {
        if (complete !== null && this.isOpen(lint) && lint.document.version === version) {
          this.publish(lint, complete);
        }
      })
      .catch((reason: unknown) => this.host.onError(document, reason));
    if (lint.root === undefined && lint.rootQuestion === undefined) this.askRoot(lint);
  }

  private isOpen(lint: DocumentLint<Shown, Root, Document>): boolean {
    return this.lints.get(this.host.keyOf(lint.document)) === lint;
  }

  private publish(lint: DocumentLint<Shown, Root, Document>, diagnostics: readonly Diagnostic[]): void {
    const shown = this.host.toShown(lint.document, diagnostics);
    if (lint.published !== undefined && this.host.isSameShown(lint.published, shown)) return;
    lint.published = shown;
    this.host.publish(lint.document, shown);
  }

  private askRoot(lint: DocumentLint<Shown, Root, Document>): void {
    const question = Symbol('root question');
    lint.rootQuestion = question;
    this.host
      .rootOf(lint.document)
      .then((root) => {
        if (lint.rootQuestion !== question || !this.isOpen(lint)) return;
        const listingChanged = lint.listingChanged;
        const linted = lint.root ?? null;
        lint.rootQuestion = undefined;
        lint.listingChanged = false;
        lint.root = root;
        if (linted !== root) {
          if (linted !== null) lint.session = this.newSession();
          this.lint(lint);
        } else if (listingChanged) {
          this.scheduleLint(lint);
        }
      })
      .catch((reason: unknown) => {
        if (lint.rootQuestion === question) lint.rootQuestion = undefined;
        this.host.onError(lint.document, reason);
      });
  }
}
