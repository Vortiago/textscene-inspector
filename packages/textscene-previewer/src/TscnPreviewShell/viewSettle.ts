import { messageOf } from '@textscene/utils/logger';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Scene } from '@textscene/renderer';
import type { ViewAnswers } from './previewCaptureState.js';

/** Whether the view has settled on the scene's current revision, or why it never will. */
export type ViewSettle =
  | { readonly status: 'pending'; readonly updating?: boolean }
  | { readonly status: 'settled' }
  | { readonly status: 'failed'; readonly reason: string };

const PENDING: ViewSettle = { status: 'pending' };
const UPDATING: ViewSettle = { status: 'pending', updating: true };

/** What one wait on `settled` answered, for the view, revision and pending round it waited on. */
interface Answer {
  readonly view: ViewAnswers;
  readonly scene: Scene;
  // A new parse identifies an edit. Keep the old graph collectible while the new one loads.
  readonly source: WeakRef<ReturnType<Scene['parse']>>;
  readonly revision: number;
  readonly round: number;
  readonly settle: ViewSettle;
}

/** Each new view, revision or pending round waits on `settled` again, so an older answer reads as pending. */
export function useViewSettle(
  scene: Scene,
  view: ViewAnswers | null,
  { isPending, round }: { isPending: boolean; round: number }
): ViewSettle {
  const revision = useSyncExternalStore(scene.subscribe, scene.revision);
  const source = scene.parse();
  const [answer, setAnswer] = useState<Answer | null>(null);
  useEffect(() => {
    if (!view || isPending) return undefined;
    let isCurrent = true;
    const answered = (settle: ViewSettle) => {
      if (isCurrent) setAnswer({ view, scene, source: new WeakRef(source), revision, round, settle });
    };
    view.settled.then(
      () => answered({ status: 'settled' }),
      (error: unknown) => answered({ status: 'failed', reason: messageOf(error) })
    );
    return () => {
      isCurrent = false;
    };
  }, [view, scene, source, revision, round, isPending]);
  if (answer?.view !== view || answer.scene !== scene) return PENDING;
  if (answer.settle.status === 'settled' && answer.source.deref() !== source) return UPDATING;
  const isAnswerCurrent = answer.revision === revision && answer.round === round;
  return !isPending && isAnswerCurrent ? answer.settle : PENDING;
}

/** `captureImage` rejects before `settled`, and a change may come between a report and a request. */
export async function captureWhenSettled(view: Pick<ViewAnswers, 'settled' | 'captureImage'>): Promise<Blob> {
  await view.settled;
  return view.captureImage();
}
