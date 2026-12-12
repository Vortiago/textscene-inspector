#!/usr/bin/env node
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeGenerated } from '../generatedFile.mjs';
import { foundGodotSourceDir } from '../godotSource.mjs';
import { CHECKSUMS_PATH, downloadTemplateTree } from './templateDownload.mjs';
import { renderTemplateFiles, TEMPLATE_FILES_PATH } from './templateFiles.mjs';

const TOOL = 'godot-template-files';

function writeFrom(godotDir) {
  writeGenerated([[TEMPLATE_FILES_PATH, renderTemplateFiles(godotDir)]], { tool: TOOL });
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

/** A fresh clone with no Godot source downloads the checksummed files, so `pnpm install` works anywhere. */
export function templateFilesSource({ godotDir, hasGeneratedFile }) {
  if (godotDir) return 'source';
  return hasGeneratedFile ? 'kept' : 'github';
}

export async function installTemplateFiles(argv) {
  const godotDir = foundGodotSourceDir(argv);
  const source = templateFilesSource({ godotDir, hasGeneratedFile: existsSync(TEMPLATE_FILES_PATH) });
  if (source === 'source') return writeFrom(godotDir);
  if (source === 'github') return writeFromGitHub();
  console.log(`[${TOOL}] kept the file a job downloaded, as no Godot source is here.`);
}

// `pathToFileURL`, not a `file://` template: on Windows `process.argv[1]` is a `C:\...` path.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await installTemplateFiles(process.argv);
}
