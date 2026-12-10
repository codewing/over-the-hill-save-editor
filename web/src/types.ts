/** Shape of public/data/maps.json, produced by tools/extract_data.py. */
export interface MapsData {
  fogResolution: number;
  /** item id of the currency (Pebbles) in the save's Inventory.Items */
  moneyItemId?: number;
  /** the portable winch: the toolset a newly added vehicle starts with */
  winchItemId?: number;
  /** every vehicle part (accessory); other per-vehicle entries in saves are upgrades */
  cosmeticItemIds?: number[];
  regions: Region[];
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
  /** area rewards: the asset name of the area the reward unlocks */
  asset?: string;
  /** the item's id (vehicles), to look it up in the save's inventory */
  itemId?: number;
  slot?: string;
  slotId?: number;
  /** granted together with the visible reward (e.g. the bed variant of a roof part) */
  hidden?: boolean;
  /** granted every time (trails, recoveries) */
  repeat?: boolean;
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
  /** this map's save id: the game tracks the mechanic per map (see per_area_id in tools/extract_data.py) */
  itemId: number;
  /** id of the info asset every map's mechanic shares; not used in saves */
  sharedItemId?: number;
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
  /** Inventory.Items (vehicles, parts, money) by item id: their count */
  owned: Record<string, number>;
  vehicles: Record<string, { metersTravelled: number; inUse: boolean }>;
}

export interface Plan {
  areas: { itemId: number; unlocked: boolean; completionRate?: number }[];
  items: { itemId: number; kind: string; progress: Progress }[];
  lastArea?: number;
  counts?: { itemId: number; count: number }[];
  vehicles?: { itemId: number; owned: boolean; toolsetIds?: number[]; partIds?: number[] }[];
  /** parts to add for every vehicle */
  addParts?: number[];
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
