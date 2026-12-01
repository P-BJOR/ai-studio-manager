import type { Provenance } from './state.ts';

/**
 * The studio's showcase (V1.1, ADR-039): a statue of the project's main character in the fountain and
 * small models from the project on pedestals in the courtyard. Which models is `inferred` from file
 * names; the Director can override it per project.
 */
export const SHOWCASE_EXTS = ['glb', 'fbx', 'obj'] as const;
export type ShowcaseExt = (typeof SHOWCASE_EXTS)[number];

/** `auto`: the clearest main character, if any; `none`: an empty fountain; `asset`: a model of the project; `custom`: an uploaded file. */
export const STATUE_MODES = ['auto', 'none', 'asset', 'custom'] as const;
export type StatueMode = (typeof STATUE_MODES)[number];

export interface ShowcasePrefs {
  statue: StatueMode;
  /** Project-relative path of the chosen model when `statue` is `asset`. */
  assetPath: string | null;
  /** Small models on pedestals: `auto` or `none`. */
  decor: 'auto' | 'none';
}

export const DEFAULT_SHOWCASE_PREFS: ShowcasePrefs = { statue: 'auto', assetPath: null, decor: 'auto' };

export interface ShowcaseModel {
  /** Project-relative path, or the uploaded file's name. */
  path: string;
  name: string;
  ext: ShowcaseExt;
  size: number;
  /** URL the browser loads the model from. */
  url: string;
  /** How clearly the name points at a main character (higher is clearer). */
  score: number;
}

export interface Showcase {
  prefs: ShowcasePrefs;
  /** The model standing in the fountain, or null for an empty fountain. */
  statue: ShowcaseModel | null;
  /** Why this statue: the Director chose it, it is the best name match, or there is none. */
  statueSource: 'auto' | 'chosen' | 'custom' | 'none';
  /** Models of the project to choose from, best main-character matches first. */
  candidates: ShowcaseModel[];
  /** Small models for the courtyard pedestals. */
  decor: ShowcaseModel[];
  /** Extension of the uploaded model, if one is stored. */
  customExt: ShowcaseExt | null;
  provenance: Provenance;
}
