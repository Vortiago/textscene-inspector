import * as vscode from 'vscode';
import {
  Linter,
  OpenDocumentLints,
  diagnosticRange,
  flooredSeverity,
  type Diagnostic as TscnLintDiagnostic,
} from '@textscene/core/linter';
import { isGodotTextResourcePath } from '@textscene/core/godot';
import { error as logError } from '@textscene/utils/logger';
import { isSamePath, isWithinRoot } from '@textscene/core/resources/resPath';
import { HOST_PATH_CASE } from './hostPathCase';
import { toVscodeRange } from './languageFeatureRanges';
import type { WorkspaceResRoot, WorkspaceResRoots } from './resRoots/workspaceResRoots';
import { EXTENSION_LIST_PATTERN } from './watchPatterns';

/** Fallback when `textscene.diagnostics.lintDebounceMs` is unset. */
export const DEFAULT_LINT_DEBOUNCE_MS = 300;

interface DiagnosticsConfig {
  enabled: boolean;
  debounceMs: number;
}

/** Reads the `textscene.diagnostics.*` settings, with their defaults. */
function readDiagnosticsConfig(): DiagnosticsConfig {
  const config = vscode.workspace.getConfiguration('textscene');
  return {
    enabled: config.get<boolean>('diagnostics.enabled', true),
    debounceMs: config.get<number>('diagnostics.lintDebounceMs', DEFAULT_LINT_DEBOUNCE_MS),
  };
}

const SEVERITY_MAP: Record<TscnLintDiagnostic['severity'], vscode.DiagnosticSeverity> = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
};

/**
 * The editor squiggle for a tier, an unranked one floored to Information. A bare
 * index hands `undefined` to `vscode.Diagnostic`, which defaults to Error, so a
 * malformed severity reads as the most severe thing in the file.
 */
function squiggleFor(severity: TscnLintDiagnostic['severity']): vscode.DiagnosticSeverity {
  return SEVERITY_MAP[flooredSeverity(severity)];
}

/** Minimal slice of `vscode.TextDocument` the mapping needs (testable without a full mock). */
export interface DocumentLineSource {
  lineCount: number;
  lineAt(line: number): { text: string };
}

/**
 * A core diagnostic as a `vscode.Diagnostic`, its squiggle placed by core's `diagnosticRange`.
 * One about the whole file gets a collapsed marker at Ln 1, Col 1 of the Problems panel.
 */
export function toVsCodeDiagnostic(
  diagnostic: TscnLintDiagnostic,
  document: DocumentLineSource
): vscode.Diagnostic {
  const result = new vscode.Diagnostic(
    rangeForDiagnostic(diagnostic, document),
    diagnostic.message,
    squiggleFor(diagnostic.severity)
  );
  result.code = diagnostic.ruleName;
  result.source = 'tscn-lint';
  return result;
}

function rangeForDiagnostic(diagnostic: TscnLintDiagnostic, document: DocumentLineSource): vscode.Range {
  return toVscodeRange(
    diagnosticRange(diagnostic, {
      lineCount: document.lineCount,
      lineLength: (line) => document.lineAt(line).text.length,
    })
  );
}

/**
 * The `tscn` language claims `.tres` as well, so the languageId arm already
 * covers both; the filename arm is the fallback for a document whose
 * association a user has overridden, and it asks `godot/project/resourceFormats` so the
 * editor and the CLI walk answer the same question.
 */
function isTscnDocument(document: vscode.TextDocument): boolean {
  if (document.languageId === 'tscn') return true;
  return isGodotTextResourcePath(document.fileName);
}

/** The events of a file watcher, which `TscnDiagnostics` subscribes to and does not own. */
export type FileEvents = Pick<vscode.FileSystemWatcher, 'onDidChange' | 'onDidCreate' | 'onDidDelete'>;

function sameFileSystem(a: vscode.Uri, b: vscode.Uri): boolean {
  return a.scheme === b.scheme && a.authority === b.authority;
}

function isSameRange(a: vscode.Range, b: vscode.Range): boolean {
  return (
    a.start.line === b.start.line &&
    a.start.character === b.start.character &&
    a.end.line === b.end.line &&
    a.end.character === b.end.character
  );
}

/**
 * Whether two lists show the same entries: code, severity, range and message, in order. The range, not the core line:
 * it ends at its line's current length, so an edit to a flagged line moves it while the core list stays equal.
 */
function isSameList(a: readonly vscode.Diagnostic[], b: readonly vscode.Diagnostic[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (d, i) =>
        d.code === b[i]!.code &&
        d.severity === b[i]!.severity &&
        isSameRange(d.range, b[i]!.range) &&
        d.message === b[i]!.message
    )
  );
}

export class TscnDiagnostics implements vscode.Disposable {
  private readonly _collection: vscode.DiagnosticCollection;
  private readonly _linter = new Linter();
  private readonly _disposables: vscode.Disposable[] = [];
  /** Each linted open document, by URI. Written by `lintDocument` and `_scheduleLint`, deleted on close. */
  private readonly _documents = new Map<string, vscode.TextDocument>();
  private readonly _lints: OpenDocumentLints<
    readonly vscode.Diagnostic[],
    WorkspaceResRoot,
    vscode.TextDocument
  >;
  private _enabled: boolean;

  /**
   * @param resourceFiles - The events of the extension's resource-file watcher, which the glTF files a lint reads
   *   are among
   * @param projectFile - The events of the extension's `project.godot` watcher, which the previews share
   */
  constructor(
    private readonly _roots: WorkspaceResRoots,
    resourceFiles: FileEvents,
    projectFile: FileEvents,
    collection: vscode.DiagnosticCollection = vscode.languages.createDiagnosticCollection('tscn')
  ) {
    this._collection = collection;

    const config = readDiagnosticsConfig();
    this._enabled = config.enabled;
    this._lints = new OpenDocumentLints(
      () => this._linter.session(),
      {
        read: (uri) => this._documents.get(uri),
        rootOf: (document) => this._roots.rootOf(document.uri),
        providerOf: (root) => root.root,
        toShown: (document, diagnostics) =>
          diagnostics.map((diagnostic) => toVsCodeDiagnostic(diagnostic, document)),
        isSameShown: isSameList,
        publish: (document, shown) => this._collection.set(document.uri, shown),
        onError: (uri, reason) => logError(`[TscnDiagnostics] Lint of ${uri} failed:`, reason),
      },
      config.debounceMs
    );

    this._disposables.push(
      vscode.workspace.onDidOpenTextDocument((document) => this.lintDocument(document)),
      vscode.workspace.onDidSaveTextDocument((document) => this.lintDocument(document)),
      vscode.workspace.onDidChangeTextDocument((event) => this._scheduleLint(event.document)),
      vscode.workspace.onDidCloseTextDocument((document) => this._clearDocument(document)),
      vscode.workspace.onDidChangeConfiguration((event) => this._onConfigurationChanged(event))
    );
    this._subscribe(resourceFiles, (uri) => this._onDependencyChanged(uri));
    const extensionList = vscode.workspace.createFileSystemWatcher(EXTENSION_LIST_PATTERN);
    this._disposables.push(extensionList);
    this._subscribe(extensionList, (uri) => this._onDependencyChanged(uri));
    this._disposables.push(
      projectFile.onDidChange((uri) => this._onDependencyChanged(uri)),
      this._roots.onDidInvalidate((uri) => this._onRootInvalidated(uri)),
      // A workspace folder added or removed can move a document into or out of a project.
      vscode.workspace.onDidChangeWorkspaceFolders(() => this._lints.rootsChanged(() => false))
    );

    if (this._enabled) this._lintAllOpen();
  }

  /** No-op while disabled. */
  public lintDocument(document: vscode.TextDocument): void {
    if (!isTscnDocument(document) || !this._enabled) return;
    this._lints.lintNow(this._track(document));
  }

  /** Shares stamped reads with the Problems panel even when the scene is closed. */
  public async lintComplete(uri: vscode.Uri, text: string): Promise<readonly TscnLintDiagnostic[]> {
    const root = await this._roots.rootOf(uri);
    return this._linter.lintComplete(text, root?.root ?? null);
  }

  private _scheduleLint(document: vscode.TextDocument): void {
    if (!isTscnDocument(document) || !this._enabled) return;
    this._lints.schedule(this._track(document));
  }

  /** The document's key, once it is kept for the loop to read. */
  private _track(document: vscode.TextDocument): string {
    const key = document.uri.toString();
    this._documents.set(key, document);
    return key;
  }

  private _lintAllOpen(): void {
    for (const document of vscode.workspace.textDocuments) this.lintDocument(document);
  }

  private _subscribe(events: FileEvents, handler: (uri: vscode.Uri) => void): void {
    this._disposables.push(
      events.onDidCreate(handler),
      events.onDidChange(handler),
      events.onDidDelete(handler)
    );
  }

  private _onDependencyChanged(uri: vscode.Uri): void {
    this._lints.fileChanged((root, path) => {
      const file = root.uriOf(path);
      return file !== null && sameFileSystem(file, uri) && isSamePath(file.path, uri.path, HOST_PATH_CASE);
    });
  }

  private _onRootInvalidated(uri: vscode.Uri): void {
    this._lints.rootsChanged(
      (root) =>
        sameFileSystem(root.uri, uri) &&
        (isWithinRoot(root.uri.path, uri.path, HOST_PATH_CASE) ||
          isWithinRoot(uri.path, root.uri.path, HOST_PATH_CASE))
    );
  }

  /**
   * Reacts to `textscene.diagnostics.*` changes. Disabling clears every diagnostic
   * and cancels pending lints at once, since waiting for the next edit leaves stale
   * Problems entries. Re-enabling re-lints every open document. A debounce change
   * takes effect on the next scheduled lint.
   */
  private _onConfigurationChanged(event: vscode.ConfigurationChangeEvent): void {
    if (!event.affectsConfiguration('textscene.diagnostics')) return;

    const wasEnabled = this._enabled;
    const config = readDiagnosticsConfig();
    this._enabled = config.enabled;
    this._lints.debounceMs = config.debounceMs;

    if (!this._enabled) {
      this._clearAll();
      this._collection.clear();
    } else if (!wasEnabled) {
      this._lintAllOpen();
    }
  }

  private _clearDocument(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    this._lints.close(key);
    this._documents.delete(key);
    this._collection.delete(document.uri);
  }

  private _clearAll(): void {
    this._lints.closeAll();
    this._documents.clear();
  }

  public dispose(): void {
    this._clearAll();

    while (this._disposables.length) {
      this._disposables.pop()?.dispose();
    }

    this._collection.dispose();
  }
}
