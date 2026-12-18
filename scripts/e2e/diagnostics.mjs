/**
 * Load health for the web-app E2E gate: the console errors and warnings, uncaught page errors and
 * failed requests that `attachDiagnostics` collects per page, checked per scenario.
 */

import { describeFailedRequests } from '../visual/preview/pageDiagnostics.mjs';

/**
 * Patterns for the warnings a healthy load logs. Every other warning fails the scenario, so a
 * library that warns about a removed feature or a lost WebGL context stops the gate. A pattern,
 * not a prefix, since the GL driver message carries a per-context id before its text.
 */
const EXPECTED_WARNINGS = [
  // A dependency still constructs a THREE.Clock; the app cannot retire the class.
  /^THREE\.Clock: This module has been deprecated\./,
  // Headless Chrome's SwiftShader stalls on the read-back of a 3D scenario. The driver says
  // this, not the app, and the function name after the severity varies with the driver.
  /\]GL Driver Message \(OpenGL, Performance[^)]*\): GPU stall due to ReadPixels/,
  // SwiftShader lacks the extension, so three polls a GPU particle program's `compileAsync` on a timer.
  /^THREE\.WebGLRenderer: KHR_parallel_shader_compile extension not supported\./,
];

/**
 * The console warnings that neither `EXPECTED_WARNINGS` nor `scenarioWarnings` accepts. A
 * scenario passes the patterns for the warnings its own behaviour under test logs.
 */
function unexpectedWarnings(warnings, scenarioWarnings = []) {
  const accepted = [...EXPECTED_WARNINGS, ...scenarioWarnings];
  return warnings.filter((text) => !accepted.some((pattern) => pattern.test(text)));
}

export function checkDiagnostics(gate, label, diagnostics, { expectedWarnings = [] } = {}) {
  gate.check(
    diagnostics.consoleErrors.length === 0,
    `${label} ${diagnostics.consoleErrors.length} console error(s): ${diagnostics.consoleErrors.slice(0, 3).join(' | ')}`
  );
  const warnings = unexpectedWarnings(diagnostics.consoleWarnings, expectedWarnings);
  gate.check(
    warnings.length === 0,
    `${label} ${warnings.length} unexpected console warning(s): ${warnings.slice(0, 3).join(' | ')}`
  );
  gate.check(
    diagnostics.pageErrors.length === 0,
    `${label} ${diagnostics.pageErrors.length} uncaught page error(s): ${diagnostics.pageErrors.slice(0, 3).join(' | ')}`
  );
  gate.check(
    diagnostics.failedRequests.length === 0,
    `${label} failed request(s): ${describeFailedRequests(diagnostics.failedRequests)}`
  );
}
