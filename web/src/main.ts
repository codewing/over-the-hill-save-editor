import './style.css';
import init, { applyPlan, blankFog, decodeFog, encodeFog, fogToRgba, stampFog, summarizeSave, Zip } from './pkg/otu_core.js';
import { iconElement, GROUP_ICONS } from './icons';
import { buildVectorPaths, MapView, type Marker } from './mapview';
import { GROUPS, lighten } from './rewards';
import { loadTexture } from './texture';
import { canWriteFolders, download, fromFileList, pickFolder, writeToFolder, type LoadedSave } from './saveio';
import { CATEGORY_LABELS, type Area, type Category, type MapsData, type Plan, type Progress, type SaveSummary, type VectorData } from './types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

interface State {
  data: MapsData;
  areas: Area[];
  current: Area;
  loaded: LoadedSave | null;
  summary: SaveSummary | null;
  /** original progress from the save, by item id */
  origProgress: Map<number, Progress>;
  progress: Map<number, Progress>;
  origUnlocked: Map<number, boolean>;
  /** decoded original fog per area asset (only for files that exist) */
  origFog: Map<string, Float32Array>;
  resetFog: Set<string>;
  /** maps the user explicitly locked: progress removed, fog file deleted */
  wiped: Set<string>;
  reveal: boolean;
  radius: number;
  showFog: boolean;
  showRewards: boolean;
  hideCollected: boolean;
  /** Pebbles: as in the save, and as edited (null when the save has none / no save) */
  origMoney: number | null;
  money: number | null;
  /** vehicles to take away on export (owned without their trail done; opt-in) */
  removeVehicles: Set<number>;
}

let S: State;
let view: MapView;
const images = new Map<string, Promise<HTMLCanvasElement>>();
const vectorCache = new Map<string, Promise<ReturnType<typeof buildVectorPaths> | null>>();

function loadVectors(a: Area) {
  if (!a.vectors) return Promise.resolve(null);
  let p = vectorCache.get(a.vectors);
  if (!p) {
    p = fetch(`data/${a.vectors}`)
      .then((r) => (r.ok ? (r.json() as Promise<VectorData>) : null))
      .then((v) => (v ? buildVectorPaths(v) : null))
      .catch(() => null);
    vectorCache.set(a.vectors, p);
  }
  return p;
}

function loadImage(src: string): Promise<HTMLCanvasElement> {
  let p = images.get(src);
  if (!p) {
    p = loadTexture(`data/${src}`);
    p.catch(() => images.delete(src));
    images.set(src, p);
  }
  return p;
}

const prog = (id: number): Progress => S.progress.get(id) ?? 0;
/** The point (a previous map's exit portal) whose reward unlocks an area, by area asset. */
let unlockers = new Map<string, { area: Area; poi: Area['pois'][number] }>();

function findUnlockers(areas: Area[]) {
  unlockers = new Map();
  for (const area of areas)
    for (const poi of area.pois)
      for (const rw of poi.rewards) if (rw.kind === 'area' && rw.asset) unlockers.set(rw.asset, { area, poi });
}

/** A map is unlocked once the portal leading to it is completed; the first map of a region always is. */
function isUnlocked(a: Area) {
  if (!S.loaded) return false;
  const src = unlockers.get(a.asset);
  return !src || prog(src.poi.itemId) === 2;
}

async function jumpTo(area: Area, itemId: number) {
  if (S.current !== area) await selectArea(area);
  view.focus(itemId);
}

function areaStats(a: Area) {
  let done = 0;
  let seen = 0;
  for (const p of a.pois) {
    const v = prog(p.itemId);
    if (v === 2) done++;
    if (v >= 1) seen++;
  }
  return { done, seen, total: a.pois.length };
}

// ---------- fog ----------

/** reveal radii (m) around a car driving a route: clear inside, fading out to the outer radius */
const ROUTE_REVEAL: [number, number] = [110, 200];

function fogFor(a: Area): Float32Array {
  const res = S.data.fogResolution;
  const fresh = S.resetFog.has(a.asset) || S.wiped.has(a.asset);
  const base = fresh ? blankFog() : S.origFog.get(a.asset) ?? blankFog();
  if (!S.reveal) return base;
  const b = a.bounds;
  const cellM = (b.maxX - b.minX) / res;
  const pts: number[] = [];
  // the game's own reveal radii (metres): fully clear inside `inner`, fading out until `outer`
  const add = (x: number, z: number, reveal: [number, number] = [250, 400]) =>
    pts.push(
      ((x - b.minX) / (b.maxX - b.minX)) * res,
      ((z - b.minZ) / (b.maxZ - b.minZ)) * res,
      (reveal[0] / cellM) * S.radius,
      ((reveal[1] - reveal[0]) / cellM) * S.radius,
    );
  for (const p of a.pois) if (prog(p.itemId) >= 1) add(p.x, p.z, p.reveal);
  // a completed trail or recovery means the car drove past every checkpoint:
  // reveal along the whole route, sampled every ~25 m with the car's view radius
  for (const p of a.pois) {
    if (!p.route || prog(p.itemId) < 2) continue;
    for (let i = 1; i < p.route.length; i++) {
      const [x0, z0] = p.route[i - 1];
      const [x1, z1] = p.route[i];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 25));
      for (let j = 0; j <= n; j++) add(x0 + ((x1 - x0) * j) / n, z0 + ((z1 - z0) * j) / n, ROUTE_REVEAL);
    }
  }
  if (a.mechanic && prog(a.mechanic.itemId) >= 1) add(a.mechanic.x, a.mechanic.z);
  return stampFog(base, new Float32Array(pts));
}

// ---------- rendering ----------

function renderAreaList() {
  const el = $('area-list');
  el.innerHTML = '';
  for (const r of S.data.regions) {
    const h = document.createElement('h3');
    h.textContent = r.name;
    el.append(h);
    for (const a of r.areas) {
      const st = areaStats(a);
      const b = document.createElement('button');
      b.className = 'area-btn' + (a === S.current ? ' active' : '');
      const lock = S.loaded && !isUnlocked(a) ? ' 🔒' : '';
      const label = document.createElement('span');
      label.textContent = `${a.id} · ${a.name}${lock}`;
      const count = document.createElement('small');
      count.textContent = `${st.done}/${st.total}`;
      b.append(label, count);
      b.onclick = () => selectArea(a);
      el.append(b);
    }
  }
}

function stateButtons(onSet: (p: Progress) => void, current: Progress | 'mixed', disabled: boolean) {
  const wrap = document.createElement('div');
  wrap.className = 'seg';
  (['Undiscovered', 'Discovered', 'Completed'] as const).forEach((label, i) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.className = `s${i}` + (current === i ? ' on' : '');
    b.disabled = disabled;
    b.onclick = () => onSet(i as Progress);
    wrap.append(b);
  });
  return wrap;
}

function renderAreaPanel() {
  const a = S.current;
  const el = $('area-panel');
  el.innerHTML = '';
  const h = document.createElement('h2');
  h.textContent = `${a.id} · ${a.name}`;
  el.append(h);

  const src = unlockers.get(a.asset);
  const how = document.createElement('p');
  how.className = 'unlock-by';
  if (!src) {
    how.textContent = 'First map of its region: always unlocked.';
  } else {
    const st = prog(src.poi.itemId);
    how.append(document.createTextNode(S.loaded ? (st === 2 ? 'Unlocked by ' : 'Locked: complete ') : 'Unlocked by '));
    const link = document.createElement('button');
    link.className = 'link';
    link.innerHTML = `<i class="dot s${st}"></i> `;
    link.append(`${src.poi.title} (${src.area.name})`);
    link.title = 'Show it on the map';
    link.onclick = () => void jumpTo(src.area, src.poi.itemId);
    how.append(link);
    if (S.loaded && st !== 2) how.append(document.createTextNode(' to unlock it.'));
  }
  el.append(how);

  if (S.loaded) {
    const lock = document.createElement('button');
    lock.className = 'danger';
    const what = src ? 'Lock map & wipe its progress' : 'Wipe its progress';
    lock.textContent = S.wiped.has(a.asset) ? 'Map will be wiped on save' : `${what}…`;
    lock.disabled = S.wiped.has(a.asset);
    lock.onclick = () => {
      const msg = src
        ? `Remove all progress and the explored fog for ${a.name}, and lock it? This also marks "${src.poi.title}" on ${src.area.name} as not completed.`
        : `Remove all progress and the explored fog for ${a.name}? It stays unlocked, being the first map of its region.`;
      if (!confirm(msg)) return;
      for (const p of a.pois) S.progress.set(p.itemId, 0);
      if (a.mechanic) S.progress.set(a.mechanic.itemId, 0);
      if (src) S.progress.set(src.poi.itemId, 0);
      S.wiped.add(a.asset);
      refresh();
    };
    el.append(lock);
  }
  const disabled = false;

  const cats = new Map<Category, number[]>();
  for (const p of a.pois) {
    if (!cats.has(p.category)) cats.set(p.category, []);
    cats.get(p.category)!.push(p.itemId);
  }
  const rows: [string, number[]][] = [['Everything on this map', a.pois.map((p) => p.itemId)]];
  for (const [c, ids] of cats) rows.push([CATEGORY_LABELS[c], ids]);
  if (a.mechanic) rows.push(['Mechanic', [a.mechanic.itemId]]);

  for (const [label, ids] of rows) {
    const vals = ids.map(prog);
    const done = vals.filter((v) => v === 2).length;
    const same = vals.every((v) => v === vals[0]) ? vals[0] : 'mixed';
    const row = document.createElement('div');
    row.className = 'cat-row';
    const t = document.createElement('div');
    t.className = 'cat-title';
    t.innerHTML = `<span>${label}</span><small>${done}/${ids.length} done</small>`;
    row.append(
      t,
      stateButtons(
        (p) => {
          for (const id of ids) S.progress.set(id, p);
          refresh();
        },
        same,
        disabled,
      ),
    );
    el.append(row);
  }
  ($('fog-reset') as HTMLInputElement).checked = S.resetFog.has(a.asset);
}

function markers(a: Area): Marker[] {
  const ms: Marker[] = a.pois.map((p) => ({
    itemId: p.itemId,
    title: p.title || p.name.replace(/^R\dA\d_/, ''),
    category: p.category,
    x: p.x,
    z: p.z,
    progress: prog(p.itemId),
    rewards: p.rewards,
  }));
  if (a.mechanic) {
    const m = a.mechanic;
    ms.push({ itemId: m.itemId, title: `${m.title || 'Mechanic'} (mechanic)`, category: 'Mechanic', x: m.x, z: m.z, progress: prog(m.itemId), rewards: [] });
  }
  return ms;
}

function renderMap() {
  const a = S.current;
  view.options = { showRewards: S.showRewards, hideCollected: S.hideCollected };
  view.setMarkers(markers(a));
  view.setFog(S.showFog ? fogToRgba(fogFor(a)) : null, S.data.fogResolution);
  const banner = $('map-banner');
  if (!S.loaded) {
    banner.textContent = 'Preview mode: import your save to load your progress and export changes.';
    banner.hidden = false;
  } else if (S.wiped.has(a.asset)) {
    banner.textContent = 'This map\'s progress will be removed when you save.';
    banner.hidden = false;
  } else if (!isUnlocked(a)) {
    const src = unlockers.get(a.asset)!;
    banner.textContent = `Locked until "${src.poi.title}" on ${src.area.name} is completed.`;
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
}

interface VehicleSource {
  area: Area;
  poi: Area['pois'][number];
  name: string;
  itemId?: number;
}

function vehicleSources(): VehicleSource[] {
  const out: VehicleSource[] = [];
  for (const area of S.areas)
    for (const poi of area.pois)
      for (const rw of poi.rewards)
        if (rw.kind === 'vehicle' && !rw.hidden) out.push({ area, poi, name: rw.name, itemId: rw.itemId });
  return out;
}

/**
 * What happens to a trail's vehicle on export. A completed trail gives its vehicle (added if
 * missing); a vehicle the save owns without its trail done stays, unless its removal was asked for.
 */
type VehicleStatus = 'owned' | 'add' | 'extra' | 'remove' | 'missing';

function vehicleStatus(v: VehicleSource): VehicleStatus {
  const had = v.itemId !== undefined && S.summary?.vehicles[v.itemId] !== undefined;
  if (prog(v.poi.itemId) === 2) return had ? 'owned' : 'add';
  if (!had) return 'missing';
  return S.removeVehicles.has(v.itemId!) ? 'remove' : 'extra';
}

const VEHICLE_LABELS: Record<VehicleStatus, string> = {
  owned: 'owned',
  add: 'added on export',
  extra: 'owned, trail not done',
  remove: 'removed on export',
  missing: 'not owned',
};

/** Vehicles owned without their trail done that can be taken away (not the one in use). */
function removableExtras() {
  return vehicleSources().filter((v) => {
    const st = vehicleStatus(v);
    return (st === 'extra' || st === 'remove') && !S.summary!.vehicles[v.itemId!].inUse;
  });
}

function renderVehicles() {
  const list = $('vehicle-list');
  list.innerHTML = '';
  const all = vehicleSources();
  const done = all.filter((v) => prog(v.poi.itemId) === 2).length;
  const owned = all.filter((v) => ['owned', 'add', 'extra'].includes(vehicleStatus(v))).length;
  $('vehicles-count').textContent = S.loaded ? `${done}/${all.length} trails done · ${owned} owned` : `${all.length}`;
  let lastArea: Area | null = null;
  for (const v of all) {
    if (v.area !== lastArea) {
      lastArea = v.area;
      const h = document.createElement('h3');
      h.textContent = v.area.name;
      list.append(h);
    }
    const b = document.createElement('button');
    b.className = 'vehicle-btn' + (v.area === S.current ? ' here' : '');
    const dot = document.createElement('i');
    dot.className = `dot s${prog(v.poi.itemId)}`;
    const name = document.createElement('span');
    name.className = 'v-name';
    name.textContent = v.name;
    const trail = document.createElement('small');
    trail.textContent = v.poi.title || v.poi.name;
    b.append(dot, name, trail);
    if (S.loaded) {
      const st = vehicleStatus(v);
      const own = document.createElement('small');
      own.className = `owned ${st}`;
      own.textContent = VEHICLE_LABELS[st];
      b.append(own);
    }
    b.title = `${v.name}: reward for ${v.poi.title} (${v.area.name}). Click to show it on the map.`;
    b.onclick = () => void jumpTo(v.area, v.poi.itemId);
    list.append(b);
  }

  const actions = $('vehicle-actions');
  actions.innerHTML = '';
  if (!S.loaded) return;
  const extras = removableExtras();
  const pending = extras.filter((v) => vehicleStatus(v) === 'remove');
  if (pending.length) {
    const keep = document.createElement('button');
    keep.textContent = `Keep the ${pending.length} vehicle${pending.length === 1 ? '' : 's'} after all`;
    keep.onclick = () => {
      S.removeVehicles.clear();
      refresh();
    };
    actions.append(keep);
  } else if (extras.length) {
    const rm = document.createElement('button');
    rm.className = 'danger';
    rm.textContent = `Remove ${extras.length} vehicle${extras.length === 1 ? '' : 's'} whose trail isn't done…`;
    rm.onclick = () => {
      const lines = extras.map((v) => {
        const km = S.summary!.vehicles[v.itemId!].metersTravelled / 1000;
        return `• ${v.name}${km > 0 ? ` (driven ${km.toLocaleString(undefined, { maximumFractionDigits: 1 })} km)` : ''}`;
      });
      const msg =
        `Remove these vehicles from your save on export? Their mileage, tools and paint go with them.\n\n${lines.join('\n')}\n\n` +
        'Completing a trail later gives its vehicle back (fresh).';
      if (!confirm(msg)) return;
      for (const v of extras) S.removeVehicles.add(v.itemId!);
      refresh();
    };
    actions.append(rm);
  }
}

function renderProfile() {
  $('profile-panel').hidden = !S.loaded || S.origMoney === null;
  const input = $('money') as HTMLInputElement;
  if (document.activeElement !== input) input.value = String(S.money ?? '');
}

function renderExportButton() {
  const b = $('export') as HTMLButtonElement;
  if (!S.loaded) {
    b.disabled = true;
    b.textContent = 'Export save';
    b.title = 'Import a save first';
    return;
  }
  const n = buildOutput().changes;
  b.disabled = n === 0;
  b.textContent = n ? `Export save (${n} change${n === 1 ? '' : 's'})` : 'Export save';
  b.title = n ? 'Download the changed save as a .zip' : 'No changes yet';
}

function refresh() {
  renderAreaList();
  renderAreaPanel();
  renderMap();
  renderVehicles();
  renderProfile();
  renderExportButton();
}

async function selectArea(a: Area) {
  S.current = a;
  const [img, vec] = await Promise.all([loadImage(a.image), loadVectors(a)]);
  if (S.current !== a) return; // another map was picked meanwhile
  view.setVectors(vec);
  view.setArea(a, img);
  refresh();
}

// ---------- output ----------

function fogDiffers(a: Float32Array, b: Float32Array) {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-6) return true;
  return false;
}

function buildOutput() {
  const plan: Plan = { areas: [], items: [] };
  const files = new Map<string, Uint8Array | string | null>();
  let changes = 0;
  const loaded = S.loaded!;

  for (const a of S.areas) {
    const unlocked = isUnlocked(a);
    const wasUnlocked = S.origUnlocked.get(a.itemId) ?? false;
    let touched = false;
    for (const p of a.pois) {
      const want = prog(p.itemId);
      const was = S.origProgress.get(p.itemId) ?? 0;
      if (want !== was) {
        plan.items.push({ itemId: p.itemId, kind: p.kind, progress: want });
        touched = true;
        changes++;
      }
    }
    if (a.mechanic) {
      const id = a.mechanic.itemId;
      const want = prog(id);
      if (want !== (S.origProgress.get(id) ?? 0)) {
        plan.items.push({ itemId: id, kind: 'poi', progress: want });
        touched = true;
        changes++;
      }
    }
    if (unlocked) {
      const st = areaStats(a);
      if (touched || !wasUnlocked) {
        plan.areas.push({ itemId: a.itemId, unlocked: true, completionRate: st.total ? st.done / st.total : 0 });
      }
    } else if (wasUnlocked) {
      plan.areas.push({ itemId: a.itemId, unlocked: false });
    }
    if (unlocked !== wasUnlocked) changes++;

    // fog
    const path = `FogOfWar/${loaded.profile}_${a.asset}.fow`;
    const orig = S.origFog.get(a.asset);
    const next = fogFor(a);
    const hasReveal = next.some((v) => v < 0.999);
    if (S.wiped.has(a.asset) && !hasReveal) {
      if (orig) {
        files.set(path, null);
        changes++;
      }
    } else if (orig ? fogDiffers(orig, next) : hasReveal) {
      files.set(path, encodeFog(next));
      changes++;
    }
  }
  if (S.data.moneyItemId !== undefined && S.money !== null && S.money !== S.origMoney) {
    plan.counts = [{ itemId: S.data.moneyItemId, count: S.money }];
    changes++;
  }
  if (S.summary) {
    const owned = S.summary.owned;
    // a vehicle the tool adds gets the parts the save owns, like every vehicle in it has them
    const ownedParts = (S.data.cosmeticItemIds ?? []).filter((id) => owned[id] !== undefined);
    const vehicles: NonNullable<Plan['vehicles']> = [];
    for (const v of vehicleSources()) {
      const st = vehicleStatus(v);
      if (st === 'add')
        vehicles.push({
          itemId: v.itemId!,
          owned: true,
          toolsetIds: S.data.winchItemId ? [S.data.winchItemId] : [],
          partIds: ownedParts,
        });
      else if (st === 'remove') vehicles.push({ itemId: v.itemId!, owned: false });
    }
    if (vehicles.length) {
      plan.vehicles = vehicles;
      changes += vehicles.length;
    }
    // completed points give their parts (the game does this when you do them)
    const parts = new Set<number>();
    for (const a of S.areas)
      for (const p of a.pois) {
        if (prog(p.itemId) !== 2) continue;
        for (const rw of p.rewards) if (rw.kind === 'accessory' && rw.itemId !== undefined && owned[rw.itemId] === undefined) parts.add(rw.itemId);
      }
    if (parts.size) {
      plan.addParts = [...parts];
      changes += parts.size;
    }
  }
  // keep the game from starting in a map that is locked or was just wiped
  const last = S.summary?.lastArea ?? null;
  const lastArea = S.areas.find((a) => a.itemId === last);
  if (lastArea && (S.wiped.has(lastArea.asset) || !isUnlocked(lastArea))) {
    const first = S.areas.find((a) => isUnlocked(a) && !S.wiped.has(a.asset));
    if (first) plan.lastArea = first.itemId;
  }

  if (plan.items.length || plan.areas.length || plan.counts || plan.vehicles || plan.addParts || plan.lastArea !== undefined) {
    const text = applyPlan(loaded.saveText, JSON.stringify(plan));
    files.set(`${loaded.profile}.json`, text);
    files.set(`${loaded.profile}.json.bak`, text);
  }
  return { files, changes };
}

/** Download the changed files as a zip right away, then show how to install it. */
function exportZip() {
  const loaded = S.loaded!;
  const out = buildOutput();
  try {
    const zip = new Zip();
    for (const [path, data] of out.files) {
      // a zip cannot delete files: a fully fogged grid is the same as no exploration
      const bytes = data === null ? encodeFog(blankFog()) : typeof data === 'string' ? new TextEncoder().encode(data) : data;
      zip.add(`Saves/${path}`, bytes);
    }
    const name = `over-the-hill-${loaded.profile}-saves.zip`;
    download(name, zip.finish());
    $('export-name').textContent = name;
    $('export-direct').hidden = $('export-write').hidden = !loaded.dir;
    ($('export-dialog') as HTMLDialogElement).showModal();
    $('save-status').textContent = `Downloaded ${name}.`;
  } catch (e) {
    $('save-status').textContent = `Could not export: ${(e as Error).message}`;
  }
}

async function writeChanges() {
  const loaded = S.loaded!;
  const out = buildOutput();
  const status = $('save-status');
  try {
    if (loaded.dir) {
      const backup = await writeToFolder(loaded.dir, { files: out.files });
      status.textContent = `Saved into "${loaded.sourceLabel}". Old files were copied to ${backup}/.`;
      // the written state becomes the new baseline
      const saveText = out.files.get(`${loaded.profile}.json`);
      if (typeof saveText === 'string') loaded.saveText = saveText;
      for (const a of S.areas) {
        const data = out.files.get(`FogOfWar/${loaded.profile}_${a.asset}.fow`);
        if (data === null) loaded.fogs.delete(a.asset);
        else if (data instanceof Uint8Array) loaded.fogs.set(a.asset, data);
      }
      adoptSave(loaded);
    }
  } catch (e) {
    status.textContent = `Could not write: ${(e as Error).message}`;
  }
  refresh();
}

// ---------- loading ----------

function adoptSave(loaded: LoadedSave) {
  const summary: SaveSummary = JSON.parse(summarizeSave(loaded.saveText));
  S.loaded = loaded;
  S.summary = summary;
  S.origProgress = new Map(Object.entries(summary.items).map(([id, v]) => [Number(id), v.progress]));
  S.progress = new Map(S.origProgress);
  S.origUnlocked = new Map(Object.entries(summary.areas).map(([id, v]) => [Number(id), v.unlocked]));
  S.origFog = new Map();
  S.resetFog = new Set();
  S.wiped = new Set();
  const money = S.data.moneyItemId !== undefined ? summary.owned[S.data.moneyItemId] : undefined;
  S.origMoney = S.money = money ?? null;
  S.removeVehicles = new Set();
  for (const [asset, bytes] of loaded.fogs) {
    try {
      S.origFog.set(asset, decodeFog(bytes));
    } catch {
      /* ignore unreadable fog files */
    }
  }
  const last = S.areas.find((a) => a.itemId === summary.lastArea);
  if (last && last !== S.current) void selectArea(last);
}

async function open(get: () => Promise<LoadedSave>) {
  const status = $('save-status');
  try {
    const loaded = await get();
    adoptSave(loaded);
    status.textContent = `Loaded profile "${loaded.profile}" from "${loaded.sourceLabel}".`;
    refresh();
  } catch (e) {
    if ((e as DOMException).name === 'AbortError') return;
    status.textContent = `Could not open the save: ${(e as Error).message}`;
    console.error(e);
  }
}

async function main() {
  await init();
  const data: MapsData = await (await fetch('data/maps.json')).json();
  const areas = data.regions.flatMap((r) => r.areas);
  findUnlockers(areas);
  S = {
    data,
    areas,
    current: areas[0],
    loaded: null,
    summary: null,
    origProgress: new Map(),
    progress: new Map(),
    origUnlocked: new Map(),
    origFog: new Map(),
    resetFog: new Set(),
    wiped: new Set(),
    reveal: true,
    radius: 1,
    showFog: true,
    showRewards: true,
    hideCollected: false,
    origMoney: null,
    money: null,
    removeVehicles: new Set(),
  };
  view = new MapView($('map') as HTMLCanvasElement, $('tooltip'));
  view.onClick = (m) => {
    S.progress.set(m.itemId, ((prog(m.itemId) + 1) % 3) as Progress);
    refresh();
  };

  // dialogs: buttons with data-close close their dialog, as does a click on the backdrop
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog')) {
    d.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === d || t.closest('[data-close]')) d.close();
    });
  }
  const importDialog = $('import-dialog') as HTMLDialogElement;
  $('import').onclick = () => importDialog.showModal();
  $('import-pick').onclick = () => {
    importDialog.close();
    // folder access (Chromium) allows writing back directly; otherwise read the files
    if (canWriteFolders) void open(pickFolder);
    else ($('open-files') as HTMLInputElement).click();
  };
  $('export').onclick = () => exportZip();
  $('export-write').onclick = () => {
    ($('export-dialog') as HTMLDialogElement).close();
    void writeChanges();
  };
  const files = $('open-files') as HTMLInputElement;
  files.onchange = () => {
    const list = Array.from(files.files ?? []);
    files.value = '';
    if (list.length) void open(() => fromFileList(list));
  };

  const reveal = $('fog-reveal') as HTMLInputElement;
  reveal.onchange = () => {
    S.reveal = reveal.checked;
    refresh();
  };
  const reset = $('fog-reset') as HTMLInputElement;
  reset.onchange = () => {
    if (reset.checked) S.resetFog.add(S.current.asset);
    else S.resetFog.delete(S.current.asset);
    refresh();
  };
  const radius = $('fog-radius') as HTMLInputElement;
  radius.oninput = () => {
    S.radius = Number(radius.value);
    $('fog-radius-out').textContent = `${S.radius.toFixed(1)}×`;
    refresh();
  };
  const show = $('fog-show') as HTMLInputElement;
  show.onchange = () => {
    S.showFog = show.checked;
    renderMap();
  };
  const showRewards = $('show-rewards') as HTMLInputElement;
  showRewards.onchange = () => {
    S.showRewards = showRewards.checked;
    renderMap();
  };
  const hideCollected = $('hide-collected') as HTMLInputElement;
  hideCollected.onchange = () => {
    S.hideCollected = hideCollected.checked;
    renderMap();
  };
  const money = $('money') as HTMLInputElement;
  money.oninput = () => {
    const n = Math.floor(Number(money.value));
    if (money.value.trim() === '' || !Number.isFinite(n) || n < 0) return;
    S.money = Math.min(n, 2 ** 31 - 1);
    renderExportButton();
  };
  money.onblur = () => renderProfile();
  const legend = $('reward-legend');
  for (const g of Object.values(GROUPS)) {
    const row = document.createElement('div');
    const sw = document.createElement('i');
    sw.className = 'tile';
    sw.style.borderColor = g.color;
    sw.style.background = lighten(g.color);
    sw.append(iconElement(GROUP_ICONS[g.id] ?? GROUP_ICONS.other, 14));
    row.append(sw, document.createTextNode(` ${g.label}`));
    legend.append(row);
  }

  await selectArea(S.current);
}

main().catch((e) => {
  $('save-status').textContent = `Failed to start: ${(e as Error).message}`;
  console.error(e);
});
