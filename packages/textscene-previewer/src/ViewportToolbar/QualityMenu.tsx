import { useCallback, useState } from 'react';
import type { ViewQuality } from '@textscene/utils/viewShow';
import { useDismissable } from '../hooks/useDismissable.js';
import { RENDER_SCALES, viewQuality, type QualityPreference } from '../ViewportMode/quality.js';
import styles from './ViewportToolbar.module.css';

type Effect = Exclude<keyof ViewQuality, 'renderScale'>;
const EFFECTS: Record<Effect, string> = {
  shadows: 'Shadows',
  fog: 'Fog (including volumetric)',
  ssao: 'Ambient occlusion (SSAO)',
  ssil: 'Indirect lighting (SSIL)',
  ssr: 'Screen-space reflections',
  glow: 'Glow',
  dof: 'Depth of field',
  autoExposure: 'Auto exposure',
  particles: 'Particles',
};
const EFFECT_KEYS = Object.keys(EFFECTS) as Effect[];

interface QualityMenuProps {
  choice: QualityPreference;
  onChange: (choice: QualityPreference) => void;
}

export function QualityMenu({ choice, onChange }: QualityMenuProps) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const rootRef = useDismissable<HTMLDivElement>(open, close);
  const quality = viewQuality(choice);
  const active = quality.renderScale !== 1 || EFFECT_KEYS.some((key) => !quality[key]);
  const title = active ? `Preview quality · ${choice.preset}` : 'Preview quality';
  function select(preset: QualityPreference['preset']) {
    if (preset === 'Custom') onChange({ preset, custom: choice.custom ?? quality });
    else onChange({ preset, custom: choice.custom });
  }

  return (
    <div className={styles.qualityMenu} ref={rootRef}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={title}
        title={title}
        className={active ? `${styles.displayButton} ${styles.active}` : styles.displayButton}
        onClick={() => setOpen(!open)}
      >
        <span className={styles.fullQuality}>{title}</span>
        <span className={styles.shortQuality}>{active ? 'Quality •' : 'Quality'}</span>
      </button>
      {active && (
        <button
          type="button"
          title="Restore scene defaults"
          aria-label="Restore scene defaults"
          className={styles.displayButton}
          onClick={() => select('Scene defaults')}
        >
          ↺
        </button>
      )}
      {open && (
        <div
          className={`${styles.displayPopover} ${styles.qualityPopover}`}
          role="group"
          aria-label="Preview quality options"
        >
          <div className={styles.presets}>
            {(['Scene defaults', 'Balanced', 'Performance', 'Custom'] as const).map((preset) => (
              <button
                type="button"
                key={preset}
                className={
                  choice.preset === preset ? `${styles.segmentButton} ${styles.active}` : styles.segmentButton
                }
                aria-pressed={choice.preset === preset}
                onClick={() => select(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
          <QualityControls quality={quality} onChange={(custom) => onChange({ preset: 'Custom', custom })} />
        </div>
      )}
    </div>
  );
}

function QualityControls({
  quality,
  onChange,
}: {
  quality: ViewQuality;
  onChange: (quality: ViewQuality) => void;
}) {
  return (
    <>
      <label className={styles.renderScale}>
        Render scale
        <select
          value={quality.renderScale}
          onChange={(e) => onChange({ ...quality, renderScale: Number(e.target.value) })}
        >
          {RENDER_SCALES.map((scale) => (
            <option key={scale} value={scale}>
              {scale * 100}%
            </option>
          ))}
        </select>
      </label>
      <span className={styles.effectHint}>Checked effects follow the scene.</span>
      {EFFECT_KEYS.map((key) => (
        <label key={key} className={styles.checkbox}>
          <input
            type="checkbox"
            checked={quality[key]}
            onChange={(e) => onChange({ ...quality, [key]: e.target.checked })}
          />
          {EFFECTS[key]}
        </label>
      ))}
    </>
  );
}
