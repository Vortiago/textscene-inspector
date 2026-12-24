/** What a page message does to the view the worker draws: changes its scene, moves it, or neither. */
type DrawnEffect = 'scene' | 'view' | 'none';

/** Every message the page sends the worker, a request included. A new message must name its effect here. */
const PAGE_MESSAGE_EFFECTS: Readonly<Record<string, DrawnEffect>> = {
  command: 'scene',
  options: 'scene',
  fileChanged: 'scene',
  transport: 'scene',
  // A report the worker took before the new scene would settle it.
  scene: 'scene',
  resize: 'view',
  view2D: 'view',
  cameraSetPose: 'view',
  // A read counts too: a fit on settle reads the pose before it calls focus, and the settle waits for both.
  cameraGet: 'view',
  cameraSet: 'view',
  cameraCall: 'view',
  // An input's camera ease outlasts its frame, so a host waits for it with awaitInputShown instead.
  input: 'none',
  environment: 'none',
  pageFrame: 'none',
  // The mount numbers a new view, which the status waits on.
  mount: 'none',
  dispose: 'none',
  recordJobs: 'none',
  sampleJobs: 'none',
  capture: 'none',
  rectOf2D: 'none',
  // The pick's selection reaches the page, which sends it back as options.
  selectAt2D: 'none',
  cameraView2D: 'none',
  assertCamera: 'none',
  devices: 'none',
  recordFrames: 'none',
  recordRun: 'none',
  readEffectStages: 'none',
  endEffectStages: 'none',
  // The pinned `TIME` shows from the next frame, which a capture settles on.
  pinShaderTime: 'view',
  playbackOf: 'none',
};

/** Counts each message a channel carries, so the page's count and the worker's meet. */
export interface MessageCounter {
  /** Runs before the channel sends `name`, as an event or a request. */
  sent(name: string): void;
  /** Runs once the far side's `name` is handled: after its listener, or once its handler settles. */
  handled(name: string): void;
}

/** The page's counter: a change the worker draws keeps the status pending until the worker has drawn it. */
export function pageMessageCounter(status: { commandSent(): void; viewChangeSent(): void }): MessageCounter {
  return {
    sent(name) {
      const effect = PAGE_MESSAGE_EFFECTS[name];
      if (effect === undefined)
        throw new Error(`expected a message PAGE_MESSAGE_EFFECTS names, got "${name}"`);
      if (effect === 'scene') status.commandSent();
      else if (effect === 'view') status.viewChangeSent();
    },
    handled: () => {},
  };
}

/** The worker's counter: `countChange` counts each change the page counted, once the worker applied it. */
export function workerMessageCounter(countChange: () => void): MessageCounter {
  return {
    sent: () => {},
    handled(name) {
      const effect = PAGE_MESSAGE_EFFECTS[name];
      if (effect !== undefined && effect !== 'none') countChange();
    },
  };
}
