import type { Vector3 } from 'three';

/** Live world positions of agent creatures, written by the motion system, read by the camera rig, labels and lamps. */
export const agentPositions = new Map<string, Vector3>();
