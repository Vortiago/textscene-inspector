import type { ResourceKind } from '../reading';
import { decodeLightmapGIData } from './decode';
import type { LightmapGIData } from './types';

export const LIGHTMAP_GI_DATA: ResourceKind<LightmapGIData> = {
  name: 'LightmapGIData',
  accepts: (type) => type === 'LightmapGIData',
  decode: decodeLightmapGIData,
};
