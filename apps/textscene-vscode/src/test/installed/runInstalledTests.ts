/**
 * Entry point for the installed-package suite: it installs the packaged .vsix into a
 * clean VS Code and runs the suite against that copy. A second launch runs the `toolsOff`
 * suite on the same copy, with the agent tools turned off in the user settings.
 * `pnpm vsc:package` writes the .vsix, and CI downloads the one its build job packaged.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  downloadAndUnzipVSCode,
  runTests,
  runVSCodeCommand,
  VSCodeCommandError,
} from '@vscode/test-electron';
import {
  relaunchIfHostExitsEarly,
  VSCODE_VERSION_ENV,
  vscodeTestVersion,
} from '../integration/integrationLaunch';
import {
  installArgs,
  installedDespiteExitCrash,
  installedLaunchOptions,
  installedManifestPath,
  installedLaunchPaths,
  SUITE_HOST_MANIFEST,
  toolsOffLaunchPaths,
  TOOLS_OFF_SETTINGS,
  userSettingsFile,
  vsixFileName,
  type InstalledLaunchPaths,
  type PackageIdentity,
} from './installedLaunch';
import { writeSmokeProject } from '../smokeProject/writeSmokeProject';

async function main() {
  const appRoot = path.resolve(__dirname, '../../../');
  const manifest = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
  const vsixPath = path.join(appRoot, vsixFileName(manifest));
  if (!fs.existsSync(vsixPath)) {
    throw new Error(`expected the package at ${vsixPath}, found none. Run pnpm vsc:package first.`);
  }
  const version = vscodeTestVersion(process.env[VSCODE_VERSION_ENV], manifest.engines.vscode);
  const paths = installedLaunchPaths(__dirname, path.join(os.tmpdir(), 'tsi-installed'));

  console.log('Package:', vsixPath);
  console.log('VS Code Version:', version);
  console.log('Extensions Dir:', paths.extensionsDir);

  prepareCleanProfile(paths);
  const vscodeExecutablePath = await downloadAndUnzipVSCode(version);
  console.log(await install(paths, vsixPath, version, manifest));

  // The second launch runs after a failed first one too, so one CI run reports both.
  const firstLaunch = await rejectionOf(
    relaunchIfHostExitsEarly(paths.suiteStartedMarker, () =>
      runTests({ ...installedLaunchOptions(paths), vscodeExecutablePath })
    )
  );

  const toolsOff = toolsOffLaunchPaths(paths, __dirname);
  writeUserSettings(toolsOff.userDataDir, TOOLS_OFF_SETTINGS);
  console.log('Second launch: the agent tools turned off in the user settings');
  await relaunchIfHostExitsEarly(toolsOff.suiteStartedMarker, () =>
    runTests({ ...installedLaunchOptions(toolsOff), vscodeExecutablePath })
  );

  if (firstLaunch !== undefined) throw firstLaunch;
}

/** Installs the package and returns the CLI's output, accepting an abort after a finished install. */
async function install(
  paths: InstalledLaunchPaths,
  vsixPath: string,
  version: string,
  manifest: PackageIdentity
): Promise<string> {
  try {
    return (await runVSCodeCommand(installArgs(paths, vsixPath), { version })).stdout.trim();
  } catch (err) {
    if (!(err instanceof VSCodeCommandError)) throw err;
    if (!installedDespiteExitCrash(err, readIfExists(installedManifestPath(paths, manifest)), manifest))
      throw err;
    return `${err.stdout.trim()}\nThe install command aborted on exit after the install finished:\n${err.stderr.trim()}`;
  }
}

/** The text of `file`, or undefined when it does not exist. */
function readIfExists(file: string): string | undefined {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
}

/** The error `run` rejects with, or undefined when it resolves. */
async function rejectionOf(run: Promise<unknown>): Promise<unknown> {
  try {
    await run;
    return undefined;
  } catch (err) {
    return err ?? new Error('the first launch failed with no error');
  }
}

/** Writes the user settings VS Code reads at start, before the window opens. */
function writeUserSettings(userDataDir: string, settings: object): void {
  const file = userSettingsFile(userDataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2));
}

/** Empties every directory VS Code reads, and writes the suite host and the workspace. */
function prepareCleanProfile(paths: InstalledLaunchPaths): void {
  fs.rmSync(paths.root, { recursive: true, force: true });
  fs.mkdirSync(paths.suiteHostPath, { recursive: true });
  fs.writeFileSync(path.join(paths.suiteHostPath, 'package.json'), JSON.stringify(SUITE_HOST_MANIFEST));
  writeSmokeProject(paths.workspaceRoot);
}

async function exitAfterLogs(code: number): Promise<never> {
  await Promise.all(
    [process.stdout, process.stderr].map(
      (stream) => new Promise<void>((resolve) => stream.write('', () => resolve()))
    )
  );
  process.exit(code);
}

main()
  .then(() => {
    // An interrupted VS Code download can leave a tar child holding the event loop open.
    const resources = process.getActiveResourcesInfo();
    console.log('Active Node resources after installed tests:', resources.join(', ') || 'none');
    return exitAfterLogs(0);
  })
  .catch((err) => {
    console.error('Failed to run tests:', err);
    return exitAfterLogs(1);
  });
