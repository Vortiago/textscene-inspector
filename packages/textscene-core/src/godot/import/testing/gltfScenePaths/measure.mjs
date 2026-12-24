/**
 * Writes `gltfImportScene.godot.json`: the scene Godot's importer builds from each glTF in
 * `cases.mjs`, over every naming version and both `nodes/import_as_skeleton_bones` values.
 *
 *   node measure.mjs [--godot /usr/local/bin/godot]
 *
 * It imports the files through `godot --headless --import` in a scratch project, so the editor
 * importer's own post-processing runs, then lists each node with `dump.gd`.
 */

import { glbOf } from '../../../testing/glb.mjs';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { godotBinary } from '../../../testing/measureKit.mjs';
import { CASES, CASES_FROM_NAMING_VERSION_2, CORPUS } from './cases.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPOSITORY = resolve(HERE, '../../../../../../..');
const OUTPUT = resolve(HERE, '../../gltfImportScene.godot.json');
const NAMING_VERSIONS = [0, 1, 2];
const TRIANGLE = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);

function jsonOf(glb) {
  return JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
}

/** `json` with only what the names, places, classes and poses come from, so the file stays small. */
function reduced(json) {
  const sized = (list) => (Array.isArray(list) ? list.map(() => ({})) : undefined);
  return {
    scene: json.scene,
    scenes: json.scenes,
    extensionsUsed: json.extensionsUsed,
    extensions: json.extensions,
    cameras: json.cameras,
    nodes: json.nodes?.map(
      ({ name, children, mesh, skin, camera, extensions, translation, rotation, scale, matrix }) => ({
        name,
        children,
        mesh,
        skin,
        camera,
        extensions,
        translation,
        rotation,
        scale,
        matrix,
      })
    ),
    skins: json.skins?.map(({ joints }) => ({ joints })),
    meshes: json.meshes?.map(({ name }) => ({ name })),
    animations: json.animations?.map(({ name, channels, samplers }) => ({
      name,
      channels: sized(channels),
      samplers: sized(samplers),
    })),
  };
}

const importFile = (namingVersion, importAsSkeletonBones) => `[remap]

importer="scene"
type="PackedScene"

[params]

nodes/import_as_skeleton_bones=${importAsSkeletonBones}
gltf/naming_version=${namingVersion}
`;

function writeProject(directory, models) {
  writeFileSync(
    join(directory, 'project.godot'),
    'config_version=5\n\n[application]\nconfig/name="gltf-scene-paths"\n'
  );
  copyFileSync(join(HERE, 'dump.gd'), join(directory, 'dump.gd'));
  const imports = [];
  for (const { name, glb, namingVersions } of models) {
    for (const namingVersion of namingVersions) {
      for (const importAsSkeletonBones of [false, true]) {
        const file = `${name}_n${namingVersion}_${importAsSkeletonBones ? 'bones' : 'nobones'}`;
        writeFileSync(join(directory, `${file}.glb`), glb);
        writeFileSync(
          join(directory, `${file}.glb.import`),
          importFile(namingVersion, importAsSkeletonBones)
        );
        imports.push({ name, file, namingVersion, importAsSkeletonBones });
      }
    }
  }
  return imports;
}

function dumpScenes(godot, directory) {
  execFileSync(godot, ['--headless', '--path', directory, '--import'], { stdio: 'ignore' });
  const output = execFileSync(godot, ['--headless', '--path', directory, '-s', 'dump.gd'], {
    encoding: 'utf8',
  });
  return JSON.parse(output.split('\n').findLast((line) => line.startsWith('{')));
}

/** The node as Godot lists it: its path, its class, then its bones or its bone, then its values. */
function nodeRow({ path, type, bone, bones, values = {} }) {
  const detail = bones ?? bone;
  const hasValues = Object.keys(values).length > 0;
  if (hasValues) return [path, type, detail ?? null, values];
  return detail === undefined ? [path, type] : [path, type, detail];
}

const documentModel =
  (namingVersions) =>
  ({ name, gltf }) => ({ name, glb: glbOf(gltf, new Uint8Array(TRIANGLE.buffer)), namingVersions });

const models = [
  ...CASES.map(documentModel(NAMING_VERSIONS)),
  ...CASES_FROM_NAMING_VERSION_2.map(documentModel([2])),
  ...CORPUS.map(({ name, source }) => ({
    name,
    source,
    glb: readFileSync(join(REPOSITORY, source)),
    namingVersions: NAMING_VERSIONS,
  })),
];
const directory = mkdtempSync(join(tmpdir(), 'gltf-scene-paths-'));
try {
  const imports = writeProject(directory, models);
  const scenes = dumpScenes(godotBinary(), directory);
  const version = execFileSync(godotBinary(), ['--version'], { encoding: 'utf8' }).trim();
  const measured = {
    godot: version,
    models: models.map(({ name, source, glb }) => ({
      name,
      ...(source && { source }),
      gltf: reduced(jsonOf(glb)),
      imports: imports
        .filter((entry) => entry.name === name)
        .map(({ file, namingVersion, importAsSkeletonBones }) => ({
          file,
          namingVersion,
          importAsSkeletonBones,
          isRootVisible: scenes[`${file}.glb`].isRootVisible,
          nodes: scenes[`${file}.glb`].nodes.map(nodeRow),
        })),
    })),
  };
  writeFileSync(OUTPUT, `${JSON.stringify(measured, null, 2)}\n`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
