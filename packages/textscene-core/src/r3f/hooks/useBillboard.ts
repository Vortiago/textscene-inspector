import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import type { RefObject } from 'react';
import { applyBillboard } from './nodeBillboard';

export function useBillboard(ref: RefObject<THREE.Object3D | null>, mode: number | undefined): void {
  useFrame(({ camera }) => {
    const object = ref.current;
    if (object) applyBillboard(object, camera, mode);
  });
}
