import { placementId, type ItemPlacement, type LitItemRead } from './itemLightList.js';

type RegisterItem = (placement: ItemPlacement, read: LitItemRead) => () => void;

/** One read a surface declares, with the release of its registration at the item's current placement. */
interface HeldRead {
  readonly read: LitItemRead;
  release: () => void;
}

/**
 * The reads one lit item's surfaces declare, registered at the placement whose list the item reads.
 * The cap moves them in the frame it lists the item, so the pass plans and binds that list in that frame.
 */
export class ItemListReads {
  /** The placement the item reads its list at: `base`, or `base` with the cap's whole list. */
  placement: ItemPlacement;
  /** `placementId(placement)`, kept so a frame builds no id. */
  id: string;
  private readonly held = new Set<HeldRead>();

  constructor(
    private readonly register: RegisterItem,
    private readonly base: ItemPlacement
  ) {
    this.placement = base;
    this.id = placementId(base);
  }

  /** Registers `read` at the current placement, and at each later one, until the returned release runs. */
  declare(read: LitItemRead): () => void {
    const held: HeldRead = { read, release: this.register(this.placement, read) };
    this.held.add(held);
    return () => {
      if (this.held.delete(held)) held.release();
    };
  }

  /** Moves every read to `takenLights`, or to `base` for null. */
  take(takenLights: readonly number[] | null): void {
    this.placement = takenLights ? { ...this.base, takenLights } : this.base;
    this.id = placementId(this.placement);
    // The new registration first: a placement both lists share stays declared, so the pass plans once.
    for (const held of this.held) {
      const release = held.release;
      held.release = this.register(this.placement, held.read);
      release();
    }
  }
}
