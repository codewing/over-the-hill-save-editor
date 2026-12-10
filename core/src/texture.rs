//! Decoder for the app's block-compressed textures (see tools/texture.py).
//!
//! Layout: `OTHT`, u8 version, u8 format (1 = BC1, 3 = BC3; 2 = packed WebP,
//! handled in web/src/texture.ts), u16 reserved,
//! u32 width, u32 height, then 4×4 blocks row by row from the top.
//! (The gzip wrapper is removed in the browser before this is called.)

pub struct Texture {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

const HEADER: usize = 16;

fn u32_at(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}

fn rgb565(c: u16) -> [u32; 3] {
    let r = ((c >> 11) & 31) as u32;
    let g = ((c >> 5) & 63) as u32;
    let b = (c & 31) as u32;
    [r * 255 / 31, g * 255 / 63, b * 255 / 31]
}

/// Colour block: 8 bytes → 16 RGBA pixels. `four_colour` forces BC3 behaviour.
fn colour_block(b: &[u8], four_colour: bool, out: &mut [[u8; 4]; 16]) {
    let c0 = u16::from_le_bytes([b[0], b[1]]);
    let c1 = u16::from_le_bytes([b[2], b[3]]);
    let (p0, p1) = (rgb565(c0), rgb565(c1));
    let mut pal = [[0u8; 4]; 4];
    for k in 0..3 {
        pal[0][k] = p0[k] as u8;
        pal[1][k] = p1[k] as u8;
        if four_colour || c0 > c1 {
            pal[2][k] = ((2 * p0[k] + p1[k]) / 3) as u8;
            pal[3][k] = ((p0[k] + 2 * p1[k]) / 3) as u8;
        } else {
            pal[2][k] = ((p0[k] + p1[k]) / 2) as u8;
        }
    }
    pal[0][3] = 255;
    pal[1][3] = 255;
    pal[2][3] = 255;
    pal[3][3] = if four_colour || c0 > c1 { 255 } else { 0 };
    let bits = u32::from_le_bytes([b[4], b[5], b[6], b[7]]);
    for (i, px) in out.iter_mut().enumerate() {
        *px = pal[((bits >> (2 * i)) & 3) as usize];
    }
}

/// BC3 alpha block: 8 bytes → 16 alpha values.
fn alpha_block(b: &[u8], out: &mut [u8; 16]) {
    let (a0, a1) = (b[0] as u32, b[1] as u32);
    let mut pal = [0u8; 8];
    pal[0] = a0 as u8;
    pal[1] = a1 as u8;
    if a0 > a1 {
        for i in 1..7 {
            pal[i + 1] = (((7 - i as u32) * a0 + i as u32 * a1) / 7) as u8;
        }
    } else {
        for i in 1..5 {
            pal[i + 1] = (((5 - i as u32) * a0 + i as u32 * a1) / 5) as u8;
        }
        pal[6] = 0;
        pal[7] = 255;
    }
    let mut bits = 0u64;
    for i in 0..6 {
        bits |= (b[2 + i] as u64) << (8 * i);
    }
    for (i, a) in out.iter_mut().enumerate() {
        *a = pal[((bits >> (3 * i)) & 7) as usize];
    }
}

pub fn decode(bytes: &[u8]) -> Result<Texture, String> {
    if bytes.len() < HEADER || &bytes[0..4] != b"OTHT" {
        return Err("not a texture file".into());
    }
    if bytes[4] != 1 {
        return Err(format!("unsupported texture version {}", bytes[4]));
    }
    let format = bytes[5];
    let (width, height) = (u32_at(bytes, 8), u32_at(bytes, 12));
    if width % 4 != 0 || height % 4 != 0 || width == 0 || height == 0 || width > 8192 || height > 8192 {
        return Err(format!("bad texture size {width}×{height}"));
    }
    let block_size = match format {
        1 => 8,
        3 => 16,
        f => return Err(format!("unsupported texture format {f}")),
    };
    let (bw, bh) = ((width / 4) as usize, (height / 4) as usize);
    let data = &bytes[HEADER..];
    if data.len() < bw * bh * block_size {
        return Err("texture data is truncated".into());
    }
    let w = width as usize;
    let mut rgba = vec![0u8; w * height as usize * 4];
    let mut px = [[0u8; 4]; 16];
    let mut alpha = [0u8; 16];
    for by in 0..bh {
        for bx in 0..bw {
            let blk = &data[(by * bw + bx) * block_size..][..block_size];
            if format == 3 {
                alpha_block(&blk[..8], &mut alpha);
                colour_block(&blk[8..], true, &mut px);
                for (p, a) in px.iter_mut().zip(alpha) {
                    p[3] = a;
                }
            } else {
                colour_block(blk, false, &mut px);
            }
            for (i, p) in px.iter().enumerate() {
                let (x, y) = (bx * 4 + i % 4, by * 4 + i / 4);
                rgba[(y * w + x) * 4..][..4].copy_from_slice(p);
            }
        }
    }
    Ok(Texture { width, height, rgba })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn header(format: u8, w: u32, h: u32) -> Vec<u8> {
        let mut v = b"OTHT".to_vec();
        v.extend([1, format, 0, 0]);
        v.extend(w.to_le_bytes());
        v.extend(h.to_le_bytes());
        v
    }

    #[test]
    fn bc1_solid_block() {
        // c0 = pure red, c1 = black, all indices 0
        let mut f = header(1, 4, 4);
        f.extend([0x00, 0xF8, 0x00, 0x00, 0, 0, 0, 0]);
        let t = decode(&f).unwrap();
        assert_eq!(t.rgba.len(), 64);
        assert!(t.rgba.chunks(4).all(|p| p == [255, 0, 0, 255]));
    }

    #[test]
    fn bc3_alpha_and_layout() {
        // 8×4: left block transparent, right block opaque white
        let mut f = header(3, 8, 4);
        f.extend([0, 0, 0, 0, 0, 0, 0, 0]); // alpha 0
        f.extend([0xFF, 0xFF, 0xFF, 0xFF, 0, 0, 0, 0]);
        f.extend([255, 255, 0, 0, 0, 0, 0, 0]); // alpha 255
        f.extend([0xFF, 0xFF, 0xFF, 0xFF, 0, 0, 0, 0]);
        let t = decode(&f).unwrap();
        let at = |x: usize, y: usize| &t.rgba[(y * 8 + x) * 4..][..4];
        assert_eq!(at(1, 2)[3], 0);
        assert_eq!(at(5, 3), [255, 255, 255, 255]);
    }

    #[test]
    fn rejects_garbage() {
        assert!(decode(b"hello").is_err());
        assert!(decode(&header(1, 4, 4)).is_err()); // truncated
        assert!(decode(&header(7, 4, 4)).is_err());
    }
}
