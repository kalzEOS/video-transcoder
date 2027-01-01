//! The graphics card VAAPI and Quick Sync encoders run on, when the user picks
//! one. Card listing and naming adapted from obelisk-complex/histv-universal
//! v3.0.0-dev.1 (GPL-3.0).
#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

use crate::encoder::{self, EncoderInfo};
use crate::events::EventSink;
use serde::Serialize;
use std::path::Path;

/// One graphics card with a DRI render node.
#[derive(Debug, Clone, Serialize)]
pub struct Card {
    /// The PCI address, which stays the same between starts; the node name
    /// for a card without one. This is what the setting stores.
    pub id: String,
    pub name: String,
    #[serde(skip)]
    pub node: String,
}

/// Where the PCI ID list is kept, by distribution.
const PCI_IDS: &[&str] = &[
    "/usr/share/hwdata/pci.ids",
    "/usr/share/misc/pci.ids",
    "/usr/share/pci.ids",
];

/// The cards in this computer. Empty outside Linux.
pub fn cards() -> Vec<Card> {
    #[cfg(target_os = "linux")]
    return cards_from(
        &encoder::find_dri_render_nodes_in(Path::new("/dev/dri")),
        Path::new("/sys/class/drm"),
        &pci_ids(),
    );
    #[cfg(not(target_os = "linux"))]
    Vec::new()
}

/// Move VAAPI and Quick Sync encoders onto the chosen card. An encoder that
/// card cannot run stays where automatic detection put it.
pub async fn apply(encoders: &mut Vec<EncoderInfo>, wanted: &str, sink: &dyn EventSink) {
    if wanted.is_empty() {
        return;
    }
    let cards = cards();
    let Some(card) = cards.iter().find(|c| c.id == wanted) else {
        sink.log("WARNING: The chosen graphics card was not found; choosing automatically");
        return;
    };
    let mut unusable = Vec::new();
    for found in encoders.iter_mut() {
        if !encoder::is_vaapi_encoder(&found.name) && !encoder::is_qsv_encoder(&found.name) {
            continue;
        }
        if found.render_device.as_deref() == Some(card.node.as_str()) {
            continue;
        }
        match encoder::test_encode(&found.name, Some(&card.node), false).await {
            Ok(()) => found.render_device = Some(card.node.clone()),
            Err(_) => {
                unusable.push(found.name.clone());
                sink.log(&format!("{} does not work on {}", found.name, card.name));
            }
        }
    }
    if card.name.starts_with("NVIDIA") {
        leave_to_nvenc(encoders, &unusable);
    }
    sink.log(&format!("Graphics card: {}", card.name));
}

/// VAAPI and Quick Sync rank ahead of NVENC, so one that cannot run on a chosen
/// NVIDIA card has to go, or the other card would go on encoding.
fn leave_to_nvenc(encoders: &mut Vec<EncoderInfo>, unusable: &[String]) {
    let family = |name: &str| name.split('_').next().unwrap_or_default().to_string();
    let nvenc: Vec<String> = encoders
        .iter()
        .filter(|e| e.name.ends_with("_nvenc"))
        .map(|e| family(&e.name))
        .collect();
    encoders.retain(|e| !(unusable.contains(&e.name) && nvenc.contains(&family(&e.name))));
}

/// The cards behind `nodes` (render node paths, preferred first).
pub fn cards_from(nodes: &[String], sysfs: &Path, pci_ids: &str) -> Vec<Card> {
    let mut cards: Vec<Card> = nodes
        .iter()
        .map(|node| {
            let file = Path::new(node)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let device_dir = sysfs.join(&file).join("device");
            let read = |name: &str| {
                std::fs::read_to_string(device_dir.join(name))
                    .ok()
                    .map(|v| v.trim().to_string())
            };
            let hex = |name: &str| {
                read(name)
                    .and_then(|v| u16::from_str_radix(v.trim_start_matches("0x"), 16).ok())
                    .unwrap_or(0)
            };
            let (vendor, device) = (hex("vendor"), hex("device"));
            let id = std::fs::canonicalize(&device_dir)
                .ok()
                .and_then(|p| Some(p.file_name()?.to_string_lossy().into_owned()))
                .filter(|n| is_pci_address(n))
                .unwrap_or(file);
            let maker = match vendor {
                0x1002 => "AMD",
                0x10de => "NVIDIA",
                0x8086 => "Intel",
                _ => "",
            };
            let model = read("product_name")
                .filter(|n| !n.is_empty())
                .or_else(|| pci_name(pci_ids, vendor, device));
            let name = match (maker, model) {
                ("", Some(model)) => model,
                ("", None) => "Graphics card".to_string(),
                (maker, Some(model)) if model.starts_with(maker) => model,
                (maker, Some(model)) => format!("{maker} {model}"),
                (maker, None) => format!("{maker} graphics card"),
            };
            Card {
                id,
                name,
                node: node.clone(),
            }
        })
        .collect();
    // Two of the same model are told apart by where they sit.
    let names: Vec<String> = cards.iter().map(|c| c.name.clone()).collect();
    for card in &mut cards {
        if names.iter().filter(|n| **n == card.name).count() > 1 {
            card.name = format!("{} ({})", card.name, card.id);
        }
    }
    cards
}

/// The system's PCI ID list, or nothing.
pub fn pci_ids() -> String {
    PCI_IDS
        .iter()
        .find_map(|p| std::fs::read(p).ok())
        .map(|b| String::from_utf8_lossy(&b).into_owned())
        .unwrap_or_default()
}

fn is_pci_address(name: &str) -> bool {
    name.len() >= 12
        && name.matches(':').count() == 2
        && name.contains('.')
        && name
            .chars()
            .all(|c| c.is_ascii_hexdigit() || c == ':' || c == '.')
}

/// The model name of `vendor`:`device` in a `pci.ids` file: the part in
/// square brackets, which is the name on the box, where there is one.
fn pci_name(pci_ids: &str, vendor: u16, device: u16) -> Option<String> {
    let vendor = format!("{vendor:04x} ");
    let device = format!("\t{device:04x} ");
    let name = pci_ids
        .lines()
        .skip_while(|l| !l.starts_with(&vendor))
        .skip(1)
        .take_while(|l| l.starts_with('\t') || l.starts_with('#') || l.is_empty())
        .find_map(|l| l.strip_prefix(&device))?
        .trim();
    let marketed = name
        .split_once('[')
        .and_then(|(_, rest)| rest.rsplit_once(']'))
        .map(|(inside, _)| inside);
    Some(marketed.unwrap_or(name).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_encoder_the_nvidia_card_cannot_run_gives_way_to_nvenc() {
        let encoder = |name: &str| EncoderInfo {
            name: name.into(),
            codec_family: String::new(),
            is_hardware: true,
            render_device: None,
        };
        let mut encoders = ["hevc_vaapi", "hevc_nvenc", "h264_vaapi"]
            .map(encoder)
            .to_vec();
        leave_to_nvenc(&mut encoders, &["hevc_vaapi".into(), "h264_vaapi".into()]);
        let names: Vec<_> = encoders.iter().map(|e| e.name.as_str()).collect();
        // With no NVENC for H.264, the other card's encoder is still better than none.
        assert_eq!(names, ["hevc_nvenc", "h264_vaapi"]);
    }

    #[test]
    fn cards_are_named_and_identical_models_told_apart() {
        let sysfs = tempfile::tempdir().unwrap();
        for node in ["renderD128", "renderD129"] {
            let device = sysfs.path().join(node).join("device");
            std::fs::create_dir_all(&device).unwrap();
            std::fs::write(device.join("vendor"), "0x1002\n").unwrap();
            std::fs::write(device.join("device"), "0x7550\n").unwrap();
        }
        let ids = "1002  AMD\n\t7550  Navi 48 [Radeon RX 9070]\n";
        let nodes = ["/dev/dri/renderD128".into(), "/dev/dri/renderD129".into()];
        let cards = cards_from(&nodes, sysfs.path(), ids);
        assert_eq!(cards[0].name, "AMD Radeon RX 9070 (renderD128)");
        assert_eq!(cards[1].name, "AMD Radeon RX 9070 (renderD129)");
        assert_eq!(cards[1].node, "/dev/dri/renderD129");
    }
}
