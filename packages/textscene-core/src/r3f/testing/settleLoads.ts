/** Test-only: lets the loads a render started finish, so the scene a test reads holds what they bring. */

import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { ViewWork } from '../../resources/viewWork';

/**
 * The fake loader answers from its seeded cache through promises alone, and a timer fires only after
 * the microtask queue is empty, so one timer tick sees every load done, however slow the machine.
 * The in-thread job runner loads the jobs module on its first job, a load that outlasts a tick on a
 * cold module cache, so it is awaited here first.
 *
 * @canonical In tests, the loads a render started
 */
export async function settleLoads(): Promise<void> {
  await import('../../workers/jobs');
  await ReactThreeTestRenderer.act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve));
  });
}

/**
 * Settles until the view counts no pending load or code import. The counts are read between passes:
 * `act` holds updates.
 *
 * @canonical In tests, the lazy chunks a render started
 */
export async function settlePendingLoads(view: { work(): ViewWork }): Promise<void> {
  do await settleLoads();
  while (view.work().resources.pending() + view.work().modules.pending() > 0);
}
