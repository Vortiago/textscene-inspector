import type { ViewStatus } from '@textscene/renderer';

/** What a host has heard before a view reports: nothing settled, pending, measured, undrawn or found. */
export const EMPTY_VIEW_STATUS: ViewStatus = {
  settled: null,
  pending: { resources: 0, textures: 0, fonts: 0, modules: 0 },
  frame: null,
  loadMs: null,
  loading: null,
  undrawn: [],
  isSoftwareRendering: false,
  freelook: null,
};
