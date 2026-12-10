import type * as THREE from 'three';
import type { PointDraw } from '../../shaders/spatial/spatialPipeline';
import {
  drawGroupOf,
  materialAt,
  placeMaterial,
  type MaterialAttach,
  type MaterialHost,
} from '../materials/swappedMaterials';
import { perObject } from '@textscene/utils/perObject';
import { HIDDEN_SURFACE } from '../materials/useOneSurfaceStartingMaterial';
import type { drawPoints, withGodotSurface } from './spatialSurface';

export interface GodotSurfaceHost extends MaterialHost, THREE.Object3D {
  geometry: THREE.BufferGeometry;
}

/** The parts of the lazily loaded spatial surface module the attach calls. */
export interface SurfaceModule {
  withGodotSurface: typeof withGodotSurface;
  drawPoints: typeof drawPoints;
}

/** Where a surface's material goes: its R3F attach key, and a fade's swap of that surface, if any. */
export interface SurfaceMount {
  /** `material-N` for a mesh of several surfaces, which names the draw group. */
  readonly attach?: string;
  /** The fade's swap, which places the material at that draw group itself. */
  readonly swap?: MaterialAttach;
}

/** Godot's attributes before the material: three builds the program from the attributes of the first draw. */
export function godotSurfaceAttach(
  { attach, swap }: SurfaceMount,
  module: SurfaceModule,
  pointDraw: PointDraw | null,
  scene: THREE.Scene
) {
  const drawGroup = drawGroupOf(attach);
  const placed = mountAttach({ attach, swap });
  return (host: GodotSurfaceHost, material: THREE.Material) => {
    if (host.geometry.getAttribute('position')) module.withGodotSurface(host.geometry);
    const standIn = hiddenStandInOf(material);
    const isPlaced = () => materialAt(host, drawGroup) === standIn;
    const stopPoints = pointDraw && module.drawPoints(host, drawGroup, material, pointDraw, scene, isPlaced);
    const detach = placed(host, stopPoints ? standIn : material);
    return () => {
      stopPoints?.();
      detach();
    };
  };
}

/** One hidden stand-in a points material: a fade's two passes each put their own on the host. */
const hiddenStandInOf = perObject((_material: THREE.Material) => HIDDEN_SURFACE.clone());

/** Places a material where `mount` names, and puts back the one it replaced on detach. */
export function mountAttach({ attach, swap }: SurfaceMount): MaterialAttach {
  return swap ?? placedAt(drawGroupOf(attach));
}

/** The materials attached at one draw group, newest last, over what the host drew before them. */
interface Placements {
  readonly before: THREE.Material | undefined;
  readonly attached: THREE.Material[];
}

/** Written only by `placedAt`. An entry goes when its last material detaches. */
const placementsOf = perObject((_host: MaterialHost) => new Map<number | null, Placements>());

/** Places a material at `drawGroup`. On detach the newest still attached, or the first replaced, returns. */
const placedAt =
  (drawGroup: number | null): MaterialAttach =>
  (host, material) => {
    const placements = placementsOf(host);
    const group = placements.get(drawGroup) ?? { before: materialAt(host, drawGroup), attached: [] };
    placements.set(drawGroup, group);
    group.attached.push(material);
    placeMaterial(host, drawGroup, material);
    return () => {
      const at = group.attached.indexOf(material);
      if (at < 0) return;
      group.attached.splice(at, 1);
      const shown = group.attached.at(-1) ?? group.before;
      if (group.attached.length === 0) placements.delete(drawGroup);
      if (shown) placeMaterial(host, drawGroup, shown);
    };
  };
