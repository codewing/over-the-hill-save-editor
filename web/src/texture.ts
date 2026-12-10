import { decodeTexture } from './pkg/otu_core.js';

/**
 * Load one of the app's block-compressed textures (`.tex`, see tools/texture.py)
 * and decode it into a canvas. The files are gzipped; if a server already
 * removed the gzip layer, the raw data is used as is.
 */
export async function loadTexture(url: string): Promise<HTMLCanvasElement> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  let bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const head = new DataView(bytes.buffer, bytes.byteOffset, 16);
  const width = head.getUint32(8, true);
  const height = head.getUint32(12, true);
  const rgba = decodeTexture(bytes);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return canvas;
}

/** A blob URL for a canvas, e.g. to use it as a CSS mask. */
export function canvasUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(URL.createObjectURL(b)) : reject(new Error('toBlob failed')))),
  );
}
