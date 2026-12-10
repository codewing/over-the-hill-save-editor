//! WebAssembly core of the Over The Hill unlocker.

pub mod fog;
pub mod save;
pub mod texture;
pub mod zip;

use wasm_bindgen::prelude::*;

fn js_err(e: String) -> JsError {
    JsError::new(&e)
}

/// Summary of a save as JSON: profile name, area states, item progress.
#[wasm_bindgen(js_name = summarizeSave)]
pub fn summarize_save(save_json: &str) -> Result<String, JsError> {
    let s = save::summarize(save_json).map_err(js_err)?;
    serde_json::to_string(&s).map_err(|e| JsError::new(&e.to_string()))
}

/// Apply a change plan (JSON, see `save::Plan`) and return the new save text.
#[wasm_bindgen(js_name = applyPlan)]
pub fn apply_plan(save_json: &str, plan_json: &str) -> Result<String, JsError> {
    let plan: save::Plan = serde_json::from_str(plan_json).map_err(|e| JsError::new(&format!("bad plan: {e}")))?;
    save::apply(save_json, &plan).map_err(js_err)
}

/// Decode a .fow file into its float grid (or a blank grid if `bytes` is empty).
#[wasm_bindgen(js_name = decodeFog)]
pub fn decode_fog(bytes: &[u8]) -> Result<Vec<f32>, JsError> {
    if bytes.is_empty() {
        return Ok(fog::blank(fog::DEFAULT_SIZE));
    }
    fog::decode(bytes).map_err(js_err)
}

#[wasm_bindgen(js_name = encodeFog)]
pub fn encode_fog(values: &[f32]) -> Vec<u8> {
    fog::encode(values)
}

#[wasm_bindgen(js_name = blankFog)]
pub fn blank_fog() -> Vec<f32> {
    fog::blank(fog::DEFAULT_SIZE)
}

/// Copy of `values` with circles revealed around points, given as quads of
/// grid x, grid y, fully clear radius and fade width (both in grid cells).
#[wasm_bindgen(js_name = stampFog)]
pub fn stamp_fog(values: &[f32], quads: &[f32]) -> Vec<f32> {
    let mut v = values.to_vec();
    fog::stamp_each(&mut v, quads);
    v
}

#[wasm_bindgen(js_name = fogToRgba)]
pub fn fog_to_rgba(values: &[f32]) -> Vec<u8> {
    fog::to_rgba(values)
}

/// Decode a block-compressed texture (already un-gzipped) into RGBA pixels.
/// Width and height are in the file header (bytes 8..16).
#[wasm_bindgen(js_name = decodeTexture)]
pub fn decode_texture(bytes: &[u8]) -> Result<Vec<u8>, JsError> {
    texture::decode(bytes).map(|t| t.rgba).map_err(js_err)
}

/// Build a stored ZIP from parallel lists of names and file contents.
#[wasm_bindgen]
pub struct Zip(zip::ZipWriter);

#[wasm_bindgen]
impl Zip {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Zip {
        Zip(zip::ZipWriter::new())
    }

    pub fn add(&mut self, name: &str, data: &[u8]) {
        self.0.add(name, data);
    }

    pub fn finish(self) -> Vec<u8> {
        self.0.finish()
    }
}

impl Default for Zip {
    fn default() -> Self {
        Self::new()
    }
}
