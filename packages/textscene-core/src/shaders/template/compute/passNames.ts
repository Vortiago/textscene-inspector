/** The prefix of every name the passes add, which no program the WebGL2 path runs may use. */
export const PASS_NAME_PREFIX = 'compute_';

/** The variable a pass's `main` leaves the stored value in, which the emitter takes as its result. */
export const COMPUTE_COLOR = 'compute_color';

/** The colour a writer fill leaves its `ordinal`th store in, each drawn into its own target. */
export const computeColorName = (ordinal: number) =>
  ordinal === 0 ? COMPUTE_COLOR : `${COMPUTE_COLOR}_${ordinal}`;

/** The entry of a shared array the fragment of its fill pass draws. */
export const COMPUTE_ENTRY = 'compute_entry';

/** The texel a direct pass's fragment draws, which its invocation's ids are moved from. */
export const COMPUTE_FRAGMENT = 'compute_fragment';

/** The first row of groups a batch of a dispatch runs, where its tiles start: 0 for the whole dispatch. */
export const COMPUTE_GROUP_ROW = 'compute_group_row';
