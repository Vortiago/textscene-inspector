/**
 * Unit tests for dependency hot-reload. A changed dependency (texture, `.tres`,
 * instanced sub-scene, sidecar, font, `project.godot`) leaves the main `.tscn` unchanged, so the panel posts
 * `resourceChanged` and the webview re-fetches only that resource.
 */
import { describe, expect, it, type Mock, vi } from 'vitest';
import * as vscode from 'vscode';
import { openPreviewPanel, openReadyPreviewPanel, settle } from './previewPanel.testkit';
import { createMockUri, createMockFileData, type MockWebview } from './test-setup';

const MINIMAL_TSCN = '[gd_scene format=3]\n[node name="Root" type="Node3D"]';

async function watchedTextures() {
  const opened = await openReadyPreviewPanel(MINIMAL_TSCN);
  (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({ uri: createMockUri('/workspace') });
  for (const name of ['wood', 'glass']) {
    opened.triggerMessage({
      type: 'loadResource',
      path: `res://textures/${name}.png`,
      resourceType: 'Texture2D',
      requestId: name,
    });
  }
  await settle();
  return {
    ...opened,
    wood: createMockUri('/workspace/textures/wood.png'),
    glass: createMockUri('/workspace/textures/glass.png'),
    paths: () => resourceChangedCalls(opened.webview).map((message) => (message as { path: string }).path),
  };
}

describe('watcher notifications before a refresh', () => {
  it('groups a repeated path once while keeping the other paths and the next change', async () => {
    const { panel, paths, wood, glass } = await watchedTextures();
    const first = panel.handleDependencyChange(wood);
    const second = panel.handleDependencyChange(glass);
    const duplicate = panel.handleDependencyChange(wood);
    expect(paths()).toEqual([]);
    await Promise.all([first, second, duplicate]);
    expect(paths()).toEqual(['res://textures/wood.png', 'res://textures/glass.png']);
    await panel.handleDependencyChange(wood);
    expect(paths()).toEqual([
      'res://textures/wood.png',
      'res://textures/glass.png',
      'res://textures/wood.png',
    ]);
  });

  it('delivers a second edit even when a read started by the first is still in progress', async () => {
    const { panel, triggerMessage, paths, wood } = await watchedTextures();
    await panel.handleDependencyChange(wood);
    let release!: (data: Uint8Array) => void;
    const pending = new Promise<Uint8Array>((resolve) => (release = resolve));
    (vscode.workspace.fs.readFile as Mock).mockReturnValueOnce(pending);
    triggerMessage({
      type: 'loadResource',
      path: 'res://textures/wood.png',
      resourceType: 'Texture2D',
      requestId: 'old',
    });
    await settle();
    try {
      expect(vscode.workspace.fs.readFile).toHaveLastReturnedWith(pending);
      await panel.handleDependencyChange(wood);
      expect(paths()).toEqual(['res://textures/wood.png', 'res://textures/wood.png']);
    } finally {
      release(new Uint8Array(1));
      await settle();
    }
  });

  it.each(['created', 'deleted'] as const)(
    'sends %s at once, superseding only the same path',
    async (change) => {
      const { panel, paths, wood, glass } = await watchedTextures();
      const first = panel.handleDependencyChange(glass);
      const second = panel.handleDependencyChange(wood);
      await panel.handleDependencyChange(wood, change);
      expect(paths()).toEqual(['res://textures/wood.png']);
      await Promise.all([first, second]);
      expect(paths()).toEqual(['res://textures/wood.png', 'res://textures/glass.png']);
    }
  );

  it('keeps the first dispatch deadline even if more events arrive', async () => {
    const { panel, wood, paths } = await watchedTextures();
    vi.useFakeTimers();
    try {
      const first = panel.handleDependencyChange(wood);
      await vi.advanceTimersByTimeAsync(5);
      const second = panel.handleDependencyChange(wood);
      await vi.advanceTimersByTimeAsync(3);
      expect(paths()).toEqual(['res://textures/wood.png']);
      await Promise.all([first, second]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['dispose', 'move', 'reload'])('drops queued notices for the old view on %s', async (action) => {
    const { panel, triggerMessage, paths, wood } = await watchedTextures();
    const pending = panel.handleDependencyChange(wood);
    if (action === 'dispose') panel.dispose();
    if (action === 'move') panel.update(createMockUri('/workspace/other.tscn'));
    if (action === 'reload') triggerMessage({ type: 'webviewReady' });
    await pending;
    expect(paths()).toEqual([]);
  });
});

function resourceChangedCalls(webview: MockWebview): unknown[] {
  return webview.postMessage.mock.calls
    .map((c) => c[0])
    .filter((m) => (m as { type: string }).type === 'resourceChanged');
}

describe('TscnPreviewPanel dependency hot-reload', () => {
  it('posts resourceChanged for a dependency even though the main scene is unchanged', async () => {
    const { webview, panel } = await openReadyPreviewPanel(MINIMAL_TSCN);

    // The main .tscn content is unchanged, so the loadTscn path no-ops here.
    panel.invalidateResource('res://textures/wood.png');

    const calls = resourceChangedCalls(webview);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ type: 'resourceChanged', path: 'res://textures/wood.png' });
  });

  it('does not post before the webview handshake (it will load fresh anyway)', async () => {
    const { webview, panel } = await openPreviewPanel(MINIMAL_TSCN);
    // No webviewReady triggered.

    panel.invalidateResource('res://textures/wood.png');

    expect(resourceChangedCalls(webview)).toHaveLength(0);
  });

  it('resolves a changed dependency file to its res:// path and posts resourceChanged', async () => {
    const { webview, triggerMessage, panel } = await openReadyPreviewPanel(MINIMAL_TSCN); // main scene: /workspace/scene.tscn
    (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({
      uri: createMockUri('/workspace'),
    });
    // fs.stat resolves by default, so the project lookup treats /workspace as the root.

    // Establish relevance: the webview must have requested this resource at
    // least once before a disk change to it is considered worth invalidating.
    triggerMessage({
      type: 'loadResource',
      path: 'res://textures/wood.png',
      resourceType: 'Texture2D',
      requestId: 'r1',
    });
    await new Promise<void>((r) => setTimeout(r, 10));

    await panel.handleDependencyChange(createMockUri('/workspace/textures/wood.png'));

    expect(resourceChangedCalls(webview)).toEqual([
      { type: 'resourceChanged', path: 'res://textures/wood.png' },
    ]);
  });

  it('posts resourceChanged for a file created in the workspace though the webview never read it', async () => {
    const { webview, panel } = await openReadyPreviewPanel(MINIMAL_TSCN);
    (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({ uri: createMockUri('/workspace') });

    await panel.handleDependencyChange(createMockUri('/workspace/textures/new.png'), 'created');

    expect(resourceChangedCalls(webview)).toEqual([
      { type: 'resourceChanged', path: 'res://textures/new.png' },
    ]);
  });

  it('posts resourceChanged for a file deleted from the workspace though the webview never read it', async () => {
    const { webview, panel } = await openReadyPreviewPanel(MINIMAL_TSCN);
    (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({ uri: createMockUri('/workspace') });

    await panel.handleDependencyChange(createMockUri('/workspace/textures/old.png'), 'deleted');

    expect(resourceChangedCalls(webview)).toEqual([
      { type: 'resourceChanged', path: 'res://textures/old.png' },
    ]);
  });

  it('posts nothing for an edit to a file the webview never read', async () => {
    const { webview, panel } = await openReadyPreviewPanel(MINIMAL_TSCN);
    (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({ uri: createMockUri('/workspace') });

    await panel.handleDependencyChange(createMockUri('/workspace/textures/unread.png'), 'changed');

    expect(resourceChangedCalls(webview)).toEqual([]);
  });

  it.each([
    [
      'an import sidecar',
      'res://models/ship.glb.import',
      '/workspace/models/ship.glb.import',
      'ImportSidecar',
    ],
    ['project.godot', 'res://project.godot', '/workspace/project.godot', 'ProjectSettings'],
    ['a font file', 'res://fonts/body.ttf', '/workspace/fonts/body.ttf', 'FontFile'],
  ])('posts resourceChanged for %s the webview read', async (_kind, resPath, fsPath, resourceType) => {
    const { webview, triggerMessage, panel } = await openReadyPreviewPanel(MINIMAL_TSCN);
    (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({
      uri: createMockUri('/workspace'),
    });
    triggerMessage({ type: 'loadResource', path: resPath, resourceType, requestId: 'r1' });
    await new Promise<void>((r) => setTimeout(r, 10));

    await panel.handleDependencyChange(createMockUri(fsPath));

    expect(resourceChangedCalls(webview)).toEqual([{ type: 'resourceChanged', path: resPath }]);
  });

  it('does not post resourceChanged for a file the scene never requested (relevance gate)', async () => {
    const { webview, panel } = await openReadyPreviewPanel(MINIMAL_TSCN);
    (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({
      uri: createMockUri('/workspace'),
    });

    // No loadResource message was ever sent for this path.
    await panel.handleDependencyChange(createMockUri('/workspace/unrelated.png'));

    expect(resourceChangedCalls(webview)).toHaveLength(0);
  });

  it("caches project-root resolution across the document's load and repeated loadResource calls", async () => {
    (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({
      uri: createMockUri('/workspace'),
    });
    const stat = vscode.workspace.fs.stat as Mock;
    stat.mockClear();
    // Each read also stats the file it reads, so only the walk's stats of project.godot count.
    const projectFileStats = () =>
      stat.mock.calls.filter(([uri]) => (uri as vscode.Uri).fsPath.endsWith('project.godot')).length;
    const { triggerMessage } = await openReadyPreviewPanel(MINIMAL_TSCN);
    const callsAfterLoad = projectFileStats();
    expect(callsAfterLoad).toBeGreaterThan(0);

    for (const path of ['res://a.png', 'res://b.png']) {
      triggerMessage({ type: 'loadResource', path, resourceType: 'Texture2D', requestId: path });
      await new Promise<void>((r) => setTimeout(r, 10));
    }

    // Each resource request reuses the panel's cached provider and project root.
    expect(projectFileStats()).toBe(callsAfterLoad);
  });

  it('clears the cached resource provider when update() receives a different document', async () => {
    const { triggerMessage, panel } = await openReadyPreviewPanel(MINIMAL_TSCN); // main scene: /workspace/scene.tscn
    (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({
      uri: createMockUri('/workspace'),
    });
    const stat = vscode.workspace.fs.stat as Mock;
    stat.mockClear();

    triggerMessage({
      type: 'loadResource',
      path: 'res://a.png',
      resourceType: 'Texture2D',
      requestId: 'r1',
    });
    await new Promise<void>((r) => setTimeout(r, 10));
    const callsAfterFirst = stat.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);

    // A genuine document-identity change must drop the cached provider.
    panel.update(createMockUri('/workspace/other.tscn'));
    await new Promise<void>((r) => setTimeout(r, 10));

    triggerMessage({
      type: 'loadResource',
      path: 'res://b.png',
      resourceType: 'Texture2D',
      requestId: 'r2',
    });
    await new Promise<void>((r) => setTimeout(r, 10));

    // A fresh provider re-walks the filesystem for project-root discovery.
    expect(stat.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it('recovers a resource whose initial load failed once it is created on disk (missing -> loaded)', async () => {
    const { webview, triggerMessage, panel } = await openReadyPreviewPanel(MINIMAL_TSCN);
    (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({
      uri: createMockUri('/workspace'),
    });

    // The initial load fails: the texture is referenced but not on disk yet.
    (vscode.workspace.fs.readFile as Mock).mockRejectedValue(new Error('ENOENT'));
    triggerMessage({
      type: 'loadResource',
      path: 'res://textures/wood.png',
      resourceType: 'Texture2D',
      requestId: 'r1',
    });
    await new Promise<void>((r) => setTimeout(r, 10));

    // The file is created; the watcher fires onDidCreate -> handleDependencyChange.
    (vscode.workspace.fs.readFile as Mock).mockResolvedValue(createMockFileData('now exists'));
    await panel.handleDependencyChange(createMockUri('/workspace/textures/wood.png'));

    expect(resourceChangedCalls(webview)).toEqual([
      { type: 'resourceChanged', path: 'res://textures/wood.png' },
    ]);
  });

  it('posts resourceChanged for a deleted dependency (re-fetch fails -> missing placeholder)', async () => {
    const { webview, triggerMessage, panel } = await openReadyPreviewPanel(MINIMAL_TSCN);
    (vscode.workspace.getWorkspaceFolder as Mock).mockReturnValue({
      uri: createMockUri('/workspace'),
    });

    // Establish relevance: the panel has served the resource.
    triggerMessage({
      type: 'loadResource',
      path: 'res://textures/wood.png',
      resourceType: 'Texture2D',
      requestId: 'r1',
    });
    await new Promise<void>((r) => setTimeout(r, 10));

    // The file is deleted on disk, so any further read of it fails. The watcher
    // fires onDidDelete -> handleDependencyChange, whose invalidation must not
    // depend on the file still being readable.
    (vscode.workspace.fs.readFile as Mock).mockRejectedValue(new Error('ENOENT'));
    await panel.handleDependencyChange(createMockUri('/workspace/textures/wood.png'));

    // resourceChanged makes the webview re-fetch. That fetch fails and flips to
    // the magenta missing placeholder, as a failed load does.
    expect(resourceChangedCalls(webview)).toEqual([
      { type: 'resourceChanged', path: 'res://textures/wood.png' },
    ]);
  });

  it("surfaces an error and holds the last render when the panel's own main scene is deleted", async () => {
    const { webview, panel } = await openReadyPreviewPanel(MINIMAL_TSCN);
    const loadTscnCalls = (): number =>
      webview.postMessage.mock.calls.filter((c) => (c[0] as { type: string }).type === 'loadTscn').length;
    const loadsBefore = loadTscnCalls();

    // Main-scene file is gone; update() -> _loadTscnContent -> readFile throws.
    (vscode.workspace.fs.readFile as Mock).mockRejectedValue(new Error('ENOENT: file deleted'));
    const showError = vscode.window.showErrorMessage as Mock;
    showError.mockClear();

    panel.update(createMockUri('/workspace/scene.tscn'));
    await new Promise<void>((r) => setTimeout(r, 10));

    // The panel shows an error but sends no new loadTscn, so the previous render
    // stays.
    expect(showError).toHaveBeenCalledWith(expect.stringContaining('Failed to load TSCN file'));
    expect(loadTscnCalls()).toBe(loadsBefore);
  });

  it('skips resolution IO entirely when the webview is not ready', async () => {
    const { webview, panel } = await openPreviewPanel(MINIMAL_TSCN);
    // No webviewReady triggered.
    const getWorkspaceFolder = vscode.workspace.getWorkspaceFolder as Mock;
    // The document's own load resolves its `res://` path, so only the change's lookups count.
    getWorkspaceFolder.mockClear();

    await panel.handleDependencyChange(createMockUri('/workspace/textures/wood.png'));

    expect(getWorkspaceFolder).not.toHaveBeenCalled();
    expect(resourceChangedCalls(webview)).toHaveLength(0);
  });
});
