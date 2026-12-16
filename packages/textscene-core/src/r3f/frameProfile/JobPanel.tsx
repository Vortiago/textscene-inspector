import { useCallback, useState } from 'react';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import { formatBytes, formatMs, formatPendingMs, PENDING } from './formatTimes.js';
import type { JobReport } from './jobRecorder.js';
import type { JobRecord } from '../../workers/jobTrace.js';
import styles from './PerformancePanel.module.css';
import controls from './runIssue/RunSender.module.css';

function Job({ job }: { job: JobRecord }) {
  const { id, kind, outcome, queueMs, endedMs, appliedMs } = job;
  const applyMs = appliedMs !== null && endedMs !== null ? appliedMs - endedMs : null;
  return (
    <div className={styles.job}>
      <strong>
        #{id} {kind} · {outcome}
      </strong>
      <div>
        Queue {formatPendingMs(queueMs)} ms · apply {formatPendingMs(applyMs)} ms
      </div>
      {job.schedule && (
        <div>
          {job.schedule.active} active · {formatBytes(job.schedule.inFlightBytes)} reserved
        </div>
      )}
      {job.attempts.map((a, index) => (
        <div key={index}>
          {a.path === 'worker' ? `${a.workers} live ${a.workers === 1 ? 'worker' : 'workers'}` : a.path}
          {a.outcome !== outcome && ` · ${a.outcome}`} · startup {formatPendingMs(a.startupMs)} ms
          <div>
            Work {formatPendingMs(a.executionMs)} ms · residual {formatPendingMs(a.residualMs)} ms
          </div>
          {a.path === 'worker' && (
            <div>
              <span>Copied in {formatBytes(a.copiedInputBytes)}</span> ·{' '}
              <span>Transferred out {formatBytes(a.transferredOutputBytes)}</span>
            </div>
          )}
        </div>
      ))}
      {job.deliveries.map((use) => (
        <div key={use.index}>
          View {use.view} (rev {use.revision}) →{' '}
          {use.staleMs !== null
            ? 'stale'
            : use.frameMs === null
              ? 'no frame'
              : `frame ${use.firstFrame} (rev ${use.frameRevision})`}
          {use.frameMs !== null && <div>Request to frame {formatMs(use.frameMs - use.requestedMs)} ms</div>}
          {use.uploads > 0 && (
            <div>
              {use.uploads} {use.uploads === 1 ? 'upload' : 'uploads'} · {formatBytes(use.uploadBytes)} · CPU{' '}
              {formatPendingMs(use.uploadCpuMs)} ms
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function JobPanel({ report }: { report?: JobReport }) {
  const hierarchy = useOptionalHierarchy();
  const scene = hierarchy?.scene;
  const enabled = !!hierarchy?.jobs;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const toggle = useCallback(async () => {
    if (!scene) return;
    setBusy(true);
    setFailed(false);
    try {
      await scene.recordJobs(!enabled);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }, [scene, enabled]);
  const summary = enabled ? report?.summary : undefined;
  if (!scene) return null;
  return (
    <details className={styles.resources}>
      <summary>Procedural jobs {enabled ? `(${summary?.jobs ?? PENDING})` : '· off'}</summary>
      <div className={controls.sender}>
        <button type="button" onClick={toggle} disabled={busy}>
          {enabled ? 'Stop and clear' : 'Record future jobs'}
        </button>
        {failed && <p role="alert">Could not change job recording.</p>}
      </div>
      {summary && report && (
        <>
          <div>
            Since start · rev {report.revision} · peak running {summary.peak ?? PENDING}
            {' · '}limit {report.policy.width} ({report.policy.requested})
          </div>
          <div>
            {summary.pending} pending · {summary.cancelled} cancelled · {summary.failed} failed ·{' '}
            {summary.stale} stale
          </div>
          {summary.discarded > 0 && (
            <>
              <div>
                {summary.discarded} discarded in this scene · {formatMs(summary.discardedInFlightMs)} ms in
                flight
              </div>
              <div>
                Discarded work{' '}
                {summary.discardedMs === null ? 'unknown' : `${formatMs(summary.discardedMs)} ms measured`}
                {summary.discardedUnmeasured > 0 &&
                  ` · ${summary.discardedUnmeasured} unmeasured ${summary.discardedUnmeasured === 1 ? 'attempt' : 'attempts'}`}
              </div>
            </>
          )}
          <div>Job uploads total {formatBytes(summary.uploadBytes)}</div>
          {report.overflow > 0 && <div role="alert">Trace full · {report.overflow} omissions</div>}
          {report.jobs
            .slice()
            .reverse()
            .map((job) => (
              <Job key={job.id} job={job} />
            ))}
        </>
      )}
    </details>
  );
}
