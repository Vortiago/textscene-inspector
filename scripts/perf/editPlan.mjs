import { createHash, hash } from 'node:crypto';
import {
  cpSync,
  createReadStream,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

function inside(root, file) {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function fileIn(root, name) {
  const file = path.resolve(root, name);
  if (path.isAbsolute(name) || !inside(root, file) || !statSync(file).isFile())
    throw new Error(`Expected a file in the staged project, got ${name}`);
  return file;
}

/** Copy all project inputs before opening the editor. Only the scratch copy receives writes. */
async function stageProject(project, workspace) {
  const paths = [];
  cpSync(project, workspace, {
    recursive: true,
    filter(file) {
      if (file !== project && ['.git', '.vscode'].includes(path.basename(file))) return false;
      const entry = lstatSync(file);
      if (entry.isDirectory()) return true;
      if (!entry.isFile()) throw new Error(`Expected regular files and directories, got ${file}`);
      paths.push(path.relative(project, file).split(path.sep).join('/'));
      return true;
    },
  });
  const tree = createHash('sha256');
  for (const name of paths.sort()) {
    const file = path.join(workspace, name);
    tree.update(JSON.stringify([name, statSync(file).size]));
    for await (const chunk of createReadStream(file)) tree.update(chunk);
  }
  return tree.digest('hex');
}

/** The original project, scene and target order identify a workload. Each edit records its input bytes. */
export async function editPlan(manifest, workspace, output) {
  const plan = JSON.parse(readFileSync(manifest, 'utf8'));
  const base = path.dirname(path.resolve(manifest));
  const project = realpathSync(path.resolve(base, plan.project));
  if (!statSync(project).isDirectory() || inside(project, workspace) || inside(project, output))
    throw new Error('Choose a project directory separate from the scratch and output directories');
  if (!plan.scene?.endsWith('.tscn') || !Array.isArray(plan.edits) || !plan.edits.length)
    throw new Error('Expected a .tscn scene and one or more edits');
  const tree = await stageProject(project, workspace);
  const scene = fileIn(workspace, plan.scene);
  const seen = new Set();
  const changes = plan.edits.map(({ label, file, from, before = [] }) => {
    if (typeof label !== 'string' || !label.trim() || seen.has(label))
      throw new Error('Each edit needs a distinct nonempty label');
    seen.add(label);
    if (!Array.isArray(before)) throw new Error('Expected a list of writes before the final save');
    const writes = before.map((entry) => {
      const { from, waitMs = 0 } = entry ?? {};
      if (typeof from !== 'string' || !Number.isInteger(waitMs) || waitMs < 0 || waitMs > 2_147_483_647)
        throw new Error('Each preceding save needs a file and a valid delay in milliseconds');
      return { contents: readFileSync(path.resolve(base, from)), waitMs };
    });
    const contents = readFileSync(path.resolve(base, from));
    return { label, file: fileIn(workspace, file), contents, before: writes };
  });
  const targets = plan.edits.map(({ file }, i) => {
    const { before } = changes[i];
    return before.length
      ? [file, before.map(({ contents, waitMs }) => [hash('sha256', contents), waitMs])]
      : file;
  });
  const replaySha256 = hash('sha256', JSON.stringify([tree, plan.scene, targets]));
  return { scene, changes, replaySha256 };
}

/** @canonical stage a replay in a disposable workspace for measurement or input verification */
export async function withEditPlan(manifest, output, use) {
  const folder = path.join(realpathSync(path.dirname(output)), path.basename(output));
  const workspace = mkdtempSync(path.join(realpathSync(tmpdir()), 'textscene-replay-'));
  try {
    const plan = await editPlan(manifest, workspace, folder);
    return await use({ ...plan, workspace, folder });
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}
