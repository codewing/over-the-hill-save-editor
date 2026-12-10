//! Fog-of-war grids: `<Profile>_<Area>.fow` files are a square grid of
//! little-endian f32 values, 1.0 = fogged and 0.0 = revealed. Row 0 is the
//! south edge of the map (lowest world Z), column 0 the west edge (lowest X).

pub const DEFAULT_SIZE: usize = 512;

/// Radius (in grid cells) that is fully revealed around a point, and the
/// width of the soft edge after it. Measured from the game's own reveal.
pub const CLEAR_RADIUS: f32 = 32.0;
pub const FADE_WIDTH: f32 = 18.0;

pub fn decode(bytes: &[u8]) -> Result<Vec<f32>, String> {
    if bytes.len() % 4 != 0 {
        return Err("fog file size is not a multiple of 4".into());
    }
    let values: Vec<f32> = bytes
        .chunks_exact(4)
        .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect();
    let side = (values.len() as f64).sqrt() as usize;
    if side * side != values.len() {
        return Err("fog file is not a square grid".into());
    }
    Ok(values)
}

pub fn encode(values: &[f32]) -> Vec<u8> {
    values.iter().flat_map(|v| v.to_le_bytes()).collect()
}

pub fn blank(size: usize) -> Vec<f32> {
    vec![1.0; size * size]
}

pub fn side(values: &[f32]) -> usize {
    (values.len() as f64).sqrt() as usize
}

/// Reveal circles around `points` (pairs of grid x, y). Existing reveals are kept.
pub fn stamp(values: &mut [f32], points: &[f32], clear: f32, fade: f32) {
    let quads: Vec<f32> = points.chunks_exact(2).flat_map(|p| [p[0], p[1], clear, fade]).collect();
    stamp_each(values, &quads);
}

/// Like [`stamp`], with a radius per point: quads of grid x, y, clear radius, fade width.
pub fn stamp_each(values: &mut [f32], quads: &[f32]) {
    let n = side(values) as i32;
    for p in quads.chunks_exact(4) {
        let (cx, cy, clear, fade) = (p[0], p[1], p[2], p[3].max(0.001));
        let reach = clear + fade;
        let y0 = ((cy - reach).floor() as i32).max(0);
        let y1 = ((cy + reach).ceil() as i32).min(n - 1);
        let x0 = ((cx - reach).floor() as i32).max(0);
        let x1 = ((cx + reach).ceil() as i32).min(n - 1);
        for y in y0..=y1 {
            for x in x0..=x1 {
                let d = ((x as f32 - cx).powi(2) + (y as f32 - cy).powi(2)).sqrt();
                let v = ((d - clear) / fade).clamp(0.0, 1.0);
                let i = (y * n + x) as usize;
                if v < values[i] {
                    values[i] = v;
                }
            }
        }
    }
}

/// RGBA overlay for drawing: dark where fogged, transparent where revealed.
/// Rows are flipped so row 0 is north, matching the map images.
pub fn to_rgba(values: &[f32]) -> Vec<u8> {
    let n = side(values);
    let mut out = vec![0u8; n * n * 4];
    for y in 0..n {
        let src = (n - 1 - y) * n;
        for x in 0..n {
            let v = values[src + x].clamp(0.0, 1.0);
            let o = (y * n + x) * 4;
            // paper-coloured haze, like the in-game unexplored map
            out[o] = 236;
            out[o + 1] = 232;
            out[o + 2] = 222;
            out[o + 3] = (v * 215.0) as u8;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let v = vec![1.0, 0.5, 0.0, 0.25];
        assert_eq!(decode(&encode(&v)).unwrap(), v);
        assert!(decode(&[0, 0, 0]).is_err());
        assert!(decode(&encode(&[1.0, 1.0, 1.0])).is_err());
    }

    #[test]
    fn stamp_reveals_centre_and_keeps_far_cells() {
        let mut f = blank(512);
        stamp(&mut f, &[100.0, 200.0], CLEAR_RADIUS, FADE_WIDTH);
        assert_eq!(f[200 * 512 + 100], 0.0);
        assert_eq!(f[200 * 512 + 100 + 31], 0.0);
        let edge = f[200 * 512 + 100 + 41];
        assert!(edge > 0.0 && edge < 1.0);
        assert_eq!(f[200 * 512 + 100 + 60], 1.0);
        assert_eq!(f[0], 1.0);
    }

    #[test]
    fn stamp_never_hides_already_revealed_cells() {
        let mut f = blank(64);
        f[0] = 0.0;
        stamp(&mut f, &[60.0, 60.0], 2.0, 2.0);
        assert_eq!(f[0], 0.0);
    }

    #[test]
    fn stamp_near_edges_does_not_panic() {
        let mut f = blank(64);
        stamp(&mut f, &[0.0, 0.0, 63.9, 63.9, -10.0, 70.0], 5.0, 3.0);
        assert_eq!(f[0], 0.0);
    }

    #[test]
    fn stamp_each_uses_its_own_radius() {
        let mut f = blank(128);
        stamp_each(&mut f, &[20.0, 20.0, 4.0, 2.0, 90.0, 90.0, 20.0, 5.0]);
        assert_eq!(f[20 * 128 + 26], 1.0);
        assert_eq!(f[90 * 128 + 109], 0.0);
    }

    #[test]
    fn rgba_is_flipped() {
        let mut f = blank(2);
        f[0] = 0.0; // south-west cell
        let px = to_rgba(&f);
        assert_eq!(px[3], 215); // north-west drawn first, fogged
        assert_eq!(px[2 * 4 + 3], 0); // south-west on the second row, clear
    }
}
