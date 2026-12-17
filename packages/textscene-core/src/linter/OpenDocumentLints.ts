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
  /** The open document, or undefined once it is closed. */
  read(uri: string): Document | undefined;
  /** The document's `res://` root, or null for a document with no root. */
  rootOf(document: Document): Promise<Root | null>;
  providerOf(root: Root): ResourceProvider;
  toShown(document: Document, diagnostics: readonly Diagnostic[]): Shown;
  isSameShown(a: Shown, b: Shown): boolean;
  publish(document: Document, shown: Shown): void;
  onError(uri: string, reason: unknown): void;
}

interface DocumentLint<Shown, Root> {
  readonly session: LintSession;
  timer?: ReturnType<typeof setTimeout>;
  /** Undefined until the first root answer lands. */
  root?: Root | null;
  /** The root question in flight. A newer one replaces it, and only the newest answer lands. */
  walk?: symbol;
  /** Kept until a walk lands, so a newer walk cannot lose a listing change. */
  listingChanged?: boolean;
  /** The last list published, so an equal one is not published again. */
  published?: Shown;
}

export class OpenDocumentLints<Shown, Root, Document extends OpenDocument> {
  /** Written by `lintOf`, deleted by `close`, cleared by `closeAll`. */
  private readonly lints = new Map<string, DocumentLint<Shown, Root>>();

  constructor(
    private readonly newSession: () => LintSession,
    private readonly host: OpenDocumentHost<Shown, Root, Document>,
    public debounceMs: number
  ) {}

  /** Publishes `now` at once, then `later` unless an edit or a close overtook it. */
  lintNow(uri: string): void {
    const document = this.host.read(uri);
    if (document === undefined) return;
    const lint = this.lintOf(uri);
    const version = document.version;
    const root = lint.root ?? null;
    const { now, later } = lint.session.lint(
      document.getText(),
      root === null ? null : this.host.providerOf(root)
    );
    this.publish(document, lint, now);
    later
      ?.then((complete) => {
        if (complete === null || this.lints.get(uri) !== lint) return;
        const current = this.host.read(uri);
        if (current?.version === version) this.publish(current, lint, complete);
      })
      .catch((reason: unknown) => this.host.onError(uri, reason));
    if (lint.root === undefined && lint.walk === undefined) this.walk(uri, document, lint);
  }

  /** Lints after the debounce. A second call for one document replaces the first. */
  schedule(uri: string): void {
    const lint = this.lintOf(uri);
    clearTimeout(lint.timer);
    lint.timer = setTimeout(() => {
      lint.timer = undefined;
      this.lintNow(uri);
    }, this.debounceMs);
  }

  /** Schedules each document whose last lint read a file that `isFile` names under its root. */
  fileChanged(isFile: (root: Root, resPath: string) => boolean): void {
    for (const [uri, lint] of this.lints) {
      const root = lint.root;
      if (root && lint.session.reads.some((path) => isFile(root, path))) this.schedule(uri);
    }
  }

  /** A folder event can stand in for its files, so a changed listing relints a document that read any. */
  rootsChanged(isListingOf: (root: Root) => boolean): void {
    for (const [uri, lint] of this.lints) {
      const document = this.host.read(uri);
      if (document === undefined) continue;
      if (lint.root && lint.session.reads.length > 0 && isListingOf(lint.root)) lint.listingChanged = true;
      this.walk(uri, document, lint);
    }
  }

  /** Forgets the document: its timer, its session and its published list. */
  close(uri: string): void {
    clearTimeout(this.lints.get(uri)?.timer);
    this.lints.delete(uri);
  }

  closeAll(): void {
    for (const lint of this.lints.values()) clearTimeout(lint.timer);
    this.lints.clear();
  }

  private lintOf(uri: string): DocumentLint<Shown, Root> {
    let lint = this.lints.get(uri);
    if (lint === undefined) {
      lint = { session: this.newSession() };
      this.lints.set(uri, lint);
    }
    return lint;
  }

  private publish(
    document: Document,
    lint: DocumentLint<Shown, Root>,
    diagnostics: readonly Diagnostic[]
  ): void {
    const shown = this.host.toShown(document, diagnostics);
    if (lint.published !== undefined && this.host.isSameShown(lint.published, shown)) return;
    lint.published = shown;
    this.host.publish(document, shown);
  }

  private walk(uri: string, document: Document, lint: DocumentLint<Shown, Root>): void {
    const walk = Symbol('walk');
    lint.walk = walk;
    this.host
      .rootOf(document)
      .then((root) => {
        if (lint.walk !== walk || this.lints.get(uri) !== lint) return;
        const listingChanged = lint.listingChanged;
        lint.walk = undefined;
        lint.listingChanged = false;
        if (lint.root !== root) {
          lint.root = root;
          this.lintNow(uri);
        } else if (listingChanged) {
          this.schedule(uri);
        }
      })
      .catch((reason: unknown) => {
        if (lint.walk === walk) lint.walk = undefined;
        this.host.onError(uri, reason);
      });
  }
}
