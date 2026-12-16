import { useState } from 'react';
import { recordRun, type Run } from './recordRun.js';
import { runIssueUrl } from './runIssue.js';
import styles from './RunSender.module.css';

type Sending =
  | { state: 'idle' }
  | { state: 'recording' }
  | { state: 'recorded'; issueUrl: string }
  | { state: 'failed'; reason: string };

/** Records a run of the views with Performance on, then links to a GitHub issue that holds it. */
export function RunSender({ record = recordRun }: { record?: () => Promise<Run> }) {
  const [sending, setSending] = useState<Sending>({ state: 'idle' });

  const startRecording = () => {
    setSending({ state: 'recording' });
    record()
      .then(runIssueUrl)
      .then(
        (issueUrl) => setSending({ state: 'recorded', issueUrl }),
        (error: unknown) =>
          setSending({ state: 'failed', reason: error instanceof Error ? error.message : String(error) })
      );
  };

  return (
    <div className={styles.sender}>
      {sending.state === 'recorded' && (
        // A link, not `window.open` after the recording: a phone blocks a pop-up the tap did not open.
        <a className={styles.send} href={sending.issueUrl} target="_blank" rel="noopener noreferrer">
          Send to GitHub
        </a>
      )}
      <button type="button" disabled={sending.state === 'recording'} onClick={startRecording}>
        {recordLabel(sending)}
      </button>
      {sending.state === 'failed' && <p role="alert">{sending.reason}</p>}
    </div>
  );
}

function recordLabel(sending: Sending): string {
  if (sending.state === 'recording') return 'Recording…';
  return sending.state === 'recorded' ? 'Record again' : 'Record run';
}
