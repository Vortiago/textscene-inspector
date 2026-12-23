import { expect, it } from 'vitest';
import { launchArguments } from './pool.mjs';

it.each(['web', 'vscode'])('records %s on the page thread, whose clock a comparison needs', (host) => {
  const args = launchArguments({ host, width: 2, manifest: 'plan.json', out: 'run', port: 9520 });
  expect(args.join(' ')).toContain('--render-thread page');
  expect(args.join(' ')).toContain('--job-width 2');
});
