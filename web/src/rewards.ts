import type { Reward } from './types';

/** Reward groups, each with its own border colour on the map. */
export interface RewardGroup {
  id: string;
  label: string;
  color: string;
}

export const GROUPS: Record<string, RewardGroup> = {
  vehicle: { id: 'vehicle', label: 'Vehicle', color: '#d64541' },
  area: { id: 'area', label: 'Map unlock', color: '#2f6fd6' },
  cargo: { id: 'cargo', label: 'Roof & bed cargo', color: '#2e9e5b' },
  body: { id: 'body', label: 'Bars, bumpers & body', color: '#e67e22' },
  lights: { id: 'lights', label: 'Lights', color: '#17a2b8' },
  tools: { id: 'tools', label: 'Side tools', color: '#8d5a2b' },
  fun: { id: 'fun', label: 'Antennas & horns', color: '#8e44ad' },
  other: { id: 'other', label: 'Other', color: '#6c757d' },
};

/** A light tint of a #rrggbb colour (mixed with white), for tile backgrounds. */
export function lighten(hex: string, amount = 0.78): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}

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
