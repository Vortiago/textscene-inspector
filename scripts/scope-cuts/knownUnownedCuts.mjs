/**
 * The scope cuts of the repository's documents that name no owner, each with the reason it may stay.
 * `documents.test.mjs` fails on a cut that is not here, and on an entry no document holds any more,
 * so the table only shrinks. `pnpm pr:state` does not read it: a change that adds or rewrites the
 * first line of a cut gives the cut its owner.
 */

/** ADR-0003 keeps why the DOM was chosen. ADR-0037 replaced its decision and its limits. */
const SUPERSEDED_BY_ADR_0037 = 'a superseded record: ADR-0037 replaced the decision';

/**
 * @typedef {object} KnownCut
 * @property {string} path - from the repository root.
 * @property {string} startsWith - how the first line of the cut starts.
 * @property {string} reason
 */

/** @type {KnownCut[]} */
export const KNOWN_UNOWNED_CUTS = [
  {
    path: 'docs/adr/0003-2d-ui-dom-overlay.md',
    startsWith: '- Tree-to-element highlight works.',
    reason: SUPERSEDED_BY_ADR_0037,
  },
  {
    path: 'docs/adr/0003-2d-ui-dom-overlay.md',
    startsWith: '- **Recursive `ViewportTexture` is out of scope',
    reason: SUPERSEDED_BY_ADR_0037,
  },
  {
    path: 'docs/adr/0004-csg-as-primitive.md',
    startsWith: 'Scope is the three trivial CSG primitives.',
    reason: 'done since: each CSG type it names has a slice under `nodes/3d/csg/`',
  },
];

/**
 * Whether the table holds the unowned cut that starts with `text` in the document at `path`.
 *
 * @param {{ path: string, text: string }} cut
 */
export function isKnownUnownedCut({ path, text }) {
  return KNOWN_UNOWNED_CUTS.some((known) => known.path === path && text.startsWith(known.startsWith));
}
