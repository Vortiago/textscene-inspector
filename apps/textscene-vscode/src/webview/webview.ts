/**
 * The webview entry point: it mounts the R3F tree. `r3f-webview-main.tsx` holds
 * the mount and the extension-message wiring.
 */

import { installGlDiagnostics } from './glDiagnostics';
import { mountR3FWebview } from './r3f-webview-main';

installGlDiagnostics();
mountR3FWebview();
