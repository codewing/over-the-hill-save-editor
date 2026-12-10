"""Image files of the app (`.tex`): block-compressed textures (BC1 / BC3) or packed WebP.

File layout, all little endian:
    magic  b'OTHT'
    u8     version (1)
    u8     format: 1 = BC1 (RGB), 3 = BC3 (RGBA), 2 = packed image
    u16    reserved
    u32    width, u32 height (multiples of 4)
    data   BC1/BC3: 4×4 pixel blocks, row by row from the top (whole file gzipped);
           packed: a WebP image XORed with `keystream()` (not gzipped)
BC1/BC3 are decoded in the WebAssembly core (core/src/texture.rs),
packed images by the browser after unpacking (web/src/texture.ts).
"""
import gzip
import struct

import numpy as np

BC1 = 1
PACKED = 2
BC3 = 3


def keystream(n):
    """xorshift32 bytes, seed 0x9E3779B9 (mirrored in web/src/texture.ts)."""
    out = bytearray(n)
    x = 0x9E3779B9
    for i in range(n):
        x ^= (x << 13) & 0xFFFFFFFF
        x ^= x >> 17
        x ^= (x << 5) & 0xFFFFFFFF
        out[i] = x & 255
    return bytes(out)


def _blocks(img):
    h, w, c = img.shape
    assert h % 4 == 0 and w % 4 == 0, 'texture size must be a multiple of 4'
    return img.reshape(h // 4, 4, w // 4, 4, c).transpose(0, 2, 1, 3, 4).reshape(-1, 16, c)


def _to565(c):
    c = np.clip(np.rint(c), 0, 255).astype(np.int32)
    return ((c[:, 0] * 31 + 127) // 255 << 11) | ((c[:, 1] * 63 + 127) // 255 << 5) | ((c[:, 2] * 31 + 127) // 255)


def _from565(v):
    return np.stack([((v >> 11) & 31) * 255 // 31, ((v >> 5) & 63) * 255 // 63, (v & 31) * 255 // 31], 1).astype(np.int32)


def _color_blocks(px):
    """BC1-style colour part (always 4-colour mode) for (N, 16, 3) pixels → (N, 8) bytes."""
    px = px.astype(np.float32)
    mean = px.mean(1, keepdims=True)
    d = px - mean
    cov = np.einsum('nki,nkj->nij', d, d)
    axis = np.ones((len(px), 3), np.float32)
    for _ in range(8):  # power iteration for the main colour axis of each block
        axis = np.einsum('nij,nj->ni', cov, axis)
        axis /= np.maximum(np.linalg.norm(axis, axis=1, keepdims=True), 1e-6)
    t = np.einsum('nki,ni->nk', d, axis)
    lo = mean[:, 0] + axis * t.min(1, keepdims=True)
    hi = mean[:, 0] + axis * t.max(1, keepdims=True)
    c0, c1 = _to565(hi), _to565(lo)
    swap = c0 < c1
    c0, c1 = np.where(swap, c1, c0), np.where(swap, c0, c1)
    p0, p1 = _from565(c0), _from565(c1)
    pal = np.stack([p0, p1, (2 * p0 + p1) // 3, (p0 + 2 * p1) // 3], 1)  # (N, 4, 3)
    dist = ((px[:, :, None, :] - pal[:, None, :, :]) ** 2).sum(-1)  # (N, 16, 4)
    idx = dist.argmin(-1).astype(np.uint32)
    idx[c0 == c1] = 0
    bits = np.zeros(len(px), np.uint32)
    for i in range(16):
        bits |= idx[:, i] << np.uint32(2 * i)
    out = np.zeros((len(px), 8), np.uint8)
    out[:, 0], out[:, 1] = c0 & 255, c0 >> 8
    out[:, 2], out[:, 3] = c1 & 255, c1 >> 8
    for i in range(4):
        out[:, 4 + i] = (bits >> np.uint32(8 * i)) & 255
    return out


def _alpha_blocks(a):
    """BC3 alpha part for (N, 16) alpha values → (N, 8) bytes."""
    a = a.astype(np.int32)
    a0, a1 = a.max(1), a.min(1)
    pal = np.zeros((len(a), 8), np.int32)
    pal[:, 0], pal[:, 1] = a0, a1
    for i in range(1, 7):
        pal[:, i + 1] = ((7 - i) * a0 + i * a1) // 7
    idx = np.abs(a[:, :, None] - pal[:, None, :]).argmin(-1).astype(np.uint64)
    idx[a0 == a1] = 0
    bits = np.zeros(len(a), np.uint64)
    for i in range(16):
        bits |= idx[:, i] << np.uint64(3 * i)
    out = np.zeros((len(a), 8), np.uint8)
    out[:, 0], out[:, 1] = a0, a1
    for i in range(6):
        out[:, 2 + i] = ((bits >> np.uint64(8 * i)) & np.uint64(255)).astype(np.uint8)
    return out


def encode(img):
    """Encode an (h, w, 3) RGB or (h, w, 4) RGBA uint8 image; returns the gzipped file bytes."""
    h, w, c = img.shape
    b = _blocks(img)
    if c == 3:
        fmt, data = BC1, _color_blocks(b)
    else:
        fmt, data = BC3, np.concatenate([_alpha_blocks(b[:, :, 3]), _color_blocks(b[:, :, :3])], 1)
    raw = b'OTHT' + struct.pack('<BBHII', 1, fmt, 0, w, h) + data.tobytes()
    return gzip.compress(raw, 9, mtime=0)


def encode_packed(img, quality=80):
    """Pack an (h, w, 3) RGB image as a lossy WebP (much smaller than BC1 for photos/relief maps)."""
    import io
    from PIL import Image
    h, w = img.shape[:2]
    buf = io.BytesIO()
    Image.fromarray(img).save(buf, 'WEBP', quality=quality, method=6)
    data = np.frombuffer(buf.getvalue(), np.uint8) ^ np.frombuffer(keystream(buf.tell()), np.uint8)
    return b'OTHT' + struct.pack('<BBHII', 1, PACKED, 0, w, h) + data.tobytes()


def save_packed(path, img, quality=80):
    with open(path, 'wb') as f:
        f.write(encode_packed(img, quality))


def save(path, img):
    with open(path, 'wb') as f:
        f.write(encode(img))
