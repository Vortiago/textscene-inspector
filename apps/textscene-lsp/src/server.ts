/**
 * The tscn-lsp language server: LSP over stdio, with the core language features and linter
 * behind it. It serves any client (Neovim, Helix, Zed, Emacs, Sublime) the same hover,
 * completion, quick fixes, folding, symbols, navigation and diagnostics the VS Code extension
 * host process provides. It imports no React and no THREE: the bundle runs in plain Node.
 */

import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createConnection,
  DidChangeWatchedFilesNotification,
  FileChangeType,
  ProposedFeatures,
  TextDocumentSyncKind,
  TextDocuments,
  type CodeAction,
  type CompletionItem,
  type DocumentLink,
  type DocumentSymbol,
  type Hover,
  type InitializeParams,
  type Diagnostic as LspDiagnostic,
  type InitializeResult,
  type Location,
  type Range,
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { Linter, OpenDocumentLints, isSameShownList } from '@textscene/core/linter';
import {
  COMPLETION_TRIGGER_CHARACTERS,
  codeActions,
  completionsAt,
  createLanguageDocument,
  definitionRangeAt,
  documentHighlights,
  documentSymbols,
  foldingRanges,
  hoverAt,
  resPathAt,
  resPathOccurrences,
  resPathReferencesAt,
  type LanguageDocument,
} from '@textscene/core/languageFeatures';
import {
  toLspCodeAction,
  toLspCompletion,
  toLspDiagnostic,
  toLspFoldingRange,
  toLspHighlight,
  toLspHover,
  toLspSymbol,
} from './lspConvert';
import { DISK_PATH_CASE, createDiskResRoots } from '@textscene/core/resources/diskProject';
import type { ResRoot, ResRoots } from '@textscene/core/resources/resRoots';
import { isSamePath } from '@textscene/core/resources/resPath';

/** Wait after the last edit before a lint, so a burst of keystrokes lints once. */
const LINT_DEBOUNCE_MS = 300;

/** Where a definition in another file lands: its first character. */
const FILE_START: Range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

const connection = createConnection(ProposedFeatures.all, process.stdin, process.stdout);
const documents = new TextDocuments(TextDocument);
const linter = new Linter();

/**
 * The roots of the open documents' scenes, every answer read from the disk. Written by `onInitialize`, once the
 * client's root URI is known, and read by the requests that follow.
 */
let resRoots: ResRoots = createDiskResRoots(null);

/** Whether the client registers a file watcher at the server's request. Written once, by `onInitialize`. */
let canWatchFiles = false;

/**
 * Each open document's model at its latest version, written by `modelOf` and cleared on
 * close. A client sends several requests per edit, and they share one parse.
 */
const modelByUri = new Map<string, { readonly version: number; readonly model: LanguageDocument }>();

function filePathOf(uri: string): string | null {
  try {
    return fileURLToPath(uri);
  } catch {
    // A non-file URI names no path on disk, so it belongs to no project.
    return null;
  }
}

/** A watcher can name a file through a link, and a root through the spelling it was found by. */
function realPathOf(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    // A deleted file has no real path, so it keeps the spelling the watcher gave.
    return path;
  }
}

function workspaceRootOf(params: InitializeParams): string | null {
  const uri =
    params.rootUri ??
    params.workspaceFolders?.[0]?.uri ??
    (params.rootPath ? pathToFileURL(params.rootPath).toString() : null);
  return uri === null ? null : filePathOf(uri);
}

/**
 * The `res://` root of the document's file: its project, or its own directory inside the workspace. A document
 * with no file path has no directory, so it takes the workspace's project, or none.
 */
function rootForUri(uri: string): Promise<ResRoot | null> {
  const path = filePathOf(uri);
  return path === null ? resRoots.workspaceRoot() : resRoots.rootOf(path);
}

/** Each open document's lint: written by the content, watched-file and open handlers, cleared on close. */
const lints = new OpenDocumentLints<LspDiagnostic[], ResRoot, TextDocument>(
  () => linter.session(),
  {
    keyOf: (document) => document.uri,
    rootOf: (document) => rootForUri(document.uri),
    providerOf: (root) => root,
    toShown: (document, diagnostics) =>
      diagnostics.map((diagnostic) => toLspDiagnostic(diagnostic, document)),
    isSameShown: isSameShownList,
    publish: (document, diagnostics) => connection.sendDiagnostics({ uri: document.uri, diagnostics }),
    onError: (document, reason) => connection.console.error(`[Lint] ${document.uri}: ${String(reason)}`),
  },
  LINT_DEBOUNCE_MS
);

/** The model a request reads, or undefined for a document the client never opened. */
function modelOf(uri: string): LanguageDocument | undefined {
  const document = documents.get(uri);
  if (document === undefined) return undefined;
  const cached = modelByUri.get(uri);
  if (cached !== undefined && cached.version === document.version) return cached.model;
  const model = createLanguageDocument(document.getText());
  modelByUri.set(uri, { version: document.version, model });
  return model;
}

/** The file URL a `res://` path names, or undefined for a path with no file in the project. */
async function resPathFileUrl(root: ResRoot | null, path: string): Promise<string | undefined> {
  const file = root === null ? null : await root.resolve(path);
  return file === null ? undefined : pathToFileURL(file).toString();
}

/** The text on disk of the file at `path` under `root`, or null for a file that is no text resource. */
async function readFileText(root: ResRoot, path: string): Promise<string | null> {
  const content = await root.loadResource(path);
  return typeof content === 'string' ? content : null;
}

/** The open documents that have a file path, each beside that path. Taken once per request. */
function openDocumentFiles(): { file: string; document: TextDocument }[] {
  return documents.all().flatMap((document) => {
    const file = filePathOf(document.uri);
    return file === null ? [] : [{ file, document }];
  });
}

connection.onInitialize((params: InitializeParams): InitializeResult => {
  resRoots = createDiskResRoots(workspaceRootOf(params));
  canWatchFiles = params.capabilities.workspace?.didChangeWatchedFiles?.dynamicRegistration === true;
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Full,
      completionProvider: {
        triggerCharacters: [...COMPLETION_TRIGGER_CHARACTERS],
        resolveProvider: false,
      },
      hoverProvider: true,
      codeActionProvider: { codeActionKinds: ['quickfix'] },
      foldingRangeProvider: true,
      documentSymbolProvider: true,
      definitionProvider: true,
      referencesProvider: true,
      documentHighlightProvider: true,
      documentLinkProvider: { resolveProvider: false },
    },
  };
});

connection.onInitialized(() => {
  if (!canWatchFiles) return;
  // Every file: a new texture changes path completion, and a new project.godot moves a root.
  connection.client
    .register(DidChangeWatchedFilesNotification.type, { watchers: [{ globPattern: '**/*' }] })
    .catch((error: unknown) => {
      // A client that refuses still refreshes the project each time a document opens.
      connection.console.warn(`[Watch] the client refused a file watcher: ${String(error)}`);
    });
});

connection.onDidChangeWatchedFiles(({ changes }) => {
  const changed: string[] = [];
  const appearedOrWent: string[] = [];
  for (const { uri, type } of changes) {
    const path = filePathOf(uri);
    if (path === null) continue;
    changed.push(path);
    // A saved file keeps its place in every root and listing. Only a file that appears or goes changes one.
    if (type !== FileChangeType.Changed) appearedOrWent.push(path);
  }
  const changedRealPaths = changed.map(realPathOf);
  lints.fileChanged((root, resPath) => {
    const file = root.pathOf(resPath);
    if (file === null) return false;
    const real = realPathOf(file);
    return changedRealPaths.some((path) => isSamePath(real, path, DISK_PATH_CASE));
  });
  if (appearedOrWent.length === 0) return;
  const changedListings = new Set(appearedOrWent.flatMap((path) => [...resRoots.invalidate(path)]));
  lints.rootsChanged((root) => changedListings.has(root));
});

connection.onExit(() => {
  process.exit(0);
});

connection.onCompletion(async (params): Promise<CompletionItem[] | null> => {
  const model = modelOf(params.textDocument.uri);
  if (model === undefined) return null;
  const listPaths = async (): Promise<readonly string[]> => {
    const root = await rootForUri(params.textDocument.uri);
    return root === null ? [] : root.listPaths();
  };
  return (await completionsAt(model, params.position, { listPaths })).map(toLspCompletion);
});

connection.onHover((params): Hover | null => {
  const model = modelOf(params.textDocument.uri);
  if (model === undefined) return null;
  const hover = hoverAt(model, params.position);
  return hover === undefined ? null : toLspHover(hover);
});

connection.onCodeAction((params): CodeAction[] | null => {
  const model = modelOf(params.textDocument.uri);
  if (model === undefined) return null;
  return codeActions(model, params.range).map((action) => toLspCodeAction(action, params.textDocument.uri));
});

connection.onFoldingRanges((params) => {
  const model = modelOf(params.textDocument.uri);
  return model === undefined ? null : foldingRanges(model).map(toLspFoldingRange);
});

connection.onDocumentSymbol((params): DocumentSymbol[] | null => {
  const model = modelOf(params.textDocument.uri);
  return model === undefined ? null : documentSymbols(model).map(toLspSymbol);
});

connection.onDefinition(async (params): Promise<Location | null> => {
  const model = modelOf(params.textDocument.uri);
  if (model === undefined) return null;

  const declaration = definitionRangeAt(model, params.position);
  if (declaration !== undefined) return { uri: params.textDocument.uri, range: declaration };

  const occurrence = resPathAt(model, params.position);
  if (occurrence === undefined) return null;
  const target = await resPathFileUrl(await rootForUri(params.textDocument.uri), occurrence.path);
  return target === undefined ? null : { uri: target, range: FILE_START };
});

connection.onReferences(async (params, token): Promise<Location[] | null> => {
  const model = modelOf(params.textDocument.uri);
  if (model === undefined) return null;
  const root = await rootForUri(params.textDocument.uri);
  if (root === null) return [];
  const openFiles = openDocumentFiles();
  const references = await resPathReferencesAt(model, params.position, {
    listPaths: () => root.listPaths(),
    openText: (path) => {
      const file = root.pathOf(path);
      if (file === null) return undefined;
      return openFiles.find((open) => isSamePath(open.file, file, DISK_PATH_CASE))?.document.getText();
    },
    readFile: (path) => readFileText(root, path),
    isCancelled: () => token.isCancellationRequested,
  });
  return references.flatMap(({ file, range }) => {
    const path = root.pathOf(file);
    return path === null ? [] : [{ uri: pathToFileURL(path).toString(), range }];
  });
});

connection.onDocumentHighlight((params) => {
  const model = modelOf(params.textDocument.uri);
  return model === undefined ? null : documentHighlights(model, params.position).map(toLspHighlight);
});

connection.onDocumentLinks(async (params): Promise<DocumentLink[]> => {
  const model = modelOf(params.textDocument.uri);
  if (model === undefined) return [];
  const root = await rootForUri(params.textDocument.uri);
  const links = resPathOccurrences(model);
  // One check per distinct path, all at once: a scene often names one file many times.
  const paths = [...new Set(links.map((link) => link.path))];
  const targetByPath = new Map(
    await Promise.all(paths.map(async (path) => [path, await resPathFileUrl(root, path)] as const))
  );
  return links.map(({ path, range }) => {
    const target = targetByPath.get(path);
    return target === undefined ? { range } : { range, target };
  });
});

// A watcher cannot see a project.godot created above the workspace, so opening a document reads the disk again. This
// also covers a client that watches no files.
documents.onDidOpen(() => {
  resRoots.invalidateAll();
  // A lint keeps its document's root until asked again, so the documents already open walk again too.
  lints.askRootsAgain();
});

documents.onDidChangeContent((event) => {
  lints.schedule(event.document);
});

documents.onDidClose((event) => {
  lints.close(event.document);
  modelByUri.delete(event.document.uri);
  connection.sendDiagnostics({ uri: event.document.uri, diagnostics: [] });
});

documents.listen(connection);
connection.listen();
