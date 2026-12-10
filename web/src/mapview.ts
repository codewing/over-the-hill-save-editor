import type { Area, Category, Progress } from './types';

export interface Marker {
  itemId: number;
  label: string;
  category: Category | 'Mechanic';
  x: number; // world
  z: number; // world
  progress: Progress;
}

const COLORS: Record<Progress, string> = { 0: '#9aa3ad', 1: '#f2b632', 2: '#4fd17a' };
const GLYPH: Record<Marker['category'], string> = {
  Cabin: '⌂',
  Generic: '•',
  Scenic: '◉',
  Trail: '⚑',
  Recovery: '✚',
  EntryPortal: '⇥',
  ExitPortal: '⇤',
  Mechanic: '🔧',
};

export class MapView {
  private ctx: CanvasRenderingContext2D;
  private area: Area | null = null;
  private image: HTMLImageElement | null = null;
  private fog: HTMLCanvasElement | null = null;
  private markers: Marker[] = [];
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private hover: Marker | null = null;
  dimmed = false;
  onClick: (m: Marker) => void = () => {};

  constructor(private canvas: HTMLCanvasElement, private tooltip: HTMLElement) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.bindInput();
  }

  setArea(area: Area, image: HTMLImageElement) {
    if (this.area?.id !== area.id) {
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
    }
    this.area = area;
    this.image = image;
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
    this.draw();
  }

  setMarkers(markers: Marker[]) {
    this.markers = markers;
    this.draw();
  }

  private resize() {
    const r = this.canvas.parentElement!.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.canvas.style.width = `${r.width}px`;
    this.canvas.style.height = `${r.height}px`;
    this.draw();
  }

  /** Square map rectangle in canvas pixels. */
  private rect() {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const base = Math.min(w, h) * 0.96;
    const size = base * this.zoom;
    return { x: (w - size) / 2 + this.panX, y: (h - size) / 2 + this.panY, size };
  }

  private toScreen(x: number, z: number) {
    const b = this.area!.bounds;
    const r = this.rect();
    return {
      sx: r.x + ((x - b.minX) / (b.maxX - b.minX)) * r.size,
      sy: r.y + ((b.maxZ - z) / (b.maxZ - b.minZ)) * r.size,
    };
  }

  draw() {
    const { ctx, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#111518';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!this.area || !this.image) return;
    const r = this.rect();
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = this.dimmed ? 0.35 : 1;
    ctx.drawImage(this.image, r.x, r.y, r.size, r.size);
    if (this.fog) ctx.drawImage(this.fog, r.x, r.y, r.size, r.size);
    ctx.strokeStyle = '#2b3238';
    ctx.lineWidth = 2;
    ctx.strokeRect(r.x, r.y, r.size, r.size);

    const dpr = window.devicePixelRatio || 1;
    const rad = Math.max(7, Math.min(16, 7 * Math.sqrt(this.zoom))) * dpr;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const m of this.markers) {
      const { sx, sy } = this.toScreen(m.x, m.z);
      const hovered = m === this.hover;
      ctx.beginPath();
      ctx.arc(sx, sy, hovered ? rad * 1.3 : rad, 0, Math.PI * 2);
      ctx.fillStyle = m.progress === 0 ? 'rgba(30,34,38,0.85)' : COLORS[m.progress];
      ctx.fill();
      ctx.lineWidth = 2 * dpr;
      ctx.strokeStyle = m.progress === 0 ? COLORS[0] : '#101315';
      ctx.stroke();
      ctx.fillStyle = m.progress === 0 ? '#d7dde2' : '#101315';
      ctx.font = `${Math.round(rad * 1.15)}px system-ui, sans-serif`;
      ctx.fillText(GLYPH[m.category], sx, sy + dpr * 0.5);
    }
    ctx.globalAlpha = 1;
  }

  private hit(ev: MouseEvent): Marker | null {
    const dpr = window.devicePixelRatio || 1;
    const b = this.canvas.getBoundingClientRect();
    const px = (ev.clientX - b.left) * dpr;
    const py = (ev.clientY - b.top) * dpr;
    let best: Marker | null = null;
    let bestD = 14 * dpr;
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

  private bindInput() {
    const c = this.canvas;
    let drag: { x: number; y: number; px: number; py: number; moved: boolean } | null = null;
    c.addEventListener('mousedown', (e) => {
      drag = { x: e.clientX, y: e.clientY, px: this.panX, py: this.panY, moved: false };
    });
    window.addEventListener('mouseup', (e) => {
      if (drag && !drag.moved && e.target === c && !this.dimmed) {
        const m = this.hit(e);
        if (m) this.onClick(m);
      }
      drag = null;
    });
    c.addEventListener('mousemove', (e) => {
      const dpr = window.devicePixelRatio || 1;
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        if (drag.moved) {
          this.panX = drag.px + dx * dpr;
          this.panY = drag.py + dy * dpr;
          this.draw();
        }
      }
      const m = this.hit(e);
      if (m !== this.hover) {
        this.hover = m;
        this.draw();
      }
      c.style.cursor = m && !this.dimmed ? 'pointer' : drag?.moved ? 'grabbing' : 'grab';
      if (m) {
        const state = ['undiscovered', 'discovered', 'completed'][m.progress];
        this.tooltip.textContent = `${m.label} — ${state}`;
        this.tooltip.style.left = `${e.offsetX + 14}px`;
        this.tooltip.style.top = `${e.offsetY + 14}px`;
        this.tooltip.hidden = false;
      } else {
        this.tooltip.hidden = true;
      }
    });
    c.addEventListener('mouseleave', () => {
      this.tooltip.hidden = true;
    });
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const dpr = window.devicePixelRatio || 1;
        const b = c.getBoundingClientRect();
        const mx = (e.clientX - b.left) * dpr;
        const my = (e.clientY - b.top) * dpr;
        const factor = Math.exp(-e.deltaY * 0.0015);
        const nz = Math.min(8, Math.max(0.5, this.zoom * factor));
        const k = nz / this.zoom;
        // keep the point under the cursor fixed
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
