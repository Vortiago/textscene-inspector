import styles from './LoadingScreen.module.css';

interface LoadingIndicatorProps {
  file?: string;
  stage: string;
  slowHint?: string;
}

export function LoadingIndicator({ file, stage, slowHint }: LoadingIndicatorProps) {
  const name = file?.split(/[\\/]/).at(-1);
  return (
    <div className={styles.indicator}>
      <div className={styles.progress} role="status" aria-label="Loading scene">
        <div className={styles.cube} aria-hidden="true">
          <Layer />
          <Layer />
          <Layer />
        </div>
        <div className={styles.caption}>
          {name && (
            <bdi className={styles.name} title={name}>
              {name}
            </bdi>
          )}
          <span className={styles.stage}>{stage}</span>
          <span className={styles.activity} aria-hidden="true" />
          {slowHint && <span className={styles.slowHint}>{slowHint}</span>}
        </div>
      </div>
    </div>
  );
}

function Layer() {
  return (
    <svg viewBox="0 0 84 62" fill="currentColor" stroke="#bdeaff" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M2 24 42 2 82 24 42 46Z" />
      <path d="M2 24 42 46V60L2 38Z" fill="#2563eb" />
      <path d="M42 46 82 24V38L42 60Z" fill="#1e40a5" />
    </svg>
  );
}
