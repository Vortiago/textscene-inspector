#!/usr/bin/env node
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeGenerated } from '../generatedFile.mjs';
import { foundGodotSourceDir } from '../godotSource.mjs';
import { sha256 } from '../download.mjs';
import { CHECKSUMS_PATH, downloadTemplateTree } from './templateDownload.mjs';
import {
  FSR_TEMPLATE_FILES_PATH,
  renderFsrTemplateFiles,
  renderTemplateFiles,
  renderTemplateModule,
  TEMPLATE_DIRS,
  TEMPLATE_FILES_PATH,
  WAITS_FOR_FSR,
} from './templateFiles.mjs';

const TOOL = 'godot-template-files';

function writeFrom(godotDir) {
  writeGenerated(
    [
      [TEMPLATE_FILES_PATH, renderTemplateFiles(godotDir)],
      [FSR_TEMPLATE_FILES_PATH, renderFsrTemplateFiles(godotDir)],
    ],
    { tool: TOOL }
  );
}

// JSON strings in the cached module allow offline regeneration without executing the module.
export function upgradeTemplateFiles(text, { tag, files }) {
  const cached = new Map();
  for (const [, key, json] of text.matchAll(/^ {2}("(?:\\.|[^"\\\r\n])*"): (".*"),$/gm)) {
    // Old modules used native path separators on Windows.
    cached.set(JSON.parse(key).replaceAll('\\', '/'), JSON.parse(json));
  }
  const entries = [];
  for (const [path, expected] of Object.entries(files)) {
    const templateDir = TEMPLATE_DIRS.find(({ dir }) => path.startsWith(`${dir}/`));
    if (!templateDir || WAITS_FOR_FSR.test(path)) continue;
    const { dir, prefix } = templateDir;
    const key = prefix + path.slice(dir.length + 1);
    const raw = cached.get(key);
    if (raw === undefined || sha256(raw) !== expected) return undefined;
    entries.push([key, raw]);
  }
  return renderTemplateModule(tag.split('-')[0], entries);
}

async function writeFromGitHub() {
  const checksums = JSON.parse(readFileSync(CHECKSUMS_PATH, 'utf8'));
  const treeDir = mkdtempSync(join(tmpdir(), 'godot-templates-'));
  try {
    await downloadTemplateTree(checksums, treeDir);
    console.log(`[${TOOL}] downloaded Godot ${checksums.tag}'s template files from GitHub.`);
    writeFrom(treeDir);
  } finally {
    rmSync(treeDir, { recursive: true, force: true });
  }
}

export function templateFilesSource({ godotDir, generated }) {
  if (godotDir) return 'source';
  if (!generated) return 'github';
  return generated.includes("The template files of Godot's renderers, unchanged,") ? 'upgrade' : 'kept';
}

export async function installTemplateFiles(argv) {
  const godotDir = foundGodotSourceDir(argv);
  const generated =
    !godotDir && existsSync(TEMPLATE_FILES_PATH) ? readFileSync(TEMPLATE_FILES_PATH, 'utf8') : undefined;
  const source = templateFilesSource({ godotDir, generated });
  if (source === 'source') return writeFrom(godotDir);
  if (source === 'github') return writeFromGitHub();
  // A tree installed before the FSR module has no FSR file, and the cached module cannot give one.
  if (!existsSync(FSR_TEMPLATE_FILES_PATH)) return writeFromGitHub();
  if (source === 'upgrade') {
    const upgraded = upgradeTemplateFiles(generated, JSON.parse(readFileSync(CHECKSUMS_PATH, 'utf8')));
    if (!upgraded) return writeFromGitHub();
    return writeGenerated([[TEMPLATE_FILES_PATH, upgraded]], { tool: TOOL });
  }
  console.log(`[${TOOL}] kept the files a job downloaded, as no Godot source is here.`);
}

// `pathToFileURL`, not a `file://` template: on Windows `process.argv[1]` is a `C:\...` path.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await installTemplateFiles(process.argv);
}
