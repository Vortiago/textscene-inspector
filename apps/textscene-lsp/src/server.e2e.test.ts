/**
 * End-to-end tests over JSON-RPC: build the server bundle, spawn it, and speak LSP over its
 * stdio. A smoke test proves the framing and the capability wiring. The answer tests open the
 * shared fixture project and check every feature against `answers.json`, which the VS Code
 * suites check too, so both hosts give one answer for one position (ADR-0049).
 */

import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CompletionItemKind,
  FileChangeType,
  SymbolKind,
  type Location,
  type Range,
} from 'vscode-languageserver/node';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  cursorIn,
  loadAnswers,
  rangeTuple,
  sortedFileRanges,
  sortedRanges,
  type CursorSpec,
  type FileRange,
} from '@textscene/dev-kit';
import { FIXTURE_DIR, PROJECT_DIR, projectText } from './languageFeatureAnswers.testkit';
import {
  BUILD_SERVER_COMMAND,
  repoRoot,
  spawnServer,
  withInitializedServer,
  type LspClient,
} from './lspClient.testkit';

const SCENE_URI = 'file:///scene.tscn';

const SCENE = `[gd_scene format=3]

[node name="Root" type="MeshInstance3D"]
visible = true
mesh = SubResource("missing")
`;

/**
 * One test: a server spawned, its handshake, and its answers, which a loaded runner finishes well
 * inside this. Each request and each awaited notification keeps the client's own shorter timeout.
 */
const SERVER_TIMEOUT_MS = 60_000;

interface LspRange {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

interface LspTextEdit {
  range: LspRange;
  newText: string;
}

interface LspSymbol {
  name: string;
  detail: string;
  kind: number;
  range: LspRange;
  selectionRange: LspRange;
  children?: LspSymbol[];
}

const answers = loadAnswers(FIXTURE_DIR);

beforeAll(() => {
  execSync(BUILD_SERVER_COMMAND, { cwd: repoRoot, stdio: 'pipe' });
}, 120_000);

describe('tscn-lsp end-to-end', () => {
  it(
    'initializes, hovers a class and returns the scene tree over stdio',
    async () => {
      await withInitializedServer(null, async (client) => {
        client.notify('textDocument/didOpen', {
          textDocument: { uri: SCENE_URI, languageId: 'tscn', version: 1, text: SCENE },
        });

        // The debounced lint pushes diagnostics. The scene's `SubResource("missing")` is one.
        const published = (await client.waitForNotification('textDocument/publishDiagnostics')) as {
          diagnostics: Array<{ message: string }>;
        };
        expect(published.diagnostics.length).toBeGreaterThan(0);

        const hover = await client.result<{ contents: { value: string } }>('textDocument/hover', {
          textDocument: { uri: SCENE_URI },
          position: { line: 2, character: 26 },
        });
        expect(hover.contents.value).toContain('Node3D');

        const tree = await client.result<LspSymbol[]>('textDocument/documentSymbol', {
          textDocument: { uri: SCENE_URI },
        });
        expect(tree.map((symbol) => symbol.name)).toEqual(['Root']);
        expect(tree[0]!.detail).toBe('MeshInstance3D');
      });
    },
    SERVER_TIMEOUT_MS
  );

  it(
    'announces every language feature in its capabilities',
    async () => {
      const { child, client } = spawnServer();
      try {
        const { capabilities } = await client.result<{ capabilities: Record<string, unknown> }>(
          'initialize',
          {
            processId: process.pid,
            rootUri: null,
            capabilities: {},
          }
        );
        expect(capabilities).toMatchObject({
          hoverProvider: true,
          completionProvider: { triggerCharacters: ['"', '=', '.', '/', '('] },
          codeActionProvider: { codeActionKinds: ['quickfix'] },
          foldingRangeProvider: true,
          documentSymbolProvider: true,
          definitionProvider: true,
          referencesProvider: true,
          documentHighlightProvider: true,
          documentLinkProvider: { resolveProvider: false },
        });
      } finally {
        child.kill();
      }
    },
    SERVER_TIMEOUT_MS
  );
});

/** The URI of a file in a project directory, as a client sends it. */
function fileUri(projectDir: string, file: string): string {
  return pathToFileURL(join(projectDir, file)).toString();
}

/** A project-relative path with forward slashes, so an answer reads the same on Windows. */
function projectPath(projectDir: string, uri: string): string {
  return relative(projectDir, fileURLToPath(uri)).split(sep).join('/');
}

/** Opens a committed project file in the server, at `directory` under `projectDir`, and returns its URI. */
function open(client: LspClient, projectDir: string, file: string, directory = '.'): string {
  const uri = fileUri(projectDir, join(directory, file));
  client.notify('textDocument/didOpen', {
    textDocument: { uri, languageId: 'tscn', version: 1, text: projectText(file) },
  });
  return uri;
}

/** Opens the file a cursor names, at `directory` under `projectDir`, and returns the request params for that cursor. */
function openAt(client: LspClient, at: CursorSpec, projectDir = PROJECT_DIR, directory = '.') {
  const uri = open(client, projectDir, at.file, directory);
  return { textDocument: { uri }, position: cursorIn(projectText(at.file).split('\n'), at) };
}

/** Runs `use` against a fresh server rooted at the committed fixture project. */
function inProject(use: (client: LspClient) => Promise<void>): Promise<void> {
  return withInitializedServer(pathToFileURL(PROJECT_DIR).toString(), use);
}

/** The params of a references request at a cursor. The cursor's own occurrence counts either way. */
function referencesParams(cursor: Pick<ReturnType<typeof openAt>, 'textDocument' | 'position'>) {
  return { ...cursor, context: { includeDeclaration: true } };
}

/** The locations a references request answered, as project files and ranges. */
function fileRangesOf(projectDir: string, locations: readonly Location[] | null): FileRange[] {
  return (locations ?? []).map(({ uri, range }) => ({
    file: projectPath(projectDir, uri),
    range: rangeTuple(range),
  }));
}

function labelsOf(items: ReadonlyArray<{ label: string }> | null): string[] {
  return (items ?? []).map((item) => item.label);
}

/** `text` with each edit applied, the last first, so an earlier edit keeps its offsets. */
function applyEdits(text: string, edits: readonly LspTextEdit[]): string {
  const lines = text.split('\n');
  const offsetOf = (position: { line: number; character: number }) =>
    lines.slice(0, position.line).reduce((sum, line) => sum + line.length + 1, 0) + position.character;
  const ordered = [...edits].sort((a, b) => offsetOf(b.range.start) - offsetOf(a.range.start));
  return ordered.reduce(
    (current, edit) =>
      current.slice(0, offsetOf(edit.range.start)) + edit.newText + current.slice(offsetOf(edit.range.end)),
    text
  );
}

/** Every symbol of the tree, each before its children, as the outline lists them. */
function flatten(symbols: readonly LspSymbol[]): LspSymbol[] {
  return symbols.flatMap((symbol) => [symbol, ...flatten(symbol.children ?? [])]);
}

/** An enum member's value by the name `answers.json` gives it. */
function kindNamed(kinds: Record<string, number>, name: string): number {
  const value = kinds[name];
  if (value === undefined) throw new Error(`expected a kind named ${name}, found none`);
  return value;
}

function outlineOf(symbols: readonly LspSymbol[], depth = 0): string[] {
  return symbols.flatMap((symbol) => [
    `${'  '.repeat(depth)}${symbol.name}: ${symbol.detail}`,
    ...outlineOf(symbol.children ?? [], depth + 1),
  ]);
}

describe('tscn-lsp gives the shared answers for the fixture project', () => {
  for (const answer of answers.hover) {
    it(
      `hover: ${answer.name}`,
      () =>
        inProject(async (client) => {
          const hover = await client.result<{ contents: { value: string }; range: LspRange } | null>(
            'textDocument/hover',
            openAt(client, answer.at)
          );
          if (answer.markdown === null) {
            expect(hover).toBeNull();
            return;
          }
          expect(hover?.contents.value).toBe(answer.markdown);
          expect(hover && rangeTuple(hover.range)).toEqual(answer.range);
        }),
      SERVER_TIMEOUT_MS
    );
  }

  for (const answer of answers.completion) {
    it(
      `completion: ${answer.name}`,
      () =>
        inProject(async (client) => {
          const items = await client.result<
            Array<{ label: string; kind?: number; textEdit?: { range: Range } }>
          >('textDocument/completion', openAt(client, answer.at));
          const labels = labelsOf(items);
          if (answer.kind) {
            const kind = kindNamed(CompletionItemKind as unknown as Record<string, number>, answer.kind);
            expect(items.filter((item) => item.kind !== kind).map((item) => item.label)).toEqual([]);
          }
          if (answer.exactly) expect([...labels].sort()).toEqual([...answer.exactly].sort());
          for (const label of answer.includes ?? []) expect(labels).toContain(label);
          for (const label of answer.excludes ?? []) expect(labels).not.toContain(label);
          if (answer.replaces) {
            expect(items.map((item) => item.textEdit && rangeTuple(item.textEdit.range))).toEqual(
              items.map(() => answer.replaces)
            );
          }
        }),
      SERVER_TIMEOUT_MS
    );
  }

  for (const answer of answers.definition) {
    it(
      `definition: ${answer.name}`,
      () =>
        inProject(async (client) => {
          const location = await client.result<{ uri: string; range: LspRange } | null>(
            'textDocument/definition',
            openAt(client, answer.at)
          );
          const targets =
            location === null
              ? []
              : [{ file: projectPath(PROJECT_DIR, location.uri), range: rangeTuple(location.range) }];
          expect(targets).toEqual(answer.targets);
        }),
      SERVER_TIMEOUT_MS
    );
  }

  for (const answer of answers.references) {
    it(
      `references: ${answer.name}`,
      () =>
        inProject(async (client) => {
          const locations = await client.result<Location[] | null>(
            'textDocument/references',
            referencesParams(openAt(client, answer.at))
          );
          expect(sortedFileRanges(fileRangesOf(PROJECT_DIR, locations))).toEqual(
            sortedFileRanges(answer.locations)
          );
        }),
      SERVER_TIMEOUT_MS
    );
  }

  for (const answer of answers.highlights) {
    it(
      `highlights: ${answer.name}`,
      () =>
        inProject(async (client) => {
          const highlights = await client.result<Array<{ range: LspRange }>>(
            'textDocument/documentHighlight',
            openAt(client, answer.at)
          );
          expect(sortedRanges(highlights.map((highlight) => rangeTuple(highlight.range)))).toEqual(
            sortedRanges(answer.ranges)
          );
        }),
      SERVER_TIMEOUT_MS
    );
  }

  it(
    'folding: one fold per node and resource body',
    () =>
      inProject(async (client) => {
        const uri = open(client, PROJECT_DIR, answers.folding.file);
        const ranges = await client.result<Array<{ startLine: number; endLine: number }>>(
          'textDocument/foldingRange',
          { textDocument: { uri } }
        );
        expect(ranges.map((range) => [range.startLine, range.endLine])).toEqual(answers.folding.ranges);
      }),
    SERVER_TIMEOUT_MS
  );

  for (const answer of answers.links) {
    it(
      `links: ${answer.name}`,
      () =>
        inProject(async (client) => {
          const uri = open(client, PROJECT_DIR, answer.file);
          const links = await client.result<Array<{ range: LspRange; target?: string }>>(
            'textDocument/documentLink',
            { textDocument: { uri } }
          );
          expect(
            links.map((link) => ({
              range: rangeTuple(link.range),
              target: link.target === undefined ? null : projectPath(PROJECT_DIR, link.target),
            }))
          ).toEqual(answer.links);
        }),
      SERVER_TIMEOUT_MS
    );
  }

  for (const answer of answers.symbols) {
    it(
      `symbols: ${answer.name}`,
      () =>
        inProject(async (client) => {
          const uri = open(client, PROJECT_DIR, answer.file);
          const symbols = await client.result<LspSymbol[]>('textDocument/documentSymbol', {
            textDocument: { uri },
          });
          expect(outlineOf(symbols)).toEqual(answer.outline);
          if (!answer.symbols) return;
          // Each node's range covers its subtree, and its selection is its heading.
          expect(
            flatten(symbols).map((symbol) => ({
              name: symbol.name,
              kind: symbol.kind,
              range: rangeTuple(symbol.range),
              selectionRange: rangeTuple(symbol.selectionRange),
            }))
          ).toEqual(
            answer.symbols.map((symbol) => ({
              ...symbol,
              kind: kindNamed(SymbolKind as unknown as Record<string, number>, symbol.kind),
            }))
          );
        }),
      SERVER_TIMEOUT_MS
    );
  }

  for (const answer of answers.quickFix) {
    it(
      `quick fix: ${answer.name}`,
      () =>
        inProject(async (client) => {
          const { textDocument, position } = openAt(client, answer.at);
          const actions = await client.result<
            Array<{ title: string; edit: { changes: Record<string, LspTextEdit[]> } }>
          >('textDocument/codeAction', {
            textDocument,
            range: { start: position, end: position },
            context: { diagnostics: [] },
          });
          expect(actions.map((action) => action.title)).toEqual(answer.titles);
          if (answer.fixedLine === undefined) return;

          const fixed = applyEdits(
            projectText(answer.at.file),
            actions[0]!.edit.changes[textDocument.uri] ?? []
          );
          expect(fixed.split('\n')[position.line]).toBe(answer.fixedLine);
        }),
      SERVER_TIMEOUT_MS
    );
  }

  for (const answer of answers.diagnostics) {
    it(
      `diagnostics: ${answer.file} reports ${answer.codes.length === 0 ? 'nothing' : answer.codes.join(', ')}`,
      () =>
        inProject(async (client) => {
          const uri = open(client, PROJECT_DIR, answer.file);
          const published = (await client.waitFor(
            'textDocument/publishDiagnostics',
            (params) => (params as { uri: string }).uri === uri
          )) as { diagnostics: Array<{ code: string }> };
          expect(published.diagnostics.map((diagnostic) => diagnostic.code).sort()).toEqual(
            [...answer.codes].sort()
          );
        }),
      SERVER_TIMEOUT_MS
    );
  }
});

describe('tscn-lsp finds references across the project', () => {
  const gridAnswer = answers.references[0]!;

  /** The cursor on the grid path in `main.tscn`, whose text starts with `extraLines` extra lines. */
  function gridCursor(extraLines: number) {
    const { line, character } = cursorIn(projectText(gridAnswer.at.file).split('\n'), gridAnswer.at);
    return { line: line + extraLines, character };
  }

  it(
    "reads an open document's unsaved text in place of its file, so a range lands where the editor shows it",
    () =>
      inProject(async (client) => {
        const uri = fileUri(PROJECT_DIR, gridAnswer.at.file);
        client.notify('textDocument/didOpen', {
          textDocument: {
            uri,
            languageId: 'tscn',
            version: 1,
            text: `; one unsaved line\n${projectText(gridAnswer.at.file)}`,
          },
        });

        const locations = await client.result<Location[]>(
          'textDocument/references',
          referencesParams({ textDocument: { uri }, position: gridCursor(1) })
        );

        const inMain = fileRangesOf(PROJECT_DIR, locations).filter(({ file }) => file === gridAnswer.at.file);
        expect(inMain.map(({ range }) => range[0])).toEqual([3, 16]);
      }),
    SERVER_TIMEOUT_MS
  );

  it(
    'lists a scene created after the first request, once the client reports it',
    async () => {
      const projectDir = join(mkdtempSync(join(tmpdir(), 'tscn-lsp-references-')), 'project');
      cpSync(PROJECT_DIR, projectDir, { recursive: true });
      try {
        await withInitializedServer(pathToFileURL(projectDir).toString(), async (client) => {
          const params = referencesParams(openAt(client, gridAnswer.at, projectDir));
          const before = await client.result<Location[]>('textDocument/references', params);
          writeFileSync(join(projectDir, 'created.tscn'), 'metadata/frame = "res://textures/grid.png"\n');
          client.notify('workspace/didChangeWatchedFiles', {
            changes: [{ uri: fileUri(projectDir, 'created.tscn'), type: 1 }],
          });

          const after = await client.result<Location[]>('textDocument/references', params);
          expect(after.length).toBe(before.length + 1);
          expect(fileRangesOf(projectDir, after)).toContainEqual({
            file: 'created.tscn',
            range: [0, 18, 0, 41],
          });
        });
      } finally {
        rmSync(join(projectDir, '..'), { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );

  it(
    'answers null for a document the client never opened',
    () =>
      inProject(async (client) => {
        const locations = await client.result(
          'textDocument/references',
          referencesParams({
            textDocument: { uri: fileUri(PROJECT_DIR, 'main.tscn') },
            position: gridCursor(0),
          })
        );

        expect(locations).toBeNull();
      }),
    SERVER_TIMEOUT_MS
  );
});

describe('tscn-lsp path completion through a symlinked directory', () => {
  /**
   * A copy of the project with `props/` linked to a directory outside it, and `props/back`
   * linked to the project root. A junction on Windows, which needs no administrator right.
   */
  function linkedProject(): { root: string; projectDir: string } {
    const root = mkdtempSync(join(tmpdir(), 'tscn-lsp-links-'));
    const projectDir = join(root, 'project');
    cpSync(PROJECT_DIR, projectDir, { recursive: true });
    const outside = join(root, 'outside', 'props');
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'crate.tres'), '[gd_resource type="BoxMesh" format=3]\n\n[resource]\n');
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    symlinkSync(outside, join(projectDir, 'props'), linkType);
    symlinkSync(projectDir, join(outside, 'back'), linkType);
    return { root, projectDir };
  }

  it(
    'offers a file behind the link, and a link back up the tree ends the walk',
    async () => {
      const { root, projectDir } = linkedProject();
      try {
        await withInitializedServer(pathToFileURL(projectDir).toString(), async (client) => {
          const at = answers.completion.find((answer) => answer.at.after === '"res://')!.at;
          const labels = labelsOf(
            await client.result<Array<{ label: string }>>(
              'textDocument/completion',
              openAt(client, at, projectDir)
            )
          );
          expect(labels).toContain('res://props/crate.tres');
          expect(labels.filter((label) => label.startsWith('res://props/back/'))).toEqual([]);
        });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );
});

describe('tscn-lsp reads the project again after a change on disk', () => {
  const pathsAnswer = answers.completion.find((answer) => answer.at.after === '"res://')!;
  const linkAt = answers.definition.find(
    (answer) => answer.at.file === 'main.tscn' && answer.at.inside?.startsWith('res://')
  );

  /** A copy of the fixture project in a temporary directory, which the test may change. */
  function projectCopy(): string {
    const projectDir = join(mkdtempSync(join(tmpdir(), 'tscn-lsp-refresh-')), 'project');
    cpSync(PROJECT_DIR, projectDir, { recursive: true });
    return projectDir;
  }

  async function pathLabels(client: LspClient, params: ReturnType<typeof openAt>): Promise<string[]> {
    return labelsOf(await client.result<Array<{ label: string }>>('textDocument/completion', params));
  }

  /** A watched-file change type of the protocol, which a client reports for each file it sees change. */
  const FILE_CREATED = 1;
  const FILE_DELETED = 3;

  function reportChange(client: LspClient, projectDir: string, file: string, type: number): void {
    client.notify('workspace/didChangeWatchedFiles', { changes: [{ uri: fileUri(projectDir, file), type }] });
  }

  function reportCreated(client: LspClient, projectDir: string, file: string): void {
    reportChange(client, projectDir, file, FILE_CREATED);
  }

  it(
    'offers a file created after the first completion, once the client reports it',
    async () => {
      const projectDir = projectCopy();
      try {
        await withInitializedServer(pathToFileURL(projectDir).toString(), async (client) => {
          // One open, so only the change report can refresh the listing.
          const params = openAt(client, pathsAnswer.at, projectDir);
          expect(await pathLabels(client, params)).not.toContain('res://textures/new.png');
          writeFileSync(join(projectDir, 'textures', 'new.png'), '');
          reportCreated(client, projectDir, 'textures/new.png');

          expect(await pathLabels(client, params)).toContain('res://textures/new.png');
        });
      } finally {
        rmSync(join(projectDir, '..'), { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );

  it(
    'finds a project.godot created after the scene opened, once the client reports it',
    async () => {
      const projectDir = projectCopy();
      const projectFile = join(projectDir, 'project.godot');
      const projectFileText = readFileSync(projectFile, 'utf8');
      rmSync(projectFile);
      try {
        await withInitializedServer(pathToFileURL(projectDir).toString(), async (client) => {
          // One open, so only the change report can refresh the project root. One level down, so the scene's
          // own directory does not hold the target, and only a project.godot links it.
          const params = openAt(client, linkAt!.at, projectDir, 'scenes');
          expect(await client.result('textDocument/definition', params)).toBeNull();
          writeFileSync(projectFile, projectFileText);
          reportCreated(client, projectDir, 'project.godot');

          const target = await client.result<{ uri: string } | null>('textDocument/definition', params);
          expect(target && projectPath(projectDir, target.uri)).toBe(linkAt!.targets[0]!.file);
        });
      } finally {
        rmSync(join(projectDir, '..'), { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );

  it(
    'moves a scene back to its own directory when its project.godot is deleted, once the client reports it',
    async () => {
      const projectDir = projectCopy();
      try {
        await withInitializedServer(pathToFileURL(projectDir).toString(), async (client) => {
          // One level down, so only the project.godot above the scene links the target.
          const params = openAt(client, linkAt!.at, projectDir, 'scenes');
          const target = await client.result<{ uri: string } | null>('textDocument/definition', params);
          expect(target && projectPath(projectDir, target.uri)).toBe(linkAt!.targets[0]!.file);
          rmSync(join(projectDir, 'project.godot'));
          reportChange(client, projectDir, 'project.godot', FILE_DELETED);

          expect(await client.result('textDocument/definition', params)).toBeNull();
        });
      } finally {
        rmSync(join(projectDir, '..'), { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );

  it(
    'asks a client that registers watchers to watch the project files',
    async () => {
      await withInitializedServer(
        pathToFileURL(PROJECT_DIR).toString(),
        async (client) => {
          const registration = (await client.waitForNotification('client/registerCapability')) as {
            registrations: Array<{ method: string }>;
          };
          expect(registration.registrations.map((entry) => entry.method)).toEqual([
            'workspace/didChangeWatchedFiles',
          ]);
        },
        { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } }
      );
    },
    SERVER_TIMEOUT_MS
  );

  it(
    'reads the project again when a document opens again, for a client that watches nothing',
    async () => {
      const projectDir = projectCopy();
      try {
        await withInitializedServer(pathToFileURL(projectDir).toString(), async (client) => {
          await pathLabels(client, openAt(client, pathsAnswer.at, projectDir));
          writeFileSync(join(projectDir, 'textures', 'new.png'), '');
          client.notify('textDocument/didClose', {
            textDocument: { uri: fileUri(projectDir, pathsAnswer.at.file) },
          });

          expect(await pathLabels(client, openAt(client, pathsAnswer.at, projectDir))).toContain(
            'res://textures/new.png'
          );
        });
      } finally {
        rmSync(join(projectDir, '..'), { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );

  it(
    'lints an open scene again once the client reports a change, here a new .gdextension file',
    async () => {
      const root = mkdtempSync(join(tmpdir(), 'tscn-lsp-relint-'));
      const projectDir = join(root, 'project');
      cpSync(join(repoRoot, 'scenes', 'fixtures', 'gltf-unsupported-required-extension'), projectDir, {
        recursive: true,
      });
      const scene = 'edge-gltf-unsupported-required-extension.tscn';
      const uri = fileUri(projectDir, scene);
      const codesOf = (params: unknown) =>
        (params as { uri: string; diagnostics: Array<{ code: string }> }).diagnostics.map((d) => d.code);
      const isFor = (params: unknown) => (params as { uri: string }).uri === uri;
      try {
        await withInitializedServer(pathToFileURL(projectDir).toString(), async (client) => {
          client.notify('textDocument/didOpen', {
            textDocument: {
              uri,
              languageId: 'tscn',
              version: 1,
              text: readFileSync(join(projectDir, scene), 'utf8'),
            },
          });
          await client.waitFor(
            'textDocument/publishDiagnostics',
            (params) => isFor(params) && codesOf(params).includes('gltf-required-extension-unsupported')
          );
          writeFileSync(join(projectDir, 'support.gdextension'), '');
          reportCreated(client, projectDir, 'support.gdextension');

          const relinted = await client.waitFor(
            'textDocument/publishDiagnostics',
            (params) => isFor(params) && codesOf(params).includes('gltf-required-extension-maybe-unsupported')
          );
          expect(codesOf(relinted)).not.toContain('gltf-required-extension-unsupported');
        });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );
});

describe("tscn-lsp lists what Godot's scan sees", () => {
  it(
    "offers a file under node_modules, since Godot's scan enters it, as the VS Code extension does",
    async () => {
      const root = mkdtempSync(join(tmpdir(), 'tscn-lsp-scan-'));
      const projectDir = join(root, 'project');
      cpSync(PROJECT_DIR, projectDir, { recursive: true });
      mkdirSync(join(projectDir, 'node_modules', 'pkg'), { recursive: true });
      writeFileSync(join(projectDir, 'node_modules', 'pkg', 'icon.png'), '');
      try {
        await withInitializedServer(pathToFileURL(projectDir).toString(), async (client) => {
          const at = answers.completion.find((answer) => answer.at.after === '"res://')!.at;
          const labels = labelsOf(
            await client.result<Array<{ label: string }>>(
              'textDocument/completion',
              openAt(client, at, projectDir)
            )
          );

          expect(labels).toContain('res://node_modules/pkg/icon.png');
        });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );
});

describe("tscn-lsp roots res:// at a loose scene's own directory", () => {
  const linkAt = answers.definition.find(
    (answer) => answer.at.file === 'main.tscn' && answer.at.inside?.startsWith('res://')
  )!;
  const pathsAt = answers.completion.find((answer) => answer.at.after === '"res://')!.at;

  /** Runs `use` against a copy of the fixture project with no `project.godot`, then removes the copy. */
  async function withLooseCopy(use: (client: LspClient, sceneDir: string) => Promise<void>): Promise<void> {
    const root = mkdtempSync(join(tmpdir(), 'tscn-lsp-loose-'));
    const sceneDir = join(root, 'dungeon');
    cpSync(PROJECT_DIR, sceneDir, { recursive: true });
    rmSync(join(sceneDir, 'project.godot'));
    try {
      await withInitializedServer(pathToFileURL(root).toString(), (client) => use(client, sceneDir));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it(
    "opens the definition of a res:// path under the scene's own directory",
    () =>
      withLooseCopy(async (client, sceneDir) => {
        const target = await client.result<{ uri: string } | null>(
          'textDocument/definition',
          openAt(client, linkAt.at, sceneDir)
        );

        expect(target && projectPath(sceneDir, target.uri)).toBe(linkAt.targets[0]!.file);
      }),
    SERVER_TIMEOUT_MS
  );

  it(
    "links each res:// path to its file under the scene's own directory",
    () =>
      withLooseCopy(async (client, sceneDir) => {
        const uri = open(client, sceneDir, linkAt.at.file);
        const links = await client.result<Array<{ target?: string }>>('textDocument/documentLink', {
          textDocument: { uri },
        });

        expect(links.length).toBeGreaterThan(0);
        expect(links.map((link) => link.target && projectPath(sceneDir, link.target))).toContain(
          linkAt.targets[0]!.file
        );
      }),
    SERVER_TIMEOUT_MS
  );

  it(
    "offers the files under the scene's own directory as res:// paths",
    () =>
      withLooseCopy(async (client, sceneDir) => {
        const labels = labelsOf(
          await client.result<Array<{ label: string }>>(
            'textDocument/completion',
            openAt(client, pathsAt, sceneDir)
          )
        );

        expect(labels).toContain('res://textures/grid.png');
      }),
    SERVER_TIMEOUT_MS
  );

  it(
    'offers no res:// paths for a loose scene outside the workspace, so no listing reads its whole directory',
    async () => {
      const root = mkdtempSync(join(tmpdir(), 'tscn-lsp-loose-outside-'));
      const sceneDir = join(root, 'dungeon');
      const workspace = join(root, 'workspace');
      cpSync(PROJECT_DIR, sceneDir, { recursive: true });
      rmSync(join(sceneDir, 'project.godot'));
      mkdirSync(workspace);
      try {
        await withInitializedServer(pathToFileURL(workspace).toString(), async (client) => {
          const labels = labelsOf(
            await client.result<Array<{ label: string }>>(
              'textDocument/completion',
              openAt(client, pathsAt, sceneDir)
            )
          );

          expect(labels).not.toContain('res://textures/grid.png');
        });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );

  it(
    "gives no definition for a path the scene's own directory does not hold",
    () =>
      withLooseCopy(async (client, sceneDir) => {
        const params = openAt(client, linkAt.at, sceneDir, 'scenes');

        expect(await client.result('textDocument/definition', params)).toBeNull();
      }),
    SERVER_TIMEOUT_MS
  );

  it(
    'lints a loose scene against the glTF file in its own directory',
    async () => {
      const root = mkdtempSync(join(tmpdir(), 'tscn-lsp-loose-lint-'));
      const sceneDir = join(root, 'demo');
      cpSync(join(repoRoot, 'scenes', 'fixtures', 'gltf-unsupported-required-extension'), sceneDir, {
        recursive: true,
      });
      rmSync(join(sceneDir, 'project.godot'));
      const scene = 'edge-gltf-unsupported-required-extension.tscn';
      const uri = fileUri(sceneDir, scene);
      try {
        await withInitializedServer(pathToFileURL(root).toString(), async (client) => {
          client.notify('textDocument/didOpen', {
            textDocument: {
              uri,
              languageId: 'tscn',
              version: 1,
              text: readFileSync(join(sceneDir, scene), 'utf8'),
            },
          });

          // No project.godot to read, so a plugin may add the extension, and the refusal is only likely.
          await client.waitFor(
            'textDocument/publishDiagnostics',
            (params) =>
              (params as { uri: string }).uri === uri &&
              (params as { diagnostics: Array<{ code: string }> }).diagnostics.some(
                (diagnostic) => diagnostic.code === 'gltf-required-extension-maybe-unsupported'
              )
          );
        });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );
});

describe('tscn-lsp lints each open scene as its files change', () => {
  const SCENE = 'edge-gltf-unsupported-required-extension.tscn';
  const REFUSED = 'gltf-required-extension-unsupported';
  const PLAIN_SCENE = '[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n';

  interface Published {
    uri: string;
    diagnostics: Array<{ code: string }>;
  }

  /** A copy of the fixture project whose scene the importer refuses, in a temporary directory. */
  function refusedProject(): string {
    const projectDir = join(mkdtempSync(join(tmpdir(), 'tscn-lsp-loop-')), 'project');
    cpSync(join(repoRoot, 'scenes', 'fixtures', 'gltf-unsupported-required-extension'), projectDir, {
      recursive: true,
    });
    return projectDir;
  }

  function open(client: LspClient, uri: string, text: string): void {
    client.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'tscn', version: 1, text } });
  }

  function publishedFor(client: LspClient, uri: string): Published[] {
    return (client.received('textDocument/publishDiagnostics') as Published[]).filter((p) => p.uri === uri);
  }

  const isRefused = (published: Published) => published.diagnostics.some((d) => d.code === REFUSED);

  it(
    "publishes the scene's own diagnostics before the glTF file it uses is read",
    async () => {
      const projectDir = refusedProject();
      const uri = fileUri(projectDir, SCENE);
      try {
        await withInitializedServer(pathToFileURL(projectDir).toString(), async (client) => {
          open(client, uri, readFileSync(join(projectDir, SCENE), 'utf8'));
          await client.waitFor('textDocument/publishDiagnostics', (p) => isRefused(p as Published));

          const lists = publishedFor(client, uri);
          expect(lists.length).toBeGreaterThan(1);
          expect(isRefused(lists[0]!)).toBe(false);
        });
      } finally {
        rmSync(join(projectDir, '..'), { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );

  it(
    'lints again only the open scene that uses a changed glTF file',
    async () => {
      const projectDir = refusedProject();
      const uri = fileUri(projectDir, SCENE);
      const plainUri = fileUri(projectDir, 'plain.tscn');
      try {
        await withInitializedServer(pathToFileURL(projectDir).toString(), async (client) => {
          open(client, uri, readFileSync(join(projectDir, SCENE), 'utf8'));
          open(client, plainUri, PLAIN_SCENE);
          await client.waitFor('textDocument/publishDiagnostics', (p) => isRefused(p as Published));
          await client.waitFor('textDocument/publishDiagnostics', (p) => (p as Published).uri === plainUri);
          const plainLists = publishedFor(client, plainUri).length;
          const sceneLists = publishedFor(client, uri).length;
          cpSync(
            join(repoRoot, 'scenes', 'fixtures', 'meshes', 'unit-cube.glb'),
            join(projectDir, 'instanced-tree.glb')
          );
          client.notify('workspace/didChangeWatchedFiles', {
            changes: [{ uri: fileUri(projectDir, 'instanced-tree.glb'), type: FileChangeType.Changed }],
          });

          // `client.waitFor` would match the scene's first, file-local list, which also lacks the refusal.
          await vi.waitFor(
            () =>
              expect(
                publishedFor(client, uri)
                  .slice(sceneLists)
                  .some((p) => !isRefused(p))
              ).toBe(true),
            { timeout: 5000 }
          );
          expect(publishedFor(client, plainUri)).toHaveLength(plainLists);
        });
      } finally {
        rmSync(join(projectDir, '..'), { recursive: true, force: true });
      }
    },
    SERVER_TIMEOUT_MS
  );
});
