// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::collections::BTreeMap;

use regex::{Captures, Regex};
use serde::{Deserialize, Serialize};

pub const MAX_GROUPS: usize = 9;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Patch {
    #[serde(default)]
    pub plugin: String,
    pub find: String,
    pub replacements: Vec<Replacement>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Replacement {
    pub pattern: String,
    pub replace: String,
    #[serde(default)]
    pub global: bool,
}

impl Patch {
    pub fn new(find: impl Into<String>) -> Self {
        Self {
            plugin: String::new(),
            find: find.into(),
            replacements: Vec::new(),
        }
    }

    #[must_use]
    pub fn replace(mut self, pattern: impl Into<String>, replace: impl Into<String>) -> Self {
        self.replacements.push(Replacement {
            pattern: pattern.into(),
            replace: replace.into(),
            global: false,
        });
        self
    }

    #[must_use]
    pub fn replace_all(mut self, pattern: impl Into<String>, replace: impl Into<String>) -> Self {
        self.replacements.push(Replacement {
            pattern: pattern.into(),
            replace: replace.into(),
            global: true,
        });
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum PatchError {
    #[error("le texte `find` est vide")]
    EmptyFind,
    #[error("aucun remplacement défini")]
    NoReplacements,
    #[error("remplacement n°{position} : motif non portable ({reason})")]
    UnportablePattern { position: usize, reason: String },
    #[error("remplacement n°{position} : motif invalide ({reason})")]
    InvalidPattern { position: usize, reason: String },
    #[error("remplacement n°{position} : modèle de remplacement invalide ({reason})")]
    InvalidTemplate { position: usize, reason: String },
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Piece {
    Text(String),
    Group(usize),
}

#[derive(Debug, Clone)]
struct CompiledReplacement {
    regex: Regex,
    template: Vec<Piece>,
    global: bool,
}

#[derive(Debug, Clone)]
pub struct CompiledPatch {
    definition: Patch,
    replacements: Vec<CompiledReplacement>,
}

impl CompiledPatch {
    pub fn definition(&self) -> &Patch {
        &self.definition
    }

    fn apply(&self, source: &str) -> Option<String> {
        let mut current = source.to_owned();
        for r in &self.replacements {
            if !r.regex.is_match(&current) {
                return None;
            }
            let limit = if r.global { 0 } else { 1 };
            current = r
                .regex
                .replacen(&current, limit, |caps: &Captures<'_>| {
                    expand(&r.template, caps)
                })
                .into_owned();
        }
        Some(current)
    }
}

pub fn validate(patch: &Patch) -> Result<(), PatchError> {
    compile(patch).map(|_| ())
}

pub fn compile(patch: &Patch) -> Result<CompiledPatch, PatchError> {
    if patch.find.is_empty() {
        return Err(PatchError::EmptyFind);
    }
    if patch.replacements.is_empty() {
        return Err(PatchError::NoReplacements);
    }

    let mut replacements = Vec::with_capacity(patch.replacements.len());
    for (i, r) in patch.replacements.iter().enumerate() {
        let position = i + 1;
        check_portable(&r.pattern)
            .map_err(|reason| PatchError::UnportablePattern { position, reason })?;
        let regex = Regex::new(&r.pattern).map_err(|e| PatchError::InvalidPattern {
            position,
            reason: e.to_string(),
        })?;
        let groups = regex.captures_len() - 1;
        if groups > MAX_GROUPS {
            return Err(PatchError::UnportablePattern {
                position,
                reason: format!("{groups} groupes de capture, maximum {MAX_GROUPS}"),
            });
        }
        let template = parse_template(&r.replace, groups)
            .map_err(|reason| PatchError::InvalidTemplate { position, reason })?;
        replacements.push(CompiledReplacement {
            regex,
            template,
            global: r.global,
        });
    }

    Ok(CompiledPatch {
        definition: patch.clone(),
        replacements,
    })
}

fn check_portable(pattern: &str) -> Result<(), String> {
    let chars: Vec<char> = pattern.chars().collect();
    let hex = |from: usize, count: usize| {
        (from..from + count).all(|j| chars.get(j).is_some_and(char::is_ascii_hexdigit))
    };
    let mut in_class = false;
    let mut i = 0;

    while i < chars.len() {
        let c = chars[i];
        let next = chars.get(i + 1).copied();

        if c == '\\' {
            let Some(n) = next else {
                return Err("barre oblique inverse en fin de motif".into());
            };
            match n {
                'd' | 'D' | 'w' | 'W' | 's' | 'S' | 'n' | 'r' | 't' | 'f' | 'v' => {}
                'b' | 'B' if !in_class => {}
                'x' => {
                    if !hex(i + 2, 2) {
                        return Err("`\\x` doit être suivi de 2 chiffres hexadécimaux".into());
                    }
                    i += 2;
                }
                'u' => {
                    if !hex(i + 2, 4) {
                        return Err("`\\u` doit être suivi de 4 chiffres hexadécimaux".into());
                    }
                    i += 4;
                }
                '<' | '>' => return Err(format!("échappement `\\{n}` ambigu")),
                p if p.is_ascii_punctuation() => {}
                other => return Err(format!("échappement `\\{other}` non pris en charge")),
            }
            i += 2;
            continue;
        }

        if in_class {
            match c {
                '[' => return Err("`[` doit être échappé dans une classe".into()),
                ']' => in_class = false,
                '&' | '-' | '~' if next == Some(c) => {
                    return Err(format!("`{c}{c}` interdit dans une classe"));
                }
                _ => {}
            }
            i += 1;
            continue;
        }

        match c {
            '[' => {
                in_class = true;
                let mut j = i + 1;
                if chars.get(j) == Some(&'^') {
                    j += 1;
                }
                if chars.get(j) == Some(&']') {
                    return Err("une classe ne peut pas commencer par `]`".into());
                }
                i = j;
                continue;
            }
            '(' if next == Some('?') => match chars.get(i + 2) {
                Some(':') => {}
                Some('<') if !matches!(chars.get(i + 3), Some('=' | '!')) => {}
                _ => return Err("seuls `(?:…)` et `(?<nom>…)` sont autorisés".into()),
            },
            '{' => {
                let mut j = i + 1;
                let start = j;
                while chars.get(j).is_some_and(char::is_ascii_digit) {
                    j += 1;
                }
                if j == start {
                    return Err("`{` doit être échappé (`\\{`) hors quantificateur".into());
                }
                if chars.get(j) == Some(&',') {
                    j += 1;
                    while chars.get(j).is_some_and(char::is_ascii_digit) {
                        j += 1;
                    }
                }
                if chars.get(j) != Some(&'}') {
                    return Err("quantificateur `{…}` mal formé".into());
                }
                i = j + 1;
                continue;
            }
            '}' => return Err("`}` doit être échappé (`\\}`)".into()),
            _ => {}
        }
        i += 1;
    }

    if in_class {
        return Err("classe `[…]` non fermée".into());
    }
    Ok(())
}

fn parse_template(template: &str, groups: usize) -> Result<Vec<Piece>, String> {
    let mut pieces = Vec::new();
    let mut text = String::new();
    let mut chars = template.chars();

    while let Some(c) = chars.next() {
        if c != '$' {
            text.push(c);
            continue;
        }
        let group = match chars.next() {
            Some('$') => {
                text.push('$');
                continue;
            }
            Some('&') => 0,
            Some(d @ '1'..='9') => d as usize - '0' as usize,
            Some(other) => {
                return Err(format!(
                    "séquence `${other}` inconnue (autorisées : $1 à $9, $&, $$)"
                ));
            }
            None => return Err("`$` final : écrire `$$` pour un dollar".into()),
        };
        if group > groups {
            return Err(format!(
                "`${group}` mais le motif n'a que {groups} groupe(s)"
            ));
        }
        if !text.is_empty() {
            pieces.push(Piece::Text(std::mem::take(&mut text)));
        }
        pieces.push(Piece::Group(group));
    }
    if !text.is_empty() {
        pieces.push(Piece::Text(text));
    }
    Ok(pieces)
}

fn expand(template: &[Piece], caps: &Captures<'_>) -> String {
    let mut out = String::new();
    for piece in template {
        match piece {
            Piece::Text(t) => out.push_str(t),
            Piece::Group(n) => {
                if let Some(m) = caps.get(*n) {
                    out.push_str(m.as_str());
                }
            }
        }
    }
    out
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum PatchStatus {
    Applied { module: String },
    NotFound,
    Ambiguous { modules: Vec<String> },
    ReplacementFailed { module: String },
    Invalid { reason: String },
}

impl PatchStatus {
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Applied { .. } => "applied",
            Self::NotFound => "not_found",
            Self::Ambiguous { .. } => "ambiguous",
            Self::ReplacementFailed { .. } => "replacement_failed",
            Self::Invalid { .. } => "invalid",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PatchReport {
    pub plugin: String,
    pub find: String,
    #[serde(flatten)]
    pub status: PatchStatus,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Outcome {
    pub reports: Vec<PatchReport>,
    pub patched: BTreeMap<String, String>,
}

pub fn run(patches: &[Patch], modules: &[(&str, &str)]) -> Outcome {
    let mut outcome = Outcome::default();

    for patch in patches {
        let status = match compile(patch) {
            Err(e) => PatchStatus::Invalid {
                reason: e.to_string(),
            },
            Ok(compiled) => {
                let hits: Vec<(&str, &str)> = modules
                    .iter()
                    .copied()
                    .filter(|(_, src)| src.contains(patch.find.as_str()))
                    .collect();
                match hits.as_slice() {
                    [] => PatchStatus::NotFound,
                    [(id, original)] => {
                        let result = {
                            let current =
                                outcome.patched.get(*id).map_or(*original, String::as_str);
                            compiled.apply(current)
                        };
                        match result {
                            Some(code) => {
                                outcome.patched.insert((*id).to_owned(), code);
                                PatchStatus::Applied {
                                    module: (*id).to_owned(),
                                }
                            }
                            None => PatchStatus::ReplacementFailed {
                                module: (*id).to_owned(),
                            },
                        }
                    }
                    many => PatchStatus::Ambiguous {
                        modules: many.iter().map(|(id, _)| (*id).to_owned()).collect(),
                    },
                }
            }
        };
        outcome.reports.push(PatchReport {
            plugin: patch.plugin.clone(),
            find: patch.find.clone(),
            status,
        });
    }
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unportable(pattern: &str) -> bool {
        matches!(
            validate(&Patch::new("x").replace(pattern, "")),
            Err(PatchError::UnportablePattern { .. })
        )
    }

    #[test]
    fn portable_patterns_are_accepted() {
        for p in [
            r#"return"(\w+)""#,
            r"\.isStaff\(\)",
            r"a{2}b{1,}c{1,3}",
            r"(?:foo|bar)(?<name>\d+)",
            r"[a-z\]\-]+",
            r"\x41\u0042",
            r"\{\}",
        ] {
            assert!(validate(&Patch::new("x").replace(p, "")).is_ok(), "{p}");
        }
    }

    #[test]
    fn unportable_patterns_are_refused() {
        for p in [
            "(?i)abc",
            r"\<foo",
            r"\pL",
            r"\A",
            "[[:alpha:]]",
            "[a&&b]",
            "[]a]",
            "a{",
            "a}",
            r"\x{41}",
            "[abc",
            r"(?=x)",
            r"\",
        ] {
            assert!(unportable(p), "{p}");
        }
    }

    #[test]
    fn template_rules() {
        let ok = |t: &str| validate(&Patch::new("x").replace("(a)(b)", t)).is_ok();
        assert!(ok("$1$2$&$$"));
        assert!(!ok("$0"));
        assert!(!ok("$3"));
        assert!(!ok("$<n>"));
        assert!(!ok("fin$"));
    }

    #[test]
    fn too_many_groups_is_refused() {
        assert!(unportable("(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)"));
    }

    #[test]
    fn empty_find_and_no_replacement() {
        assert_eq!(
            validate(&Patch::new("").replace("a", "b")),
            Err(PatchError::EmptyFind)
        );
        assert_eq!(validate(&Patch::new("a")), Err(PatchError::NoReplacements));
    }
}
