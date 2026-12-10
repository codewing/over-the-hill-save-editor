"""Item icons: decode the game's DXT5 sprite atlases and cut out the sprites."""
import numpy as np


def decode_dxt5(data, w, h):
    """Decode DXT5/BC3 to an (h, w, 4) uint8 array, row 0 = first row in memory."""
    bw, bh = w // 4, h // 4
    b = np.frombuffer(data, np.uint8)[:bw * bh * 16].reshape(bh * bw, 16)

    # alpha
    a0 = b[:, 0].astype(np.int32)
    a1 = b[:, 1].astype(np.int32)
    abits = np.zeros(len(b), np.uint64)
    for i in range(6):
        abits |= b[:, 2 + i].astype(np.uint64) << np.uint64(8 * i)
    aidx = np.stack([(abits >> np.uint64(3 * i)) & np.uint64(7) for i in range(16)], 1).astype(np.int32)
    pal = np.zeros((len(b), 8), np.int32)
    pal[:, 0] = a0
    pal[:, 1] = a1
    gt = a0 > a1
    for i in range(1, 7):
        pal[:, i + 1] = np.where(gt, ((7 - i) * a0 + i * a1) // 7, 0)
    for i in range(1, 5):
        pal[:, i + 1] = np.where(gt, pal[:, i + 1], ((5 - i) * a0 + i * a1) // 5)
    pal[:, 6] = np.where(gt, pal[:, 6], 0)
    pal[:, 7] = np.where(gt, pal[:, 7], 255)
    alpha = np.take_along_axis(pal, aidx, 1)

    # colour
    c0 = b[:, 8].astype(np.int32) | (b[:, 9].astype(np.int32) << 8)
    c1 = b[:, 10].astype(np.int32) | (b[:, 11].astype(np.int32) << 8)
    def rgb(c):
        return np.stack([((c >> 11) & 31) * 255 // 31, ((c >> 5) & 63) * 255 // 63, (c & 31) * 255 // 31], 1)
    p0, p1 = rgb(c0), rgb(c1)
    cols = np.stack([p0, p1, (2 * p0 + p1) // 3, (p0 + 2 * p1) // 3], 1)  # DXT5 always uses 4-colour mode
    cbits = b[:, 12].astype(np.uint32) | (b[:, 13].astype(np.uint32) << 8) | (b[:, 14].astype(np.uint32) << 16) | (b[:, 15].astype(np.uint32) << 24)
    cidx = np.stack([(cbits >> np.uint32(2 * i)) & np.uint32(3) for i in range(16)], 1).astype(np.int64)
    color = np.take_along_axis(cols, cidx[:, :, None].repeat(3, 2), 1)

    px = np.concatenate([color, alpha[:, :, None]], 2).astype(np.uint8)  # (blocks, 16, 4)
    px = px.reshape(bh, bw, 4, 4, 4).transpose(0, 2, 1, 3, 4).reshape(h, w, 4)
    return px


def cut_sprite(atlas_rgba, rect, settings_raw, size=64):
    """Cut a sprite from a decoded atlas and fit it in a size×size square."""
    from PIL import Image
    # decoded rows are in memory order, which for Unity textures is bottom-up,
    # so the sprite rect's y applies directly; flip the crop to get an upright image
    x0 = int(np.floor(rect['x']))
    x1 = int(np.ceil(rect['x'] + rect['width']))
    y0 = int(np.floor(rect['y']))
    y1 = int(np.ceil(rect['y'] + rect['height']))
    crop = np.ascontiguousarray(atlas_rgba[max(y0, 0):y1, max(x0, 0):x1][::-1])
    img = Image.fromarray(crop, 'RGBA')
    rotation = (settings_raw >> 2) & 15
    if rotation == 1:
        img = img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    elif rotation == 2:
        img = img.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    elif rotation == 3:
        img = img.transpose(Image.Transpose.ROTATE_180)
    elif rotation == 4:
        img = img.transpose(Image.Transpose.ROTATE_270)
    img.thumbnail((size, size), Image.Resampling.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(img, ((size - img.width) // 2, (size - img.height) // 2))
    return out
