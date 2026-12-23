import * as THREE from 'three';

/** Shared materials so every building reuses the same GPU resources. */
export const M = {
  white: new THREE.MeshStandardMaterial({ color: '#e9edf3', roughness: 0.55, metalness: 0.1 }),
  panel: new THREE.MeshStandardMaterial({ color: '#c7ced9', roughness: 0.5, metalness: 0.3 }),
  metal: new THREE.MeshStandardMaterial({ color: '#8b93a3', roughness: 0.35, metalness: 0.75 }),
  dark: new THREE.MeshStandardMaterial({ color: '#2b3245', roughness: 0.6, metalness: 0.4 }),
  regolith: new THREE.MeshStandardMaterial({ color: '#7c7f8a', roughness: 1, flatShading: true }),
  gold: new THREE.MeshStandardMaterial({ color: '#d8a531', roughness: 0.3, metalness: 0.9 }),
  cyanGlow: new THREE.MeshStandardMaterial({ color: '#38e1ff', emissive: '#38e1ff', emissiveIntensity: 1.4 }),
  greenGlow: new THREE.MeshStandardMaterial({ color: '#5cf28a', emissive: '#5cf28a', emissiveIntensity: 1.4 }),
  amberGlow: new THREE.MeshStandardMaterial({ color: '#ffb02e', emissive: '#ffb02e', emissiveIntensity: 1.3 }),
  redGlow: new THREE.MeshStandardMaterial({ color: '#ff4d4d', emissive: '#ff4d4d', emissiveIntensity: 2 }),
  window: new THREE.MeshStandardMaterial({ color: '#9fefff', emissive: '#2bb9e0', emissiveIntensity: 0.9, roughness: 0.1 }),
  glass: new THREE.MeshStandardMaterial({
    color: '#bfe9ff',
    roughness: 0.05,
    metalness: 0.1,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  }),
  hazard: new THREE.MeshStandardMaterial({ color: '#ffd23f', roughness: 0.6 }),
};
