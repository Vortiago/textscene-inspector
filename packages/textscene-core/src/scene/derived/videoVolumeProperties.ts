import type { VariantValue } from '../../godot/variant/variantValue.js';
import { storedReal as f } from '../../godot/math/real.js';
import type { DerivedProperties, NodeReads, StoredWrite } from './derivedProperty.js';
import { dbToLinear, linearToDb } from './decibels.js';
import { numberOf, realValue } from './valueOf.js';
import {
  VIDEO_STREAM_PLAYER_SILENT_BELOW_DB,
  VIDEO_STREAM_PLAYER_SILENCE_DB,
} from '../../godot/scene/videoStreamPlayer.js';

/** VideoStreamPlayer's `volume`, kept exactly as written until `volume_db` is, as Godot keeps it. */
export class VideoVolumeProperties implements DerivedProperties {
  /** Written by `set`. Cleared by a write of `volume_db`. */
  private volume: number | null = null;

  storedWritten(property: string): void {
    if (property === 'volume_db') this.volume = null;
  }

  get(property: string, { stored }: NodeReads): VariantValue | undefined {
    if (property !== 'volume') return undefined;
    if (this.volume !== null) return realValue(this.volume);
    const db = numberOf(stored('volume_db'));
    return realValue(db < VIDEO_STREAM_PLAYER_SILENT_BELOW_DB ? 0 : dbToLinear(db));
  }

  set(property: string, value: VariantValue): readonly StoredWrite[] | undefined {
    if (property !== 'volume') return undefined;
    this.volume = f(numberOf(value));
    return [
      ['volume_db', realValue(this.volume === 0 ? VIDEO_STREAM_PLAYER_SILENCE_DB : linearToDb(this.volume))],
    ];
  }
}
