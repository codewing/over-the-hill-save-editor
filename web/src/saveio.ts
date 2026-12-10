/**
 * Reading a "Saves" folder and writing it back.
 *
 * Two ways in:
 *  - Chromium browsers: File System Access API, so changes can be written
 *    straight back into the folder (with a backup copy made first).
 *  - Everything else: <input webkitdirectory> upload, and the result is
 *    offered as a .zip to extract over the folder.
 */

export interface LoadedSave {
  profile: string;
  saveText: string;
  /** fog files by area asset name, e.g. "R1A1_Valley" */
  fogs: Map<string, Uint8Array>;
  dir: FileSystemDirectoryHandle | null;
  sourceLabel: string;
}

export interface OutputFiles {
  /** path relative to the Saves folder -> content; null = delete */
  files: Map<string, Uint8Array | string | null>;
}

const enc = new TextEncoder();

function profileFrom(metadataText: string | null, jsonNames: string[]): string {
  if (metadataText) {
    try {
      const m = JSON.parse(metadataText);
      if (typeof m.LastSelectedProfile === 'string' && jsonNames.includes(`${m.LastSelectedProfile}.json`)) {
        return m.LastSelectedProfile;
      }
    } catch {
      /* fall through */
    }
  }
  const candidates = jsonNames.filter((n) => n !== 'ProfileMetadata.json');
  if (!candidates.length) throw new Error('No profile .json found. Pick the "Saves" folder of your game profile.');
  return candidates[0].replace(/\.json$/, '');
}

function fogKey(profile: string, fileName: string): string | null {
  const prefix = `${profile}_`;
  if (!fileName.startsWith(prefix) || !fileName.endsWith('.fow')) return null;
  return fileName.slice(prefix.length, -'.fow'.length);
}

export const canWriteFolders = typeof (window as any).showDirectoryPicker === 'function';

export async function pickFolder(): Promise<LoadedSave> {
  const dir: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({ id: 'oth-saves', mode: 'readwrite' });
  const jsonNames: string[] = [];
  let metadata: string | null = null;
  for await (const [name, handle] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
    if (handle.kind !== 'file' || !name.endsWith('.json')) continue;
    jsonNames.push(name);
    if (name === 'ProfileMetadata.json') metadata = await (await (handle as FileSystemFileHandle).getFile()).text();
  }
  const profile = profileFrom(metadata, jsonNames);
  const saveText = await (await (await dir.getFileHandle(`${profile}.json`)).getFile()).text();
  const fogs = new Map<string, Uint8Array>();
  try {
    const fogDir = await dir.getDirectoryHandle('FogOfWar');
    for await (const [name, handle] of (fogDir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
      const key = fogKey(profile, name);
      if (handle.kind === 'file' && key) {
        fogs.set(key, new Uint8Array(await (await (handle as FileSystemFileHandle).getFile()).arrayBuffer()));
      }
    }
  } catch {
    /* no fog yet */
  }
  return { profile, saveText, fogs, dir, sourceLabel: dir.name };
}

export async function fromFileList(list: File[]): Promise<LoadedSave> {
  // Folder uploads give paths like "Saves/Player1.json" and "Saves/FogOfWar/Player1_R1A1_Valley.fow";
  // single-file pickers give bare names. Fog files are recognised by name, so both work.
  const depth = (f: File) => (f.webkitRelativePath ? f.webkitRelativePath.split('/').length - 1 : 0);
  const minDepth = Math.min(...list.map(depth));
  const top = list.filter((f) => depth(f) === minDepth && f.name.endsWith('.json'));
  const meta = top.find((f) => f.name === 'ProfileMetadata.json');
  const profile = profileFrom(meta ? await meta.text() : null, top.map((f) => f.name));
  const saveFile = top.find((f) => f.name === `${profile}.json`)!;
  const fogs = new Map<string, Uint8Array>();
  for (const f of list) {
    if (f.webkitRelativePath && f.webkitRelativePath.split('/').includes('unlocker-backups')) continue;
    const key = fogKey(profile, f.name);
    if (key) fogs.set(key, new Uint8Array(await f.arrayBuffer()));
  }
  const root = list[0]?.webkitRelativePath.split('/')[0] || 'upload';
  return { profile, saveText: await saveFile.text(), fogs, dir: null, sourceLabel: root };
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function writeFile(dir: FileSystemDirectoryHandle, path: string, data: Uint8Array | string) {
  const parts = path.split('/');
  let d = dir;
  for (const part of parts.slice(0, -1)) d = await d.getDirectoryHandle(part, { create: true });
  const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
  const w = await (fh as any).createWritable();
  await w.write(typeof data === 'string' ? enc.encode(data) : data);
  await w.close();
}

async function readIfExists(dir: FileSystemDirectoryHandle, path: string): Promise<Uint8Array | null> {
  const parts = path.split('/');
  try {
    let d = dir;
    for (const part of parts.slice(0, -1)) d = await d.getDirectoryHandle(part);
    const f = await (await d.getFileHandle(parts[parts.length - 1])).getFile();
    return new Uint8Array(await f.arrayBuffer());
  } catch {
    return null;
  }
}

/** Write into the picked folder. Every file that gets changed or removed is first copied to unlocker-backups/<time>/. */
export async function writeToFolder(dir: FileSystemDirectoryHandle, out: OutputFiles): Promise<string> {
  const backup = `unlocker-backups/${stamp()}`;
  for (const path of out.files.keys()) {
    const old = await readIfExists(dir, path);
    if (old) await writeFile(dir, `${backup}/${path}`, old);
  }
  for (const [path, data] of out.files) {
    if (data === null) {
      const parts = path.split('/');
      try {
        let d = dir;
        for (const part of parts.slice(0, -1)) d = await d.getDirectoryHandle(part);
        await d.removeEntry(parts[parts.length - 1]);
      } catch {
        /* already gone */
      }
    } else {
      await writeFile(dir, path, data);
    }
  }
  return backup;
}

export function download(name: string, data: Uint8Array) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
