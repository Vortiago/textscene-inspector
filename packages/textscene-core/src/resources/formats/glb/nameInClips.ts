import type * as THREE from 'three';

/** @canonical The name that GLTFLoader gives an object in a track: the uuid of an object with no name */
export const nameInClips = (object: THREE.Object3D): string => object.name || object.uuid;
