import type { Box } from '../interior/layout';

/** A placement rotated about Y only. For a door, local +Z points through the doorway, away from this scene. */
export interface Anchor { position: [number, number, number]; rotY: number }

/** A point on the walkable ground (x, y, z). */
export type Waypoint = [number, number, number];

/** What every world behind the magic door lays out (pure data and height functions). */
export interface WorldLayout {
  /** Walkable ground height. */
  heightAt(x: number, z: number): number;
  returnDoor: Anchor;
  /** Named walks; each starts at the 'magic-door' spawn. */
  paths: Record<string, Waypoint[]>;
  colliders: Box[];
}
