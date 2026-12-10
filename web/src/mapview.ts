import { describe, groupOf, iconOf, unlockables } from './rewards';
import type { Area, Category, IconSheetInfo, Progress, Reward, VectorData } from './types';

/** The game's item icons, tinted dark once so they can be drawn on the yellow tiles. */
export class IconSheet {
  readonly canvas: HTMLCanvasElement;
  constructor(
    readonly info: IconSheetInfo,
    image: HTMLCanvasElement,
    readonly url: string,
  ) {
    const c = document.createElement('canvas');
    c.width = image.width;
    c.height = image.height;
    const g = c.getContext('2d')!;
    g.drawImage(image, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#1d1d1d';
    g.fillRect(0, 0, c.width, c.height);
    this.canvas = c;
  }

  rect(i: number) {
    const { size, columns } = this.info;
    return { x: (i % columns) * size, y: Math.floor(i / columns) * size, size };
  }

  /** An element showing icon i via a CSS mask, coloured by `color`. */
  element(i: number, px: number, color = '#1d1d1d'): HTMLElement {
    const { size, columns, count } = this.info;
    const rows = Math.ceil(count / columns);
    const k = px / size;
    const r = this.rect(i);
    const el = document.createElement('i');
    el.className = 'item-icon';
    el.style.width = el.style.height = `${px}px`;
    el.style.background = color;
    const mask = `url(${this.url}) ${-r.x * k}px ${-r.y * k}px / ${columns * size * k}px ${rows * size * k}px no-repeat`;
    el.style.setProperty('mask', mask);
    el.style.setProperty('-webkit-mask', mask);
    return el;
  }
}

interface VectorPaths {
  size: number;
  minor: Path2D;
  major: Path2D;
  tracks: Path2D;
}

function toPath(lines: number[][], scale: number): Path2D {
  const p = new Path2D();
  for (const l of lines) {
    let x = 0;
    let y = 0;
    for (let i = 0; i < l.length; i += 2) {
      x += l[i];
      y += l[i + 1];
      if (i === 0) p.moveTo(x / scale, y / scale);
      else p.lineTo(x / scale, y / scale);
    }
  }
  return p;
}

export function buildVectorPaths(v: VectorData): VectorPaths {
  return { size: v.size, minor: toPath(v.contours, v.scale), major: toPath(v.majorContours, v.scale), tracks: toPath(v.tracks, v.scale) };
}

export interface Marker {
  itemId: number;
  title: string;
  category: Category | 'Mechanic';
  x: number; // world
  z: number; // world
  progress: Progress;
  rewards: Reward[];
}

export interface ViewOptions {
  showRewards: boolean;
  hideCollected: boolean;
}

const STATE_RING: Record<Progress, string> = { 0: '#9aa0a6', 1: '#e8a317', 2: '#2fa84f' };
const STATE_LABEL = ['Undiscovered', 'Discovered', 'Completed'];
const CATEGORY_LABEL: Record<Marker['category'], string> = {
  Cabin: 'Cabin',
  Generic: 'Point of interest',
  Scenic: 'Scenic spot',
  Trail: 'Trail',
  Recovery: 'Recovery',
  EntryPortal: 'Entry portal',
  ExitPortal: 'Exit portal',
  Mechanic: 'Mechanic',
};

/** Small monochrome pictograms drawn with canvas paths, centred on 0,0 in a 1×1 box. */
function glyph(ctx: CanvasRenderingContext2D, cat: Marker['category']) {
  ctx.beginPath();
  switch (cat) {
    case 'Cabin':
      ctx.moveTo(-0.42, -0.02); ctx.lineTo(0, -0.4); ctx.lineTo(0.42, -0.02);
      ctx.lineTo(0.3, -0.02); ctx.lineTo(0.3, 0.36); ctx.lineTo(-0.3, 0.36); ctx.lineTo(-0.3, -0.02); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'white';
      ctx.fillRect(-0.09, 0.08, 0.18, 0.28);
      return;
    case 'Generic': // crate
      ctx.rect(-0.32, -0.28, 0.64, 0.56); ctx.fill();
      ctx.strokeStyle = 'white'; ctx.lineWidth = 0.07;
      ctx.beginPath(); ctx.moveTo(-0.32, -0.06); ctx.lineTo(0.32, -0.06); ctx.moveTo(0, -0.28); ctx.lineTo(0, 0.28); ctx.stroke();
      return;
    case 'Scenic': // picture frame with mountain
      ctx.lineWidth = 0.09; ctx.strokeRect(-0.36, -0.28, 0.72, 0.56);
      ctx.beginPath(); ctx.moveTo(-0.3, 0.22); ctx.lineTo(-0.08, -0.06); ctx.lineTo(0.06, 0.1); ctx.lineTo(0.16, 0); ctx.lineTo(0.3, 0.22); ctx.closePath(); ctx.fill();
      return;
    case 'Trail': // flag
      ctx.lineWidth = 0.09; ctx.moveTo(-0.22, 0.4); ctx.lineTo(-0.22, -0.4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-0.22, -0.38); ctx.lineTo(0.34, -0.2); ctx.lineTo(-0.22, -0.02); ctx.closePath(); ctx.fill();
      return;
    case 'Recovery': // hook
      ctx.lineWidth = 0.1; ctx.moveTo(0.1, -0.38); ctx.lineTo(0.1, 0.12); ctx.arc(-0.06, 0.12, 0.16, 0, Math.PI, false); ctx.stroke();
      return;
    case 'EntryPortal':
    case 'ExitPortal': // arrow through gate
      ctx.lineWidth = 0.09; ctx.strokeRect(-0.34, -0.34, 0.68, 0.68);
      ctx.beginPath(); ctx.moveTo(-0.2, 0); ctx.lineTo(0.2, 0); ctx.moveTo(0.04, -0.15); ctx.lineTo(0.2, 0); ctx.lineTo(0.04, 0.15); ctx.stroke();
      return;
    case 'Mechanic': // wrench
      ctx.lineWidth = 0.13; ctx.lineCap = 'round';
      ctx.moveTo(-0.28, 0.28); ctx.lineTo(0.1, -0.1); ctx.stroke();
      ctx.beginPath(); ctx.arc(0.16, -0.16, 0.17, Math.PI * 0.25, Math.PI * 1.85); ctx.lineWidth = 0.1; ctx.stroke();
      ctx.lineCap = 'butt';
      return;
  }
}

export class MapView {
  private ctx: CanvasRenderingContext2D;
  private area: Area | null = null;
  private image: HTMLCanvasElement | null = null;
  private fog: HTMLCanvasElement | null = null;
  private vectors: VectorPaths | null = null;
  icons: IconSheet | null = null;
  private markers: Marker[] = [];
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private hover: Marker | null = null;
  /** terrain layer (image, contours, tracks, fog) rendered for the current zoom; moved around while panning */
  private layer: { canvas: HTMLCanvasElement; zoom: number; version: number; x: number; y: number } | null = null;
  private layerVersion = 0;
  private layerTimer = 0;
  private frame = 0;
  options: ViewOptions = { showRewards: true, hideCollected: false };
  onClick: (m: Marker) => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private tooltip: HTMLElement) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.bindInput();
  }

  setVectors(v: VectorPaths | null) {
    this.vectors = v;
    this.layerVersion++;
    this.draw();
  }

  setArea(area: Area, image: HTMLCanvasElement) {
    if (this.area?.id !== area.id) {
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
    }
    this.area = area;
    this.image = image;
    this.layerVersion++;
    this.hover = null;
    this.tooltip.hidden = true;
    this.draw();
  }

  setFog(rgba: Uint8Array | null, size: number) {
    if (!rgba) {
      this.fog = null;
    } else {
      const c = this.fog ?? document.createElement('canvas');
      c.width = size;
      c.height = size;
      c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba), size, size), 0, 0);
      this.fog = c;
    }
    this.layerVersion++;
    this.draw();
  }

  setMarkers(markers: Marker[]) {
    this.markers = markers;
    if (this.hover) this.hover = markers.find((m) => m.itemId === this.hover!.itemId) ?? null;
    // keep an open tooltip in step with the new state (e.g. right after clicking the marker)
    if (this.hover && !this.tooltip.hidden) this.showTooltip(this.hover, this.tipAt);
    else this.tooltip.hidden = true;
    this.draw();
  }

  private get dpr() {
    return window.devicePixelRatio || 1;
  }

  private resize() {
    const r = this.canvas.parentElement!.getBoundingClientRect();
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    this.canvas.style.width = `${r.width}px`;
    this.canvas.style.height = `${r.height}px`;
    this.layerVersion++;
    this.render(); // right away, so the canvas never shows up blank after a resize
  }

  /** Square map rectangle in canvas pixels (inside the labelled frame). */
  private rect() {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const frame = 26 * this.dpr;
    const base = Math.min(w, h) - frame * 2 - 8 * this.dpr;
    const size = base * this.zoom;
    return { x: (w - size) / 2 + this.panX, y: (h - size) / 2 + this.panY, size, frame };
  }

  private toScreen(x: number, z: number) {
    const b = this.area!.bounds;
    const r = this.rect();
    return {
      sx: r.x + ((x - b.minX) / (b.maxX - b.minX)) * r.size,
      sy: r.y + ((b.maxZ - z) / (b.maxZ - b.minZ)) * r.size,
    };
  }

  private visibleRewards(m: Marker): Reward[] {
    if (!this.options.showRewards) return [];
    if (this.options.hideCollected && m.progress === 2) return [];
    return unlockables(m.rewards);
  }

  /** Request a redraw; several requests within one frame are drawn once. */
  draw() {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.render());
  }

  /**
   * Draw the terrain layer for the current zoom into an offscreen canvas that covers the
   * visible part of the map plus a margin, so panning only has to copy it.
   */
  private buildLayer(r: { x: number; y: number; size: number }) {
    const { canvas } = this;
    const mx = canvas.width * 0.25;
    const my = canvas.height * 0.25;
    // cached region, in pixels relative to the map's top-left corner
    const x0 = Math.floor(Math.max(0, -r.x - mx));
    const y0 = Math.floor(Math.max(0, -r.y - my));
    const x1 = Math.ceil(Math.min(r.size, canvas.width - r.x + mx));
    const y1 = Math.ceil(Math.min(r.size, canvas.height - r.y + my));
    const c = this.layer?.canvas ?? document.createElement('canvas');
    c.width = Math.max(1, x1 - x0);
    c.height = Math.max(1, y1 - y0);
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = true;
    const local = { x: -x0, y: -y0, size: r.size };
    g.drawImage(this.image!, local.x, local.y, r.size, r.size);
    this.drawVectors(g, local);
    if (this.fog) g.drawImage(this.fog, local.x, local.y, r.size, r.size);
    this.layer = { canvas: c, zoom: this.zoom, version: this.layerVersion, x: x0, y: y0 };
  }

  private drawLayer(r: { x: number; y: number; size: number }) {
    const { ctx, canvas } = this;
    let L = this.layer;
    const stretch = L ? this.zoom / L.zoom : 1;
    if (!L || L.version !== this.layerVersion || stretch > 1.25 || stretch < 0.8) {
      this.buildLayer(r);
      L = this.layer!;
    } else if (L.zoom !== this.zoom) {
      // zooming: stretch the cached layer now, render it sharp once the wheel stops
      clearTimeout(this.layerTimer);
      this.layerTimer = window.setTimeout(() => {
        this.layerVersion++;
        this.draw();
      }, 120);
      const k = this.zoom / L.zoom;
      ctx.drawImage(L.canvas, r.x + L.x * k, r.y + L.y * k, L.canvas.width * k, L.canvas.height * k);
      return;
    } else {
      // panned outside the cached region (only where the map actually is)?
      const vx0 = Math.max(0, -r.x);
      const vy0 = Math.max(0, -r.y);
      const vx1 = Math.min(r.size, canvas.width - r.x);
      const vy1 = Math.min(r.size, canvas.height - r.y);
      if (vx0 < L.x || vy0 < L.y || vx1 > L.x + L.canvas.width || vy1 > L.y + L.canvas.height) {
        this.buildLayer(r);
        L = this.layer!;
      }
    }
    ctx.drawImage(L.canvas, Math.round(r.x + L.x), Math.round(r.y + L.y));
  }

  private render() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const { ctx, canvas, dpr } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#e9e4d6';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!this.area || !this.image) return;
    const r = this.rect();

    this.drawLayer(r);

    // grid: 8 × 8 cells, crosses at the intersections, like the in-game map
    const cells = 8;
    const step = r.size / cells;
    ctx.strokeStyle = 'rgba(60,60,60,0.55)';
    ctx.lineWidth = 1.2 * dpr;
    const arm = 6 * dpr;
    for (let i = 1; i < cells; i++) {
      for (let j = 1; j < cells; j++) {
        const x = r.x + i * step;
        const y = r.y + j * step;
        ctx.beginPath();
        ctx.moveTo(x - arm, y); ctx.lineTo(x + arm, y);
        ctx.moveTo(x, y - arm); ctx.lineTo(x, y + arm);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = '#3d3a35';
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeRect(r.x, r.y, r.size, r.size);

    this.drawMarkers(r.size);
    this.drawFrame(r, step);
  }

  /** Contours and tracks as real paths, so they stay crisp at any zoom. */
  private drawVectors(ctx: CanvasRenderingContext2D, r: { x: number; y: number; size: number }) {
    const v = this.vectors;
    if (!v) return;
    const { dpr } = this;
    const k = r.size / v.size; // screen px per map px
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.scale(k, k);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // minor contours fade out when zoomed far out, so they don't turn into a grey wash
    const minorAlpha = Math.min(0.26, 0.1 + 0.08 * this.zoom);
    ctx.strokeStyle = `rgba(105, 96, 78, ${minorAlpha})`;
    ctx.lineWidth = (0.7 * dpr) / k;
    ctx.stroke(v.minor);
    ctx.strokeStyle = 'rgba(105, 96, 78, 0.45)';
    ctx.lineWidth = (1.1 * dpr) / k;
    ctx.stroke(v.major);
    ctx.strokeStyle = '#262626';
    ctx.lineWidth = (3 * dpr) / k;
    ctx.lineCap = 'butt';
    ctx.setLineDash([(7 * dpr) / k, (4.5 * dpr) / k]);
    ctx.stroke(v.tracks);
    ctx.restore();
  }

  private drawFrame(r: { x: number; y: number; size: number; frame: number }, step: number) {
    const { ctx, canvas, dpr } = this;
    const f = r.frame;
    // the labelled band hugs the map, but never leaves the canvas when zoomed in
    const x0 = Math.max(0, r.x - f);
    const y0 = Math.max(0, r.y - f);
    const x1 = Math.min(canvas.width, r.x + r.size + f);
    const y1 = Math.min(canvas.height, r.y + r.size + f);
    ctx.fillStyle = '#e9e4d6';
    ctx.fillRect(0, 0, canvas.width, y0);
    ctx.fillRect(0, y1, canvas.width, canvas.height - y1);
    ctx.fillRect(0, y0, x0, y1 - y0);
    ctx.fillRect(x1, y0, canvas.width - x1, y1 - y0);
    ctx.fillStyle = '#f3eee1';
    ctx.fillRect(x0, y0, x1 - x0, f);
    ctx.fillRect(x0, y1 - f, x1 - x0, f);
    ctx.fillRect(x0, y0, f, y1 - y0);
    ctx.fillRect(x1 - f, y0, f, y1 - y0);
    ctx.strokeStyle = '#3d3a35';
    ctx.lineWidth = 1.2 * dpr;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
    ctx.strokeRect(x0 + f, y0 + f, x1 - x0 - 2 * f, y1 - y0 - 2 * f);
    ctx.fillStyle = '#3d3a35';
    ctx.font = `${12 * dpr}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) {
      const cx = r.x + (i + 0.5) * step;
      const cy = r.y + (i + 0.5) * step;
      if (cx > x0 + f && cx < x1 - f) {
        const letter = String.fromCharCode(65 + i);
        ctx.fillText(letter, cx, y0 + f / 2);
        ctx.fillText(letter, cx, y1 - f / 2);
      }
      if (cy > y0 + f && cy < y1 - f) {
        ctx.fillText(String(i + 1), x0 + f / 2, cy);
        ctx.fillText(String(i + 1), x1 - f / 2, cy);
      }
    }
  }

  private markerRadius(size: number) {
    return Math.max(9 * this.dpr, Math.min(18 * this.dpr, size / 110));
  }

  private drawMarkers(size: number) {
    const { ctx, dpr } = this;
    const rad = this.markerRadius(size);
    const tile = rad * 1.7;
    // reward tiles first, so markers sit on top
    for (const m of this.markers) {
      const rewards = this.visibleRewards(m);
      if (!rewards.length) continue;
      const { sx, sy } = this.toScreen(m.x, m.z);
      ctx.globalAlpha = m.progress === 2 ? 0.45 : 1;
      rewards.forEach((rw, i) => {
        const x = sx + rad + 3 * dpr + i * (tile + 3 * dpr);
        const y = sy - tile / 2;
        ctx.fillStyle = '#f6d44c';
        ctx.strokeStyle = groupOf(rw).color;
        ctx.lineWidth = 3 * dpr;
        ctx.beginPath();
        ctx.roundRect(x, y, tile, tile, 3 * dpr);
        ctx.fill();
        ctx.stroke();
        if (this.icons && rw.icon !== undefined) {
          const ir = this.icons.rect(rw.icon);
          const pad = tile * 0.1;
          ctx.drawImage(this.icons.canvas, ir.x, ir.y, ir.size, ir.size, x + pad, y + pad, tile - 2 * pad, tile - 2 * pad);
        } else {
          ctx.font = `${tile * 0.62}px system-ui, 'Noto Color Emoji', sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#1d1d1d';
          ctx.fillText(iconOf(rw), x + tile / 2, y + tile / 2 + dpr);
        }
      });
      ctx.globalAlpha = 1;
    }
    for (const m of this.markers) {
      const { sx, sy } = this.toScreen(m.x, m.z);
      const r = m === this.hover ? rad * 1.2 : rad;
      ctx.globalAlpha = m.progress === 0 ? 0.8 : 1;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = 'white';
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = 4 * dpr;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 3 * dpr;
      ctx.strokeStyle = STATE_RING[m.progress];
      ctx.stroke();
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(r * 1.25, r * 1.25);
      ctx.fillStyle = ctx.strokeStyle = m.progress === 0 ? '#8a8f94' : '#1f1f1f';
      glyph(ctx, m.category);
      ctx.restore();
      if (m.progress === 2) {
        // check badge
        const bx = sx + r * 0.75;
        const by = sy + r * 0.75;
        ctx.beginPath();
        ctx.arc(bx, by, r * 0.45, 0, Math.PI * 2);
        ctx.fillStyle = STATE_RING[2];
        ctx.fill();
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 1.8 * dpr;
        ctx.beginPath();
        ctx.moveTo(bx - r * 0.22, by);
        ctx.lineTo(bx - r * 0.05, by + r * 0.17);
        ctx.lineTo(bx + r * 0.24, by - r * 0.17);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  private hit(ev: MouseEvent): Marker | null {
    const b = this.canvas.getBoundingClientRect();
    const px = (ev.clientX - b.left) * this.dpr;
    const py = (ev.clientY - b.top) * this.dpr;
    let best: Marker | null = null;
    let bestD = this.markerRadius(this.rect().size) * 1.4;
    for (const m of this.markers) {
      const { sx, sy } = this.toScreen(m.x, m.z);
      const d = Math.hypot(sx - px, sy - py);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  /** where the mouse was when the tooltip was last placed */
  private tipAt = { offsetX: 0, offsetY: 0 };

  private showTooltip(m: Marker, e: { offsetX: number; offsetY: number }) {
    this.tipAt = { offsetX: e.offsetX, offsetY: e.offsetY };
    const t = this.tooltip;
    t.replaceChildren();
    const h = document.createElement('strong');
    h.textContent = m.title;
    const sub = document.createElement('div');
    sub.className = 'tt-sub';
    sub.textContent = `${CATEGORY_LABEL[m.category]} · ${STATE_LABEL[m.progress]}`;
    t.append(h, sub);
    const rewards = m.rewards.filter((r) => !r.repeat);
    const repeat = m.rewards.filter((r) => r.repeat);
    if (rewards.length) {
      const ul = document.createElement('ul');
      for (const r of rewards) {
        const li = document.createElement('li');
        const color = r.kind === 'money' ? '#c9a227' : groupOf(r).color;
        let mark: HTMLElement;
        if (this.icons && r.icon !== undefined) {
          mark = document.createElement('span');
          mark.className = 'tt-tile';
          mark.style.borderColor = color;
          mark.append(this.icons.element(r.icon, 18));
        } else {
          mark = document.createElement('i');
          mark.style.background = color;
        }
        li.append(mark, document.createTextNode(describe(r) + (r.hidden ? ' (bonus)' : '')));
        ul.append(li);
      }
      t.append(ul);
    }
    if (repeat.length) {
      const p = document.createElement('div');
      p.className = 'tt-sub';
      p.textContent = `Every run: ${repeat.map(describe).join(', ')}`;
      t.append(p);
    }
    const wrap = this.canvas.parentElement!.getBoundingClientRect();
    t.hidden = false;
    const x = Math.min(e.offsetX + 16, wrap.width - t.offsetWidth - 8);
    const y = Math.min(e.offsetY + 16, wrap.height - t.offsetHeight - 8);
    t.style.left = `${x}px`;
    t.style.top = `${y}px`;
  }

  private bindInput() {
    const c = this.canvas;
    let drag: { x: number; y: number; px: number; py: number; moved: boolean } | null = null;
    c.addEventListener('mousedown', (e) => {
      drag = { x: e.clientX, y: e.clientY, px: this.panX, py: this.panY, moved: false };
    });
    window.addEventListener('mouseup', (e) => {
      if (drag && !drag.moved && e.target === c) {
        const m = this.hit(e);
        if (m) this.onClick(m);
      }
      drag = null;
    });
    c.addEventListener('mousemove', (e) => {
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        if (drag.moved) {
          this.panX = drag.px + dx * this.dpr;
          this.panY = drag.py + dy * this.dpr;
          this.draw();
        }
      }
      const m = this.hit(e);
      if (m !== this.hover) {
        this.hover = m;
        this.draw();
      }
      c.style.cursor = m ? 'pointer' : drag?.moved ? 'grabbing' : 'grab';
      if (m) this.showTooltip(m, e);
      else this.tooltip.hidden = true;
    });
    c.addEventListener('mouseleave', () => {
      this.tooltip.hidden = true;
    });
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const b = c.getBoundingClientRect();
        const mx = (e.clientX - b.left) * this.dpr;
        const my = (e.clientY - b.top) * this.dpr;
        const nz = Math.min(10, Math.max(0.6, this.zoom * Math.exp(-e.deltaY * 0.0015)));
        const k = nz / this.zoom;
        const cx = c.width / 2 + this.panX;
        const cy = c.height / 2 + this.panY;
        this.panX += (mx - cx) * (1 - k);
        this.panY += (my - cy) * (1 - k);
        this.zoom = nz;
        this.draw();
      },
      { passive: false },
    );
    c.addEventListener('dblclick', () => {
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
      this.draw();
    });
  }
}
