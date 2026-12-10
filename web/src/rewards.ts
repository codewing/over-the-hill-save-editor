import type { Reward } from './types';

/** Reward groups, each with its own border colour on the map. */
export interface RewardGroup {
  id: string;
  label: string;
  color: string;
  icon: string;
}

export const GROUPS: Record<string, RewardGroup> = {
  vehicle: { id: 'vehicle', label: 'Vehicle', color: '#d64541', icon: '🚙' },
  area: { id: 'area', label: 'Map unlock', color: '#2f6fd6', icon: '🗺️' },
  cargo: { id: 'cargo', label: 'Roof & bed cargo', color: '#2e9e5b', icon: '🛶' },
  body: { id: 'body', label: 'Bars, bumpers & body', color: '#e67e22', icon: '🛡️' },
  lights: { id: 'lights', label: 'Lights', color: '#17a2b8', icon: '💡' },
  tools: { id: 'tools', label: 'Side tools', color: '#8d5a2b', icon: '🪓' },
  fun: { id: 'fun', label: 'Antennas & horns', color: '#8e44ad', icon: '📯' },
  other: { id: 'other', label: 'Other', color: '#6c757d', icon: '🎁' },
};

const SLOT_ICONS: Record<number, string> = {
  1: '🛡️', 2: '🛞', 3: '🪓', 4: '🔖', 5: '🔗', 6: '🐂', 7: '🛶', 8: '⛺', 9: '💡', 10: '🟫', 11: '🪜', 12: '📡', 13: '🌿', 14: '📯',
};

export function groupOf(r: Reward): RewardGroup {
  if (r.kind === 'vehicle') return GROUPS.vehicle;
  if (r.kind === 'area') return GROUPS.area;
  if (r.kind !== 'accessory') return GROUPS.other;
  switch (r.slotId) {
    case 7:
    case 8:
      return GROUPS.cargo;
    case 9:
      return GROUPS.lights;
    case 3:
      return GROUPS.tools;
    case 12:
    case 14:
      return GROUPS.fun;
    default:
      return GROUPS.body;
  }
}

export function iconOf(r: Reward): string {
  if (r.kind === 'accessory' && r.slotId && SLOT_ICONS[r.slotId]) return SLOT_ICONS[r.slotId];
  return groupOf(r).icon;
}

/** The rewards worth showing as tiles: one-time, visible, not money. */
export function unlockables(rewards: Reward[]): Reward[] {
  return rewards.filter((r) => !r.hidden && !r.repeat && r.kind !== 'money');
}

export function describe(r: Reward): string {
  if (r.kind === 'money') return `Money ×${r.count}`;
  const slot = r.kind === 'accessory' && r.slot ? ` (${r.slot})` : '';
  const kind = r.kind === 'vehicle' ? 'Vehicle: ' : r.kind === 'area' ? 'Unlocks map: ' : '';
  return `${kind}${r.name}${slot}${r.count > 1 ? ` ×${r.count}` : ''}`;
}
