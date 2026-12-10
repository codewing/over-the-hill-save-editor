/**
 * Abstract black-and-white icons for unlockables, from Lucide (https://lucide.dev, ISC license).
 * Each reward gets an icon from its name (rules below), falling back to one per accessory slot.
 */
import {
  Axe, Backpack, Bike, Bird, BriefcaseMedical, Cable, CarFront, CarTaxiFront, CircleDot, Clover, Coffee, Columns3,
  CookingPot, Crown, Drumstick, Fan, Fish, Flame, Footprints, Fuel, Gift, Guitar, Hammer, IceCreamCone, Lamp,
  Lightbulb, Link, Map as MapIcon, Megaphone, Mountain, MountainSnow, Music, Orbit, Package, PartyPopper, PawPrint,
  Pickaxe, Plane, RadioTower, RectangleVertical, Rocket, Rows3, Sailboat, Sandwich, Scissors, Shield, ShieldCheck, Shovel,
  Siren, Skull, Smile, Snowflake, Sparkles, Star, Sword, Tag, Tent, Toilet, TrainFront, TreePine, Volume2, Waves, Wind,
  Wrench, createElement, type IconNode,
} from 'lucide';
import type { Reward } from './types';

interface Rule {
  re: RegExp;
  icon: IconNode;
  /** only for accessories in this slot */
  slot?: number;
}

const HORN = 14;
const LIGHTS = 9;

/** First match wins, so the more specific names come first. */
const RULES: Rule[] = [
  // horns
  { slot: HORN, re: /eagle/i, icon: Bird },
  { slot: HORN, re: /bike/i, icon: Bike },
  { slot: HORN, re: /ferry|boat/i, icon: Sailboat },
  { slot: HORN, re: /ice cream/i, icon: IceCreamCone },
  { slot: HORN, re: /cucaracha/i, icon: Music },
  { slot: HORN, re: /police|siren/i, icon: Siren },
  { slot: HORN, re: /chicken/i, icon: Drumstick },
  { slot: HORN, re: /squeaky/i, icon: Volume2 },
  { slot: HORN, re: /train/i, icon: TrainFront },
  { slot: HORN, re: /elk|wildcat|wolf/i, icon: PawPrint },
  // lights
  { slot: LIGHTS, re: /beacon/i, icon: Siren },
  { slot: LIGHTS, re: /taxi/i, icon: CarTaxiFront },
  { slot: LIGHTS, re: /smiley/i, icon: Smile },
  { slot: LIGHTS, re: /air horn/i, icon: Megaphone },
  // antennas and plushies
  { re: /lucky charm/i, icon: Clover },
  { re: /marshmallow/i, icon: Flame },
  { re: /plane/i, icon: Plane },
  { re: /snowflake/i, icon: Snowflake },
  { re: /sushi/i, icon: Fish },
  { re: /ufo/i, icon: Orbit },
  { re: /sasquatch/i, icon: Footprints },
  { re: /star puppy/i, icon: Star },
  { re: /plushie|puppy|capybara|seal/i, icon: PawPrint },
  // everything else, by name
  { re: /spare wheel/i, icon: CircleDot },
  { re: /festive tree/i, icon: TreePine },
  { re: /festive lights|whip lights/i, icon: Sparkles },
  { re: /wreath/i, icon: Clover },
  { re: /skull|bull horns/i, icon: Skull },
  { re: /vents/i, icon: Fan },
  { re: /skid plate/i, icon: ShieldCheck },
  { re: /bull bar|tube bumper/i, icon: Shield },
  { re: /ropes|shackles|tow bar/i, icon: Link },
  { re: /blank plate/i, icon: Tag },
  { re: /toilet/i, icon: Toilet },
  { re: /flip flop/i, icon: Footprints },
  { re: /mudflaps/i, icon: RectangleVertical },
  { re: /rock sliders/i, icon: Mountain },
  { re: /side steps/i, icon: Footprints },
  { re: /bush cables/i, icon: Cable },
  { re: /pickaxe|ice picks/i, icon: Pickaxe },
  { re: /axe/i, icon: Axe },
  { re: /bolt cutters/i, icon: Scissors },
  { re: /first aid|mountain rescue/i, icon: BriefcaseMedical },
  { re: /jerry/i, icon: Fuel },
  { re: /machete/i, icon: Sword },
  { re: /wrench|jack/i, icon: Wrench },
  { re: /sledgehammer/i, icon: Hammer },
  { re: /shovel/i, icon: Shovel },
  { re: /traction/i, icon: Columns3 },
  { re: /ladder/i, icon: Rows3 },
  { re: /bike/i, icon: Bike },
  { re: /lantern/i, icon: Lamp },
  { re: /frying pan/i, icon: CookingPot },
  { re: /guitar/i, icon: Guitar },
  { re: /rear wing/i, icon: Wind },
  { re: /grill/i, icon: Flame },
  { re: /canoe|kayak|surfboard/i, icon: Waves },
  { re: /fishing boat/i, icon: Fish },
  { re: /boat/i, icon: Sailboat },
  { re: /tent/i, icon: Tent },
  { re: /camping|expedition gear/i, icon: Backpack },
  { re: /crown/i, icon: Crown },
  { re: /hot dog/i, icon: Sandwich },
  { re: /ice cream/i, icon: IceCreamCone },
  { re: /party/i, icon: PartyPopper },
  { re: /refreshments/i, icon: Coffee },
  { re: /rocket/i, icon: Rocket },
  { re: /ski|snowboard/i, icon: MountainSnow },
  { re: /lights?\b|light covers/i, icon: Lightbulb },
];

/** By the game's CosmeticType slot. */
const SLOT_ICONS: Record<number, IconNode> = {
  1: Shield, 2: Package, 3: Wrench, 4: Shield, 5: Link, 6: Fan, 7: Backpack, 8: Package,
  9: Lightbulb, 10: RectangleVertical, 11: Footprints, 12: RadioTower, 13: Cable, 14: Megaphone,
};

/** One icon per reward group (legend). */
export const GROUP_ICONS: Record<string, IconNode> = {
  vehicle: CarFront, area: MapIcon, cargo: Backpack, body: Shield, lights: Lightbulb, tools: Wrench, fun: RadioTower,
  other: Gift,
};

export function iconFor(r: Reward): IconNode {
  if (r.kind === 'vehicle') return CarFront;
  if (r.kind === 'area') return MapIcon;
  if (r.kind !== 'accessory') return Gift;
  for (const rule of RULES) if ((rule.slot === undefined || rule.slot === r.slotId) && rule.re.test(r.name)) return rule.icon;
  return (r.slotId && SLOT_ICONS[r.slotId]) || Package;
}

/** An inline SVG for HTML (tooltip, legend). */
export function iconElement(icon: IconNode, px: number): SVGElement {
  const el = createElement(icon) as unknown as SVGElement;
  el.setAttribute('width', String(px));
  el.setAttribute('height', String(px));
  el.setAttribute('stroke-width', '2.25');
  el.classList.add('item-icon');
  return el;
}

const paths = new Map<IconNode, Path2D>();

const num = (v: unknown) => Number(v ?? 0);

/** The icon as one Path2D in Lucide's 24×24 box, for stroking on a canvas. */
export function iconPath(icon: IconNode): Path2D {
  let p = paths.get(icon);
  if (p) return p;
  p = new Path2D();
  for (const [tag, a] of icon) {
    const sub = new Path2D();
    switch (tag) {
      case 'path':
        sub.addPath(new Path2D(String(a.d)));
        break;
      case 'circle':
        sub.arc(num(a.cx), num(a.cy), num(a.r), 0, Math.PI * 2);
        break;
      case 'ellipse':
        sub.ellipse(num(a.cx), num(a.cy), num(a.rx), num(a.ry), 0, 0, Math.PI * 2);
        break;
      case 'rect':
        sub.roundRect(num(a.x), num(a.y), num(a.width), num(a.height), num(a.rx));
        break;
      case 'line':
        sub.moveTo(num(a.x1), num(a.y1));
        sub.lineTo(num(a.x2), num(a.y2));
        break;
      case 'polyline':
      case 'polygon': {
        const pts = String(a.points).trim().split(/[\s,]+/).map(Number);
        for (let i = 0; i + 1 < pts.length; i += 2) {
          if (i === 0) sub.moveTo(pts[i], pts[i + 1]);
          else sub.lineTo(pts[i], pts[i + 1]);
        }
        if (tag === 'polygon') sub.closePath();
        break;
      }
    }
    p.addPath(sub);
  }
  paths.set(icon, p);
  return p;
}

/** Stroke an icon into the square (x, y, size) of a canvas. */
export function drawIcon(ctx: CanvasRenderingContext2D, icon: IconNode, x: number, y: number, size: number, color = '#1d1d1d') {
  const k = size / 24;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.25;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(iconPath(icon));
  ctx.restore();
}
