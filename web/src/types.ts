/** Shape of public/data/maps.json, produced by tools/extract_data.py. */
export interface MapsData {
  fogResolution: number;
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

export interface Poi {
  name: string;
  itemId: number;
  x: number;
  z: number;
  category: Category;
  kind: 'poi' | 'objective';
}

export interface Mechanic {
  name: string;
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
