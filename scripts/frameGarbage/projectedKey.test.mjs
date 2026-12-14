import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { findRepoRoot } from '../repoRoot.mjs';

const root = findRepoRoot();
const eslint = new ESLint({ cwd: root });
const filePath = `${root}/packages/textscene-core/src/r3f/internal/glb-scene-root/glbFrameSeats.ts`;
const setup = `
  import { keptPerLivePath } from '../../keptPerLivePath';
  import { poseTree } from './glbPoseTree';
  const keepSeats = keptPerLivePath<GlbFrameSeats>(sameSeats);
  const projected = poseTree(tree);
`;

async function reports(code) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((message) => message.fatal || message.ruleId === 'live/no-projected-key');
}

describe('cache keys in projected live trees', () => {
  it('rejects a projected step as the key even inside a nested call', async () => {
    const code =
      setup +
      `
      projected.fold<void, void>(undefined, ({ step, path }, _, descend) => {
        results.set(displayPath(projected, path), keepSeats(step.node, path, readSeats(tree, path)));
        descend();
      });
    `;
    expect(await reports(code)).toMatchObject([{ messageId: 'projectedKey', severity: 2 }]);
  });

  it('recognizes direct folds and renamed imports and bindings', async () => {
    const code = `
      import { keptPerLivePath as cache } from '../../keptPerLivePath.js';
      import { poseTree as project } from './glbPoseTree.js';
      const keep = cache();
      project(tree).fold(null, ({ step: current }) => keep(current.node, path, value));
    `;
    expect(await reports(code)).toMatchObject([{ messageId: 'projectedKey' }]);
  });

  it('allows raw keys, ordinary folds, other node reads and calls', async () => {
    const code =
      setup +
      `
      projected.fold(null, ({ raw, step, path }) => {
        keepSeats(raw, path, step.node);
        read(step.node, path, value);
        keepSeats(other.node, path, value);
        tree.fold(null, ({ step }) => keepSeats(step.node, path, value));
      });
    `;
    expect(await reports(code)).toEqual([]);
  });

  it('ignores shadowed cache, step and tree bindings', async () => {
    const code =
      setup +
      `
      projected.fold(null, ({ step }) => {
        nested(step => keepSeats(step.node, path, value));
        nested(keepSeats => keepSeats(step.node, path, value));
      });
      function visit(projected) {
        projected.fold(null, ({ step }) => keepSeats(step.node, path, value));
      }
    `;
    expect(await reports(code)).toEqual([]);
  });
});
