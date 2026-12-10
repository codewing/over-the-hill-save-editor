/** Shape of public/data/maps.json, produced by tools/extract_data.py. */
export interface IconSheetInfo {
  file: string;
  size: number;
  columns: number;
  count: number;
}

export interface MapsData {
  fogResolution: number;
  regions: Region[];
  /** the game's item icons, white on transparent, in a grid */
  icons?: IconSheetInfo;
}

export interface Region {
  id: string;
  name: string;
  areas: Area[];
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type Category = 'Cabin' | 'Generic' | 'Scenic' | 'Trail' | 'Recovery' | 'EntryPortal' | 'ExitPortal';

export interface Reward {
  kind: 'vehicle' | 'accessory' | 'area' | 'money' | 'other';
  name: string;
  count: number;
  slot?: string;
  slotId?: number;
  /** granted together with the visible reward (e.g. the bed variant of a roof part) */
  hidden?: boolean;
  /** granted every time (trails, recoveries) */
  repeat?: boolean;
  /** index into the icon sheet (MapsData.icons) */
  icon?: number;
}

export interface Poi {
  name: string;
  /** English display name from the game */
  title: string;
  itemId: number;
  /** [fully revealed radius, outer fade radius] in metres */
  reveal?: [number, number];
  rewards: Reward[];
  /** trails and recoveries: world x/z of the start, every checkpoint and the end, in order */
  route?: [number, number][];
  x: number;
  z: number;
  category: Category;
  kind: 'poi' | 'objective';
}

export interface Mechanic {
  name: string;
  title: string;
  itemId: number;
  x: number;
  z: number;
}

export interface Area {
  id: string;
  asset: string;
  name: string;
  itemId: number;
  bounds: Bounds;
  image: string;
  /** contour lines and tracks, see tools/vectors.py */
  vectors?: string;
  pois: Poi[];
  mechanic: Mechanic | null;
}

/** 0 = not in save, 1 = discovered, 2 = completed */
export type Progress = 0 | 1 | 2;

export interface SaveSummary {
  profileName: string;
  lastArea: number | null;
  areas: Record<string, { unlocked: boolean; completionRate: number }>;
  items: Record<string, { progress: Progress; kind: string }>;
}

export interface Plan {
  areas: { itemId: number; unlocked: boolean; completionRate?: number }[];
  items: { itemId: number; kind: string; progress: Progress }[];
  lastArea?: number;
}

export const CATEGORY_LABELS: Record<Category, string> = {
  Cabin: 'Cabins',
  Generic: 'Points of interest',
  Scenic: 'Scenic spots',
  Trail: 'Trails',
  Recovery: 'Recoveries',
  EntryPortal: 'Entry portal',
  ExitPortal: 'Exit portal',
};

/** Vector layers of one map: delta-encoded polylines in map-image pixels × `scale`. */
export interface VectorData {
  size: number;
  scale: number;
  contours: number[][];
  majorContours: number[][];
  tracks: number[][];
}
