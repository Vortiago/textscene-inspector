import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';
import { hostReturnsImageParts } from '../../../tools/imageResultSupport';
import { godotProjectDir, removeGodotProject, writeGodotProject } from '../helpers/godotProjectHelpers';
import { EXTENSION_ID, previewTabStates } from '../../smokeProject/sceneEditor';
import {
  CAPTURE_TEST_TIMEOUT_MS,
  imageOf,
  launchedWithoutGpu,
  skipBecause,
  textOf,
} from '../../languageFeatures/agentToolAnswersSuite.testkit';
import { invokeSceneTool } from '../../invokeSceneTool';

const PROJECT = 'preview-start-race';

const BOX_SCENE = [
  '[gd_scene load_steps=2 format=3]',
  '',
  '[sub_resource type="BoxMesh" id="BoxMesh_b"]',
  '',
  '[node name="World" type="Node3D"]',
  '',
  '[node name="Box" type="MeshInstance3D" parent="."]',
  'mesh = SubResource("BoxMesh_b")',
  '',
].join('\n');

/** The waits, in ms, between opening the preview that closes and closing it. */
const CLOSE_DELAYS_MS = [0, 50, 100, 200, 400];

const sceneFile = (role: string, delayMs: number) => `${role}-${delayMs}.tscn`;

const scenePath = (file: string) => path.join(godotProjectDir(PROJECT), file);

// A suite teardown closes a preview its last test has just opened, so the next suite's preview starts then.
suite('Preview start race', () => {
  suiteSetup(async function () {
    if (!hostReturnsImageParts()) {
      skipBecause(this, 'this VS Code cannot return an image part, so the capture tool does not register');
    }
    if (launchedWithoutGpu()) {
      skipBecause(this, 'the window launched with --disable-gpu, so the preview has no WebGL to capture');
    }
    const files = Object.fromEntries(
      CLOSE_DELAYS_MS.flatMap((delayMs) => [
        [sceneFile('closed', delayMs), BOX_SCENE],
        [sceneFile('captured', delayMs), BOX_SCENE],
      ])
    );
    writeGodotProject(PROJECT, files);
    await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
  });

  suiteTeardown(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await removeGodotProject(PROJECT);
  });

  for (const delayMs of CLOSE_DELAYS_MS) {
    test(`a preview opened after another closed ${delayMs} ms into its start still loads`, async function () {
      this.timeout(CAPTURE_TEST_TIMEOUT_MS);
      await invokeSceneTool('textscene_open_preview', scenePath(sceneFile('closed', delayMs)));
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');

      const result = await invokeSceneTool('textscene_capture', scenePath(sceneFile('captured', delayMs)));

      assert.ok(
        imageOf(result),
        `expected an image part, found the text ${JSON.stringify(textOf(result))} ` +
          `with the preview tabs ${JSON.stringify(previewTabStates())}`
      );
    });
  }
});
