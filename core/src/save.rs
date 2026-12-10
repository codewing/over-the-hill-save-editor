//! Reading and editing the `<Profile>.json` save.
//!
//! Only the parts the unlocker touches are interpreted; everything else in the
//! document (vehicle setups, tutorial flags, unknown entries) is kept as-is,
//! including key order.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

const AREA_TYPE: &str = "AreaItem, Assembly-CSharp";
const POI_TYPE: &str = "PointOfInterestData, Assembly-CSharp";
const OBJECTIVE_TYPE: &str = "ObjectiveData, Assembly-CSharp";
const INVENTORY_TYPE: &str = "InventoryItem, Assembly-CSharp";

/// Progress of one point of interest or objective.
/// 0 = not in the save (undiscovered), 1 = discovered, 2 = completed.
pub type Progress = u8;

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ItemState {
    pub progress: Progress,
    pub kind: String,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AreaState {
    pub unlocked: bool,
    pub completion_rate: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSummary {
    pub profile_name: String,
    pub last_area: Option<u64>,
    pub areas: HashMap<String, AreaState>,
    pub items: HashMap<String, ItemState>,
    /// Owned things in `Inventory.Items` (vehicles, parts, money), by item id: their count.
    pub owned: HashMap<String, u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AreaChange {
    pub item_id: u64,
    pub unlocked: bool,
    #[serde(default)]
    pub completion_rate: Option<f64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemChange {
    pub item_id: u64,
    /// "poi" or "objective"
    pub kind: String,
    pub progress: Progress,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    #[serde(default)]
    pub areas: Vec<AreaChange>,
    #[serde(default)]
    pub items: Vec<ItemChange>,
    /// Area to start in next time; used when the current last area gets locked.
    #[serde(default)]
    pub last_area: Option<u64>,
    /// New counts for `Inventory.Items` entries (e.g. money).
    #[serde(default)]
    pub counts: Vec<CountChange>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CountChange {
    pub item_id: u64,
    pub count: u64,
}

fn inventory_items(save: &mut Value) -> Result<&mut Vec<Value>, String> {
    save.pointer_mut("/Profile/Inventory/Items")
        .and_then(Value::as_array_mut)
        .ok_or_else(|| "save has no Profile.Inventory.Items list".to_string())
}

fn virtual_items(save: &mut Value) -> Result<&mut Vec<Value>, String> {
    save.pointer_mut("/Profile/Inventory/VirtualItems")
        .and_then(Value::as_array_mut)
        .ok_or_else(|| "save has no Profile.Inventory.VirtualItems list".to_string())
}

fn item_id(entry: &Value) -> Option<u64> {
    entry.pointer("/Data/ItemId").and_then(Value::as_u64)
}

fn entry_type(entry: &Value) -> &str {
    entry.get("Type").and_then(Value::as_str).unwrap_or("")
}

pub fn summarize(text: &str) -> Result<SaveSummary, String> {
    let save: Value = serde_json::from_str(text).map_err(|e| format!("save is not valid JSON: {e}"))?;
    let profile_name = save
        .pointer("/Profile/Name")
        .and_then(Value::as_str)
        .unwrap_or("Player1")
        .to_string();
    let last_area = save.pointer("/Profile/LastArea").and_then(Value::as_u64);
    let mut areas = HashMap::new();
    let mut items = HashMap::new();
    let list = save
        .pointer("/Profile/Inventory/VirtualItems")
        .and_then(Value::as_array)
        .ok_or("save has no Profile.Inventory.VirtualItems list")?;
    for entry in list {
        let Some(id) = item_id(entry) else { continue };
        let data = &entry["Data"];
        match entry_type(entry) {
            AREA_TYPE => {
                areas.insert(
                    id.to_string(),
                    AreaState {
                        unlocked: data["IsUnlocked"].as_bool().unwrap_or(false),
                        completion_rate: data["CompletionRate"].as_f64().unwrap_or(0.0),
                    },
                );
            }
            t @ (POI_TYPE | OBJECTIVE_TYPE) => {
                let completed = data["Completed"].as_bool().unwrap_or(false);
                let state = data["State"].as_u64().unwrap_or(0);
                let progress = if completed || state >= 2 { 2 } else { 1 };
                let kind = if t == POI_TYPE { "poi" } else { "objective" };
                items.insert(id.to_string(), ItemState { progress, kind: kind.into() });
            }
            _ => {}
        }
    }
    let mut owned = HashMap::new();
    for entry in save.pointer("/Profile/Inventory/Items").and_then(Value::as_array).into_iter().flatten() {
        let Some(id) = item_id(entry) else { continue };
        let count = entry.pointer("/Data/Count").and_then(Value::as_u64).unwrap_or(1);
        owned.insert(id.to_string(), count);
    }
    Ok(SaveSummary { profile_name, last_area, areas, items, owned })
}

pub fn apply(text: &str, plan: &Plan) -> Result<String, String> {
    let mut save: Value = serde_json::from_str(text).map_err(|e| format!("save is not valid JSON: {e}"))?;
    let list = virtual_items(&mut save)?;

    for change in &plan.items {
        let pos = list.iter().position(|e| item_id(e) == Some(change.item_id));
        match (change.progress, pos) {
            (0, Some(i)) => {
                list.remove(i);
            }
            (0, None) => {}
            (p, Some(i)) => {
                let data = list[i]["Data"].as_object_mut().ok_or("entry without Data")?;
                set_progress(data, p);
            }
            (p, None) => {
                let ty = if change.kind == "objective" { OBJECTIVE_TYPE } else { POI_TYPE };
                let mut data = Map::new();
                data.insert("ItemId".into(), json!(change.item_id));
                set_progress(&mut data, p);
                list.push(json!({ "Type": ty, "Data": Value::Object(data) }));
            }
        }
    }

    for change in &plan.areas {
        let pos = list
            .iter()
            .position(|e| entry_type(e) == AREA_TYPE && item_id(e) == Some(change.item_id));
        match (change.unlocked, pos) {
            (false, Some(i)) => {
                list.remove(i);
            }
            (false, None) => {}
            (true, Some(i)) => {
                let data = list[i]["Data"].as_object_mut().ok_or("entry without Data")?;
                data.insert("IsUnlocked".into(), json!(true));
                if let Some(rate) = change.completion_rate {
                    data.insert("CompletionRate".into(), json!(rate));
                }
            }
            (true, None) => {
                list.push(json!({
                    "Type": AREA_TYPE,
                    "Data": {
                        "ItemId": change.item_id,
                        "IsUnlocked": true,
                        "CompletionRate": change.completion_rate.unwrap_or(0.0),
                    }
                }));
            }
        }
    }

    if let Some(last) = plan.last_area {
        let rate = list
            .iter()
            .find(|e| entry_type(e) == AREA_TYPE && item_id(e) == Some(last))
            .and_then(|e| e.pointer("/Data/CompletionRate").and_then(Value::as_f64))
            .unwrap_or(0.0);
        if let Some(h) = save.get_mut("Header").and_then(Value::as_object_mut) {
            h.insert("LastArea".into(), json!(last));
            h.insert("LastAreaCompletionRate".into(), json!(rate));
        }
        if let Some(p) = save.get_mut("Profile").and_then(Value::as_object_mut) {
            p.insert("LastArea".into(), json!(last));
        }
    }

    if !plan.counts.is_empty() {
        let inv = inventory_items(&mut save)?;
        for change in &plan.counts {
            match inv.iter_mut().find(|e| item_id(e) == Some(change.item_id)) {
                Some(e) => {
                    e["Data"].as_object_mut().ok_or("entry without Data")?.insert("Count".into(), json!(change.count));
                }
                None => inv.push(
                    json!({ "Type": INVENTORY_TYPE, "Data": { "ItemId": change.item_id, "Count": change.count } }),
                ),
            }
        }
    }

    serde_json::to_string(&save).map_err(|e| e.to_string())
}

fn set_progress(data: &mut Map<String, Value>, progress: Progress) {
    if progress >= 2 {
        data.insert("State".into(), json!(2));
        data.insert("Completed".into(), json!(true));
    } else {
        data.insert("State".into(), json!(1));
        data.remove("Completed");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAVE: &str = r#"{"Header":{"Version":18,"LastArea":3,"LastAreaCompletionRate":0.5},
      "Profile":{"Name":"Player1","LastArea":3,"Inventory":{"Items":[
        {"Type":"VehicleItem, Assembly-CSharp","Data":{"ItemId":50,"Count":1,"MetersTravelled":7}},
        {"Type":"InventoryItem, Assembly-CSharp","Data":{"ItemId":60,"IsNew":true,"Count":500}}
      ],"VirtualItems":[
        {"Type":"AreaItem, Assembly-CSharp","Data":{"ItemId":1,"IsUnlocked":true,"CompletionRate":0.25,"Hours":14}},
        {"Type":"AreaItem, Assembly-CSharp","Data":{"ItemId":3,"IsUnlocked":true,"CompletionRate":0.5}},
        {"Type":"PointOfInterestData, Assembly-CSharp","Data":{"ItemId":10,"State":1}},
        {"Type":"ObjectiveData, Assembly-CSharp","Data":{"ItemId":11,"State":2,"Completed":true,"InteractionCount":3}},
        {"Type":"PointOfInterestData, Assembly-CSharp","Data":{"ItemId":30,"State":2,"Completed":true}},
        {"Type":"Mystery, Assembly-CSharp","Data":{"ItemId":99}}
      ]},"Extra":[1,2]}}"#;

    #[test]
    fn summary_reads_areas_and_items() {
        let s = summarize(SAVE).unwrap();
        assert_eq!(s.profile_name, "Player1");
        assert_eq!(s.last_area, Some(3));
        assert!(s.areas["1"].unlocked);
        assert_eq!(s.items["10"].progress, 1);
        assert_eq!(s.items["11"].progress, 2);
        assert_eq!(s.items["11"].kind, "objective");
        assert!(!s.items.contains_key("99"));
        assert_eq!(s.owned["50"], 1);
        assert_eq!(s.owned["60"], 500);
    }

    #[test]
    fn apply_sets_counts() {
        let plan = Plan {
            counts: vec![CountChange { item_id: 60, count: 1234 }, CountChange { item_id: 61, count: 5 }],
            ..Plan::default()
        };
        let out = apply(SAVE, &plan).unwrap();
        let s = summarize(&out).unwrap();
        assert_eq!(s.owned["60"], 1234);
        assert_eq!(s.owned["61"], 5);
        assert!(out.contains(r#"{"ItemId":60,"IsNew":true,"Count":1234}"#));
        assert!(out.contains(r#""MetersTravelled":7"#));
    }

    #[test]
    fn apply_updates_adds_removes_and_keeps_the_rest() {
        let plan = Plan {
            areas: vec![
                AreaChange { item_id: 1, unlocked: true, completion_rate: Some(1.0) },
                AreaChange { item_id: 3, unlocked: false, completion_rate: None },
                AreaChange { item_id: 5, unlocked: true, completion_rate: None },
            ],
            items: vec![
                ItemChange { item_id: 10, kind: "poi".into(), progress: 2 },
                ItemChange { item_id: 11, kind: "objective".into(), progress: 1 },
                ItemChange { item_id: 12, kind: "objective".into(), progress: 2 },
                ItemChange { item_id: 30, kind: "poi".into(), progress: 0 },
            ],
            last_area: Some(1),
            counts: vec![],
        };
        let out = apply(SAVE, &plan).unwrap();
        let v: Value = serde_json::from_str(&out).unwrap();
        let s = summarize(&out).unwrap();
        assert_eq!(s.items["10"].progress, 2);
        assert_eq!(s.items["11"].progress, 1);
        assert_eq!(s.items["12"].kind, "objective");
        assert!(!s.items.contains_key("30"));
        assert!(!s.areas.contains_key("3"));
        assert!(s.areas["5"].unlocked);
        assert_eq!(s.areas["1"].completion_rate, 1.0);
        // untouched data survives
        assert_eq!(v["Profile"]["Extra"], json!([1, 2]));
        assert!(out.contains(r#""Hours":14"#));
        assert!(out.contains(r#""InteractionCount":3"#));
        assert!(out.contains("Mystery"));
        assert_eq!(v["Header"]["LastArea"], json!(1));
        assert_eq!(v["Header"]["LastAreaCompletionRate"], json!(1.0));
        assert_eq!(v["Profile"]["LastArea"], json!(1));
        // key order is preserved
        assert!(out.starts_with(r#"{"Header":{"Version":18"#));
    }

    #[test]
    fn float_values_round_trip_unchanged() {
        let src = r#"{"Profile":{"Inventory":{"VirtualItems":[{"Type":"AreaItem, Assembly-CSharp","Data":{"ItemId":1,"IsUnlocked":true,"CompletionRate":0.241935477}}]}}}"#;
        let out = apply(src, &Plan::default()).unwrap();
        assert_eq!(out, src);
    }
}
