import { describe, expect, it, type Mock } from 'vitest';
import * as vscode from 'vscode';
import { openPreviewPanel, settle } from './previewPanel.testkit';
import type { MockWebview } from './test-setup';

const MINIMAL_TSCN = '[gd_scene format=3]\n[node name="Root" type="Node3D"]';

function postedScripts(webview: MockWebview): (Uint8Array | null)[] {
  return webview.postMessage.mock.calls
    .map((call) => call[0] as { type: string; script?: Uint8Array | null })
    .filter((message) => message.type === 'renderWorkerScript')
    .map((message) => message.script!);
}

function readPaths(): string[] {
  return (vscode.workspace.fs.readFile as Mock).mock.calls.map((call) => (call[0] as vscode.Uri).path);
}

describe('TscnPreviewPanel render worker script', () => {
  it('posts the webview script’s bytes when the page asks', async () => {
    const { webview, triggerMessage } = await openPreviewPanel(MINIMAL_TSCN);
    const bytes = new TextEncoder().encode('serveRenderWorker();');
    (vscode.workspace.fs.readFile as Mock).mockResolvedValueOnce(bytes);

    triggerMessage({ type: 'renderWorkerScriptRequest' });
    await settle();

    expect(postedScripts(webview)).toEqual([bytes]);
    expect(readPaths().at(-1)).toMatch(/\/dist\/webview\/webview\.js$/);
  });

  it('posts a Node buffer as bytes, which VS Code would otherwise serialise through its toJSON', async () => {
    const { webview, triggerMessage } = await openPreviewPanel(MINIMAL_TSCN);
    (vscode.workspace.fs.readFile as Mock).mockResolvedValueOnce(Buffer.from('serveRenderWorker();'));

    triggerMessage({ type: 'renderWorkerScriptRequest' });
    await settle();

    // As VS Code's serialiser reads a message: a view of bytes crosses as bytes.
    const [script] = postedScripts(webview);
    const crossed = JSON.parse(
      JSON.stringify({ script }, (_key, value: unknown) =>
        ArrayBuffer.isView(value) ? new TextDecoder().decode(value) : value
      )
    ) as { script: unknown };
    expect(crossed.script).toBe('serveRenderWorker();');
  });

  it('posts it to each page that asks: a reloaded document holds no copy', async () => {
    const { webview, triggerMessage } = await openPreviewPanel(MINIMAL_TSCN);

    triggerMessage({ type: 'renderWorkerScriptRequest' });
    triggerMessage({ type: 'renderWorkerScriptRequest' });
    await settle();

    expect(postedScripts(webview)).toHaveLength(2);
  });

  it('posts no script on a ready: a remounted tree keeps the page’s copy', async () => {
    const { webview, triggerMessage } = await openPreviewPanel(MINIMAL_TSCN);

    triggerMessage({ type: 'webviewReady' });
    await settle();

    expect(postedScripts(webview)).toEqual([]);
  });

  it('posts no bytes when the host cannot read the script, so the page draws the view itself', async () => {
    const { webview, triggerMessage } = await openPreviewPanel(MINIMAL_TSCN);
    (vscode.workspace.fs.readFile as Mock).mockRejectedValueOnce(new Error('ENOENT'));

    triggerMessage({ type: 'renderWorkerScriptRequest' });
    await settle();

    expect(postedScripts(webview)).toEqual([null]);
  });
});
