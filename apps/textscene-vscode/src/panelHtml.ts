/**
 * The preview panel's HTML document: where the bundle lives, and the settings
 * baked into the page at mount.
 */

import * as vscode from 'vscode';
import { generateWebviewHtml, generateNonce, type WebviewInitialConfig } from './webview/webviewHtml';

/**
 * Reads the settings the webview needs at mount, once per panel, into the HTML.
 * Like `nonce`, they are fixed for the panel's lifetime, so a change takes effect
 * on the next preview opened.
 */
function initialConfig(): WebviewInitialConfig {
  const viewportMode = vscode.workspace
    .getConfiguration('textscene')
    .get<'auto' | '2D' | '3D' | 'in-game'>('defaultViewportMode', 'auto');
  return { viewportMode };
}

/** The webview's script, which the page loads and each render worker runs. */
export function webviewScriptUri(extensionUri: vscode.Uri): vscode.Uri {
  return vscode.Uri.joinPath(extensionUri, 'dist', 'webview', 'webview.js');
}

export function buildPanelHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const scriptUri = webview.asWebviewUri(webviewScriptUri(extensionUri)).toString();
  const cssUri = webview
    .asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'webview', 'webview.css'))
    .toString();

  const nonce = generateNonce();
  return generateWebviewHtml({
    scriptUri,
    cssUri,
    nonce,
    cspSource: webview.cspSource,
    initialConfig: initialConfig(),
  });
}
