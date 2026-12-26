// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::f32::consts::PI;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use ab_glyph::{Font, FontVec, PxScale, point};
use tauri::image::Image;
use tauri::{UserAttentionType, WebviewWindow, WindowEvent};

use crate::journal::log_warning;

const RED: [f32; 3] = [243.0, 90.0, 90.0];
const WHITE: [f32; 3] = [255.0, 255.0, 255.0];
const SS: usize = 8;

const DISK_RADIUS: f32 = 7.0 / 16.0;
const UNREAD_RADIUS: f32 = 3.0 / 16.0;
const DIGIT_HEIGHT: f32 = 22.5 / 48.0;
const BASELINE: f32 = 36.0 / 48.0;
const NINE_LEFT: f32 = 8.0 / 48.0;
const PLUS_CENTER: (f32, f32) = (34.5 / 48.0, 22.5 / 48.0);
const PLUS_HALF: f32 = 7.5 / 48.0;
const PLUS_STROKE: f32 = 3.0 / 48.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Badge {
    None,
    Unread,
    Mentions(u32),
}

pub fn parse_title(title: &str) -> Badge {
    let title = title.trim_start();
    if let Some(rest) = title.strip_prefix('(')
        && let Some(end) = rest.find(')')
    {
        let number = rest[..end].trim().trim_end_matches('+');
        if (1..=6).contains(&number.len())
            && number.bytes().all(|b| b.is_ascii_digit())
            && let Ok(n) = number.parse::<u32>()
            && n > 0
        {
            return Badge::Mentions(n);
        }
    }
    if title.starts_with('•') || title.starts_with('●') {
        return Badge::Unread;
    }
    Badge::None
}

pub fn overlay_size(scale_factor: f64) -> u32 {
    ((16.0 * scale_factor).round() as u32).clamp(16, 64)
}

pub fn load_system_font() -> Option<FontVec> {
    let windir = std::env::var_os("WINDIR").or_else(|| std::env::var_os("SystemRoot"))?;
    let path = PathBuf::from(windir).join("Fonts").join("seguisb.ttf");
    let bytes = std::fs::read(path).ok()?;
    FontVec::try_from_vec(bytes).ok()
}

fn coverage(size: usize, inside: impl Fn(f32, f32) -> bool) -> Vec<f32> {
    let mut out = vec![0.0_f32; size * size];
    for y in 0..size {
        for x in 0..size {
            let mut hits = 0;
            for sy in 0..SS {
                for sx in 0..SS {
                    let px = x as f32 + (sx as f32 + 0.5) / SS as f32;
                    let py = y as f32 + (sy as f32 + 0.5) / SS as f32;
                    if inside(px, py) {
                        hits += 1;
                    }
                }
            }
            out[y * size + x] = hits as f32 / (SS * SS) as f32;
        }
    }
    out
}

fn compose(size: usize, white: &[f32]) -> Vec<u8> {
    let c = size as f32 / 2.0;
    let r = size as f32 * DISK_RADIUS;
    let disk = coverage(size, |x, y| (x - c).powi(2) + (y - c).powi(2) <= r * r);
    let mut out = vec![0_u8; size * size * 4];
    for i in 0..size * size {
        if disk[i] <= 0.0 {
            continue;
        }
        let w = white[i].clamp(0.0, 1.0);
        for ch in 0..3 {
            out[i * 4 + ch] = (RED[ch] * (1.0 - w) + WHITE[ch] * w).round() as u8;
        }
        out[i * 4 + 3] = (disk[i] * 255.0).round() as u8;
    }
    out
}

pub fn render_unread(size: u32) -> Vec<u8> {
    let n = size as usize;
    let c = size as f32 / 2.0;
    let r = size as f32 * UNREAD_RADIUS;
    let dot = coverage(n, |x, y| (x - c).powi(2) + (y - c).powi(2) <= r * r);
    compose(n, &dot)
}

pub fn render_mentions(count: u32, size: u32, font: Option<&FontVec>) -> Vec<u8> {
    let n = size as usize;
    let more = count > 9;
    let digit = char::from(b'0' + count.min(9) as u8);
    let place = Placement::new(size, more);
    let mut white = font
        .and_then(|f| font_digit(digit, n, place, f))
        .unwrap_or_else(|| vector_digit(digit, n, place));
    if more {
        for (w, p) in white.iter_mut().zip(plus_sign(n)) {
            *w += p;
        }
    }
    compose(n, &white)
}

fn plus_sign(size: usize) -> Vec<f32> {
    let s = size as f32;
    let stroke = (PLUS_STROKE * s).round().max(1.0);
    let start = |center: f32| (center * s - stroke / 2.0).round();
    let (x0, y0) = (start(PLUS_CENTER.0), start(PLUS_CENTER.1));
    let (cx, cy) = (x0 + stroke / 2.0, y0 + stroke / 2.0);
    let half = PLUS_HALF * s;
    coverage(size, |x, y| {
        let vertical = (x0..x0 + stroke).contains(&x) && (y - cy).abs() <= half;
        let horizontal = (y0..y0 + stroke).contains(&y) && (x - cx).abs() <= half;
        vertical || horizontal
    })
}

#[derive(Clone, Copy)]
struct Placement {
    height: f32,
    baseline: f32,
    left: Option<f32>,
}

impl Placement {
    fn new(size: u32, more: bool) -> Self {
        let s = size as f32;
        Self {
            height: (DIGIT_HEIGHT * s).round(),
            baseline: (BASELINE * s).round(),
            left: more.then_some(NINE_LEFT * s),
        }
    }

    fn x(&self, size: usize, width: f32) -> f32 {
        self.left.unwrap_or((size as f32 - width) / 2.0)
    }
}

pub fn render(badge: Badge, size: u32, font: Option<&FontVec>) -> Option<Vec<u8>> {
    match badge {
        Badge::None => None,
        Badge::Unread => Some(render_unread(size)),
        Badge::Mentions(count) => Some(render_mentions(count, size, font)),
    }
}

fn font_digit(digit: char, size: usize, place: Placement, font: &FontVec) -> Option<Vec<f32>> {
    let k = place.height / font.outline(font.glyph_id('7'))?.bounds.min.y;
    let scale = PxScale::from(k * font.height_unscaled());
    let id = font.glyph_id(digit);
    let bounds = font.outline(id)?.bounds;
    let (left, right) = (bounds.min.x * k, bounds.max.x * k);
    let x = place.x(size, right - left) - left;
    let outline =
        font.outline_glyph(id.with_scale_and_position(scale, point(x, place.baseline)))?;

    let mut white = vec![0.0_f32; size * size];
    let b = outline.px_bounds();
    outline.draw(|gx, gy, cov| {
        let (x, y) = (b.min.x + gx as f32, b.min.y + gy as f32);
        if x >= 0.0 && y >= 0.0 && x < size as f32 && y < size as f32 {
            white[y as usize * size + x as usize] += cov;
        }
    });
    Some(white)
}

const GLYPH_W: f32 = 6.0;
const GLYPH_H: f32 = 10.0;
const STROKE: f32 = 1.5;

type Polyline = Vec<(f32, f32)>;

fn arc(cx: f32, cy: f32, rx: f32, ry: f32, a0: f32, a1: f32) -> Polyline {
    let steps = (((a1 - a0).abs() / 10.0).ceil() as usize).max(2);
    (0..=steps)
        .map(|i| {
            let a = (a0 + (a1 - a0) * i as f32 / steps as f32) * PI / 180.0;
            (cx + rx * a.cos(), cy + ry * a.sin())
        })
        .collect()
}

fn join(mut a: Polyline, b: Polyline) -> Polyline {
    a.extend(b);
    a
}

fn glyph(c: char) -> Vec<Polyline> {
    match c {
        '0' => vec![arc(3.0, 5.0, 2.45, 4.3, 0.0, 360.0)],
        '1' => vec![vec![(1.2, 2.2), (3.6, 0.7), (3.6, 9.3)]],
        '2' => vec![join(
            arc(3.0, 3.1, 2.4, 2.4, 190.0, 385.0),
            vec![(0.8, 9.3), (5.4, 9.3)],
        )],
        '3' => vec![
            arc(3.0, 2.85, 2.2, 2.15, 200.0, 450.0),
            arc(3.0, 7.05, 2.45, 2.25, 270.0, 520.0),
        ],
        '4' => vec![vec![(4.4, 9.3), (4.4, 0.7), (0.6, 6.8), (5.6, 6.8)]],
        '5' => vec![join(
            vec![(5.2, 0.7), (1.4, 0.7), (1.0, 4.6)],
            arc(3.0, 6.75, 2.5, 2.55, 220.0, 515.0),
        )],
        '6' => vec![
            arc(3.0, 6.75, 2.45, 2.55, 0.0, 360.0),
            arc(5.3, 6.75, 4.75, 6.05, 180.0, 262.0),
        ],
        '7' => vec![vec![(0.7, 0.7), (5.4, 0.7), (2.2, 9.3)]],
        '8' => vec![
            arc(3.0, 2.8, 2.05, 2.1, 0.0, 360.0),
            arc(3.0, 7.0, 2.45, 2.3, 0.0, 360.0),
        ],
        '9' => vec![
            arc(3.0, 3.25, 2.45, 2.55, 0.0, 360.0),
            arc(0.7, 3.25, 4.75, 6.05, 0.0, 82.0),
        ],
        _ => Vec::new(),
    }
}

#[derive(Clone, Copy)]
struct Segment {
    ax: f32,
    ay: f32,
    bx: f32,
    by: f32,
}

impl Segment {
    fn distance_sq(&self, px: f32, py: f32) -> f32 {
        let (dx, dy) = (self.bx - self.ax, self.by - self.ay);
        let len_sq = dx * dx + dy * dy;
        let t = if len_sq == 0.0 {
            0.0
        } else {
            (((px - self.ax) * dx + (py - self.ay) * dy) / len_sq).clamp(0.0, 1.0)
        };
        let (cx, cy) = (self.ax + t * dx - px, self.ay + t * dy - py);
        cx * cx + cy * cy
    }
}

fn vector_layout(digit: char, size: usize, place: Placement) -> (Vec<Segment>, f32) {
    let scale = place.height / GLYPH_H;
    let x = place.x(size, GLYPH_W * scale);
    let y = place.baseline - place.height;
    let mut segments = Vec::new();
    for line in glyph(digit) {
        for pair in line.windows(2) {
            segments.push(Segment {
                ax: x + pair[0].0 * scale,
                ay: y + pair[0].1 * scale,
                bx: x + pair[1].0 * scale,
                by: y + pair[1].1 * scale,
            });
        }
    }
    (segments, STROKE * scale / 2.0)
}

fn vector_digit(digit: char, size: usize, place: Placement) -> Vec<f32> {
    let (segments, half) = vector_layout(digit, size, place);
    let half_sq = half * half;
    coverage(size, |x, y| {
        segments.iter().any(|s| s.distance_sq(x, y) <= half_sq)
    })
}

pub struct Taskbar {
    badge: bool,
    flash: bool,
    font: Option<FontVec>,
    mentions: Mutex<Option<u32>>,
    shown: Mutex<(Badge, u32)>,
}

impl Taskbar {
    pub fn new(badge: bool, flash: bool) -> Option<Arc<Self>> {
        if !badge && !flash {
            return None;
        }
        let font = if badge { load_system_font() } else { None };
        if badge && font.is_none() {
            log_warning!("Segoe UI Semibold introuvable : chiffres de secours pour la pastille.");
        }
        Some(Arc::new(Self {
            badge,
            flash,
            font,
            mentions: Mutex::new(None),
            shown: Mutex::new((Badge::None, 0)),
        }))
    }

    pub fn title_changed(&self, window: &WebviewWindow, title: &str) {
        let arrived = self
            .mentions
            .lock()
            .is_ok_and(|mut mentions| mention_arrived(&mut mentions, title));
        if self.flash && arrived {
            let attention = Some(UserAttentionType::Informational);
            if let Err(error) = window.request_user_attention(attention) {
                log_warning!("clignotement de l'icône impossible : {error}");
            }
        }
        let size = overlay_size(window.scale_factor().unwrap_or(1.0));
        self.update(window, |_| (parse_title(title), size), false);
    }

    pub fn window_event(&self, window: &WebviewWindow, event: &WindowEvent) {
        match event {
            WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
                let size = overlay_size(*scale_factor);
                self.update(window, |(badge, _)| (badge, size), false);
            }
            WindowEvent::Focused(true) => self.update(window, |shown| shown, true),
            _ => {}
        }
    }

    fn update(
        &self,
        window: &WebviewWindow,
        next: impl FnOnce((Badge, u32)) -> (Badge, u32),
        force: bool,
    ) {
        if !self.badge {
            return;
        }
        let Ok(mut shown) = self.shown.lock() else {
            return;
        };
        let (badge, size) = next(*shown);
        if !needs_update(*shown, (badge, size), force) {
            return;
        }
        *shown = (badge, size);

        let icon = render(badge, size, self.font.as_ref()).map(|p| Image::new_owned(p, size, size));
        if let Err(error) = window.set_overlay_icon(icon) {
            log_warning!("pastille de la barre des tâches impossible : {error}");
        }
    }
}

fn mention_arrived(last: &mut Option<u32>, title: &str) -> bool {
    let count = title.contains('|').then(|| match parse_title(title) {
        Badge::Mentions(n) => n,
        Badge::None | Badge::Unread => 0,
    });
    let arrived = matches!((*last, count), (Some(before), Some(now)) if now > before);
    *last = count;
    arrived
}

fn needs_update(shown: (Badge, u32), next: (Badge, u32), force: bool) -> bool {
    shown != next || (force && next.0 != Badge::None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles() {
        assert_eq!(parse_title("(3) Discord | #général"), Badge::Mentions(3));
        assert_eq!(parse_title("  (12) Discord"), Badge::Mentions(12));
        assert_eq!(parse_title("(99+) Discord"), Badge::Mentions(99));
        assert_eq!(parse_title("• Discord | Amis"), Badge::Unread);
        assert_eq!(parse_title("Discord | Amis"), Badge::None);
        assert_eq!(parse_title("(0) Discord"), Badge::None);
        assert_eq!(parse_title("(abc) Discord"), Badge::None);
        assert_eq!(parse_title("(9999999) Discord"), Badge::None);
        assert_eq!(parse_title("(-1) Discord"), Badge::None);
        assert_eq!(parse_title("("), Badge::None);
        assert_eq!(parse_title(""), Badge::None);
    }

    #[test]
    fn overlay_sizes() {
        assert_eq!(overlay_size(1.0), 16);
        assert_eq!(overlay_size(1.25), 20);
        assert_eq!(overlay_size(1.5), 24);
        assert_eq!(overlay_size(2.0), 32);
        assert_eq!(overlay_size(10.0), 64);
    }

    fn pixel(p: &[u8], size: u32, x: u32, y: u32) -> [u8; 4] {
        let o = ((y * size + x) * 4) as usize;
        [p[o], p[o + 1], p[o + 2], p[o + 3]]
    }

    fn check_mentions(font: Option<&FontVec>) {
        for size in [16, 20, 24, 32] {
            for count in 1..=12 {
                let p = render_mentions(count, size, font);
                assert_eq!(p.len(), (size * size * 4) as usize);
                assert_eq!(pixel(&p, size, 0, 0)[3], 0, "{size}px {count}");
                assert_eq!(
                    pixel(&p, size, size - 1, size - 1)[3],
                    0,
                    "{size}px {count}"
                );
                assert_eq!(
                    pixel(&p, size, size / 8, size / 2),
                    [243, 90, 90, 255],
                    "{size}px {count}"
                );
                let bright = p.chunks(4).filter(|c| c[3] == 255 && c[1] > 200).count();
                assert!(bright >= 3, "{size}px, {count} : chiffre invisible");
            }
            let images: Vec<Vec<u8>> = (1..=10).map(|c| render_mentions(c, size, font)).collect();
            for i in 0..images.len() {
                for j in i + 1..images.len() {
                    assert_ne!(images[i], images[j], "{size}px : {} et {}", i + 1, j + 1);
                }
            }
            assert_eq!(
                render_mentions(10, size, font),
                render_mentions(500, size, font)
            );
        }
    }

    #[test]
    fn mentions_with_fallback_digits() {
        check_mentions(None);
    }

    #[test]
    fn mentions_with_system_font() {
        if let Some(font) = load_system_font() {
            check_mentions(Some(&font));
        }
    }

    #[test]
    fn disk_matches_the_official_one() {
        let p = render_unread(16);
        let alpha: Vec<u8> = (0..8).map(|x| pixel(&p, 16, x, 1)[3]).collect();
        let official = [0, 0, 0, 0, 0x17, 0x83, 0xCF, 0xF3];
        for (ours, theirs) in alpha.iter().zip(official) {
            assert!(ours.abs_diff(theirs) <= 24, "{alpha:?} / {official:?}");
        }
        assert!((0..16).all(|i| pixel(&p, 16, i, 0)[3] == 0 && pixel(&p, 16, 0, i)[3] == 0));
        assert_eq!(pixel(&p, 16, 2, 8), [243, 90, 90, 255]);
    }

    #[test]
    fn plus_sign_matches_the_official_one() {
        let p = plus_sign(16);
        for y in 0..16 {
            for x in 0..16 {
                let on = (x == 11 && (5..10).contains(&y)) || (y == 7 && (9..14).contains(&x));
                assert_eq!(p[y * 16 + x], f32::from(u8::from(on)), "({x}, {y})");
            }
        }
    }

    #[test]
    fn digits_sit_on_the_official_rows() {
        let Some(font) = load_system_font() else {
            return;
        };
        for count in 1..=10 {
            let p = render_mentions(count, 16, Some(&font));
            let green = |y: u32| (0..9).map(|x| pixel(&p, 16, x, y)[1]).max().unwrap_or(0);
            assert!(green(4) > 150 && green(11) > 150, "{count} trop petit");
            assert!(green(3) < 130 && green(12) < 130, "{count} trop grand");
        }
    }

    #[test]
    fn unread_badge_has_a_white_dot() {
        for size in [16, 20, 24, 32] {
            let p = render_unread(size);
            let c = size / 2;
            assert_eq!(pixel(&p, size, 0, 0)[3], 0);
            assert_eq!(pixel(&p, size, c, c), [255, 255, 255, 255]);
            assert_eq!(pixel(&p, size, c + size / 4, c), [243, 90, 90, 255]);
        }
    }

    #[test]
    fn icon_is_replaced_only_when_useful() {
        let three = (Badge::Mentions(3), 20);
        assert!(!needs_update(three, three, false));
        assert!(needs_update(three, (Badge::Mentions(4), 20), false));
        assert!(needs_update(three, (Badge::Mentions(3), 24), false));
        assert!(needs_update(three, (Badge::None, 20), false));
        assert!(needs_update(three, three, true));
        assert!(!needs_update((Badge::None, 20), (Badge::None, 20), true));
    }

    #[test]
    fn only_a_new_mention_asks_for_attention() {
        let mut last = None;
        for (title, expected) in [
            ("", false),
            ("Discord", false),
            ("(5) Discord | Amis", false),
            ("(5) Discord | #général", false),
            ("(6) Discord | #général", true),
            ("(2) Discord | Amis", false),
            ("Discord | Amis", false),
            ("• Discord | Amis", false),
            ("(1) Discord | Amis", true),
            ("(10) Discord | Amis", true),
            ("(11) Discord | Amis", true),
            ("Discord", false),
            ("(11) Discord | Amis", false),
        ] {
            assert_eq!(mention_arrived(&mut last, title), expected, "{title}");
        }
    }

    #[test]
    fn nothing_to_do_when_both_options_are_off() {
        assert!(Taskbar::new(false, false).is_none());
        assert!(Taskbar::new(false, true).is_some_and(|t| t.font.is_none()));
    }

    #[test]
    fn fallback_digits_stay_inside_the_disk() {
        for size in [16, 20, 24, 32] {
            let c = size as f32 / 2.0;
            for (digit, more) in ('1'..='9').map(|d| (d, false)).chain([('9', true)]) {
                let (segments, half) =
                    vector_layout(digit, size, Placement::new(size as u32, more));
                for s in segments {
                    for (x, y) in [(s.ax, s.ay), (s.bx, s.by)] {
                        let d = ((x - c).powi(2) + (y - c).powi(2)).sqrt() + half;
                        assert!(d < size as f32 * DISK_RADIUS, "« {digit} » à {size}px");
                    }
                }
            }
        }
    }
}
