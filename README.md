# Over The Hill – save editor

A small web app for editing your *Over The Hill* save: see every map, styled like the in-game map,
with its cabins, points of interest, scenic spots, trails, recoveries, portals, the mechanic and the
unlockables each of them gives. Click to mark them undiscovered / discovered / completed, and reveal
the fog of war around them.

Everything runs in your browser; your save never leaves your machine.

**Why this tool exists:** I lost my save to the save migration and wanted to see if AI can help me
get it back. Turns out it works quite nicely.

> [!WARNING]
> This tool will most likely **not be maintained**, since my save works again.
> **Back up your `Saves` folder before using it.** The game may change its save format at any time.

## Using it

1. **Close the game.**
2. Click **Import save…** and pick your profile's `Saves` folder:
   - Windows: `%USERPROFILE%\AppData\LocalLow\Funselektor\over the hill\Steam\<steam id>\Saves`
   - Linux: `~/.config/unity3d/Funselektor/over the hill/Steam/<steam id>/Saves`
3. Pick a map on the left and click points on the map, or set whole categories at once.
4. Click **Export save**: it downloads a `.zip` with the changed files in a `Saves` folder. Back up your
   `Saves` folder, then extract the zip into the folder that contains `Saves`.
   In Chromium-based browsers the export dialog also offers to write straight into the imported folder;
   every file that gets replaced is first copied to `Saves/unlocker-backups/<time>/`.
5. If Steam Cloud reports a conflict on the next launch, keep the **local** files.

What it changes:

- `<Profile>.json` (and `.bak`): `PointOfInterestData` / `ObjectiveData` entries for the points you
  edit, the map's completion rate, and your Pebbles if you change them. Rewards follow the points:
  - Maps follow their portals: the first map of a region is always unlocked, every other map is
    unlocked exactly when the previous map's exit portal is completed, and its `AreaItem` unlock
    entry is added or removed to match (its points and fog stay).
  - Completing any point adds the parts it gives, for all your vehicles.
  - Completing a trail adds the vehicle it rewards, if you don't own it yet, with every part you own.
    Vehicles you own without their trail done are only removed if you ask for it (with their
    per-vehicle parts and paint entries; never the vehicle you're driving).

  Everything else (other vehicles, parts you own, upgrades, unknown entries) is kept byte-for-byte.
- `FogOfWar/<Profile>_<Map>.fow`: circles revealed around every discovered/completed point,
  on top of what you already explored (or from scratch, if you tick that option).
- **Lock map & wipe its progress** removes that map's points and its fog file, and marks the portal
  leading to it as not completed (which locks it). Points and fog are never removed otherwise.

Notes:

- The mechanic uses one game asset on every map, but the game saves its state per map, under
  an id derived from the asset's id and the map's (FNV-1a over both, see `per_area_id` in the extractor).
- Money from points is granted by the game when you do them, not by this tool.

## Project layout

| Path | What |
| --- | --- |
| `core/` | Rust crate compiled to WebAssembly: save JSON editing (order-preserving), fog grids, zip writer. `cargo test` |
| `web/` | Vite + TypeScript UI (canvas map, sidebar, File System Access / upload + zip) |
| `web/public/data/` | Map data extracted from the game: `maps.json`, a base image and a vector layer file per map |
| `tools/` | Pure-Python extractor that produces `web/public/data` from a game install |

## Development

Needs Rust with the `wasm32-unknown-unknown` target, [`wasm-pack`](https://rustwasm.github.io/wasm-pack/) and Node 20+.

```sh
cd web
npm install
npm run dev      # builds the wasm core, starts Vite
npm run build    # production build in web/dist (static, deploy anywhere)
npm test         # Rust unit tests
```

Pushing to `main` deploys to GitHub Pages via `.github/workflows/pages.yml`
(enable Pages with source "GitHub Actions" in the repository settings).

### Refreshing the map data after a game update

```sh
python3 tools/extract_data.py "/path/to/steamapps/common/over the hill" web/public/data
# add --no-images to only refresh maps.json (the relief images take a few minutes)
```

The extractor reads the Addressables bundles directly (UnityFS + LZ4 + SerializedFile type trees),
finds each point's world position, English name, reveal radii and rewards, and renders the map
from the terrain: a raster base (heightmap hillshade, vegetation from tree density, water from the
terrain paint layers) plus vector layers in `maps/<Map>.vec.json` that the app draws as paths, so
they stay crisp at any zoom: contour lines every 10 m / 50 m (traced with contourpy) and track
centrelines (road paint layers, thinned and traced, see `tools/vectors.py`).
Needs Python 3.10+, numpy, scipy and contourpy (comes with matplotlib); Pillow is optional (needed for the small map images). Images are stored as `.tex` files (see `tools/texture.py`): map images as packed WebP (gzipped BC1/BC3 block-compressed textures are supported too and decoded by the WebAssembly core). Map bounds are taken from the terrain tiles; the 512×512 fog grid spans the same area.

## File formats (as far as this tool needs them)

- **Save**: JSON. `Profile.Inventory.VirtualItems[]` holds `{Type, Data}` entries;
  `Data.ItemId` is the id of the game's ScriptableObject (e.g. `R1A1_Cabin3`).
  `State` 1 = discovered, 2 = visited; `Completed: true` once done.
- **Fog**: 512 × 512 little-endian `f32`, 1.0 = fogged, 0.0 = revealed. Row 0 is the south edge
  (lowest world Z), column 0 the west edge; one cell is 4000 m / 512 ≈ 7.8 m.

This is an unofficial fan tool, not affiliated with Funselektor.

## Credits

Item icons are [Lucide](https://lucide.dev) icons, ISC license
(see [`web/public/licenses/lucide.txt`](web/public/licenses/lucide.txt)); which icon an item gets is decided in `web/src/icons.ts`.
