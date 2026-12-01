import { useState } from 'react';
import type { FrameRecording } from '../frameStats.js';
import { runIssueUrl } from './runIssue.js';
import styles from './RunSender.module.css';

type Run =
  | { state: 'idle' }
  | { state: 'recording' }
  | { state: 'recorded'; issueUrl: string }
  | { state: 'failed'; reason: string };

/** Records a run of the views with Performance on, then links to a GitHub issue that holds it. */
export function RunSender({ record }: { record: () => Promise<FrameRecording[]> }) {
  const [run, setRun] = useState<Run>({ state: 'idle' });

  const startRecording = () => {
    setRun({ state: 'recording' });
    record()
      .then(runIssueUrl)
      .then(
        (issueUrl) => setRun({ state: 'recorded', issueUrl }),
        (error: unknown) =>
          setRun({ state: 'failed', reason: error instanceof Error ? error.message : String(error) })
      );
  };

  return (
    <div className={styles.sender}>
      {run.state === 'recorded' && (
        // A link, not `window.open` after the recording: a phone blocks a pop-up the tap did not open.
        <a className={styles.send} href={run.issueUrl} target="_blank" rel="noopener noreferrer">
          Send to GitHub
        </a>
      )}
      <button type="button" disabled={run.state === 'recording'} onClick={startRecording}>
        {recordLabel(run)}
      </button>
      {run.state === 'failed' && <p role="alert">{run.reason}</p>}
    </div>
  );
}

function recordLabel(run: Run): string {
  if (run.state === 'recording') return 'Recording…';
  return run.state === 'recorded' ? 'Record again' : 'Record run';
}
