// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use spellkit::Checker;
use tokio::sync::oneshot;

const MAX_LANGUAGES: usize = 4;
const MAX_SUGGESTIONS: usize = 5;
const MAX_WORD: usize = 64;

fn base(language: &str) -> &str {
    language.split('-').next().unwrap_or(language)
}

fn choose(asked: &[String], available: &[String]) -> Vec<String> {
    let available: Vec<&String> = available
        .iter()
        .filter(|language| !language.contains("-x-"))
        .collect();
    let mut chosen: Vec<String> = Vec::new();
    for wanted in asked {
        let base = base(wanted);
        if chosen.len() == MAX_LANGUAGES || chosen.iter().any(|known| self::base(known) == base) {
            continue;
        }
        let usual = if base == "en" {
            "en-US".to_owned()
        } else {
            format!("{base}-{base}")
        };
        let found = [wanted.as_str(), usual.as_str()]
            .iter()
            .find_map(|name| {
                available
                    .iter()
                    .find(|language| language.eq_ignore_ascii_case(name))
            })
            .or_else(|| {
                available
                    .iter()
                    .find(|language| self::base(language) == base)
            });
        if let Some(language) = found {
            chosen.push((*language).clone());
        }
    }
    chosen
}

fn mix(lists: &[Vec<String>]) -> Vec<String> {
    let best = lists.iter().filter_map(|list| list.first());
    let others = lists.iter().flat_map(|list| list.iter().skip(1));
    let mut mixed: Vec<String> = Vec::new();
    for word in best.chain(others) {
        if !mixed.contains(word) {
            mixed.push(word.clone());
        }
    }
    mixed.truncate(MAX_SUGGESTIONS);
    mixed
}

fn suggestions(word: &str, asked: &[String], opened: &mut Vec<Checker>) -> Option<Vec<String>> {
    if word.is_empty() || word.chars().count() > MAX_WORD || word.contains(char::is_whitespace) {
        return None;
    }
    let mut lists = Vec::new();
    for language in choose(asked, &Checker::available_locales()) {
        let Ok(checker) = Checker::with_locale(&language) else {
            continue;
        };
        opened.push(checker);
        let checker = opened.last()?;
        let error = checker.check(word).next()?;
        let (before, after) = (&word[..error.start()], &word[error.end()..]);
        lists.push(
            checker
                .suggest(error.text())
                .iter()
                .map(|better| format!("{before}{better}{after}"))
                .collect(),
        );
    }
    (!lists.is_empty()).then(|| mix(&lists))
}

#[tauri::command]
pub async fn check_spelling(word: String, languages: Vec<String>) -> Option<Vec<String>> {
    let (answer, received) = oneshot::channel();
    tauri::async_runtime::spawn_blocking(move || {
        let mut opened = Vec::new();
        let _ = answer.send(suggestions(&word, &languages, &mut opened));
    });
    received.await.ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn suggestions(word: &str, asked: &[String]) -> Option<Vec<String>> {
        super::suggestions(word, asked, &mut Vec::new())
    }

    fn list(words: &[&str]) -> Vec<String> {
        words.iter().map(|word| (*word).to_owned()).collect()
    }

    #[test]
    fn each_language_uses_its_closest_dictionary_once() {
        let available = list(&[
            "en-CA",
            "en-US",
            "fr-015",
            "fr-CA",
            "fr-FR",
            "zh-Latn-CN-x-ext",
        ]);
        let chosen = |asked: &[&str]| choose(&list(asked), &available);
        assert_eq!(chosen(&["fr", "fr-FR", "en-GB"]), ["fr-FR", "en-US"]);
        assert_eq!(chosen(&["fr-ca", "en-CA"]), ["fr-CA", "en-CA"]);
        assert!(chosen(&["de", "zh-CN", ""]).is_empty());
        assert_eq!(
            choose(&list(&["pt"]), &list(&["pt-BR"])),
            ["pt-BR"],
            "à défaut, une variante de la même langue"
        );
    }

    #[test]
    fn the_first_language_keeps_most_places() {
        assert_eq!(
            mix(&[
                list(&["a", "b", "c", "d", "e"]),
                list(&["x", "a", "y"]),
                Vec::new(),
            ]),
            ["a", "x", "b", "c", "d"]
        );
        assert_eq!(mix(&[list(&["a"]), list(&["a", "x"])]), ["a", "x"]);
        assert!(mix(&[Vec::new()]).is_empty());
    }

    #[test]
    fn unusable_text_is_ignored() {
        let asked = list(&["fr", "en"]);
        for word in ["", "deux mots", &"a".repeat(65)] {
            assert_eq!(suggestions(word, &asked), None);
        }
        assert_eq!(suggestions("bonjuor", &[]), None);
    }

    #[test]
    fn windows_corrects_and_keeps_the_rest_of_the_word() {
        let available = Checker::available_locales();
        let has = |language: &str| available.iter().any(|known| known == language);
        if has("en-US") {
            let asked = list(&["en-US"]);
            assert_eq!(suggestions("hello", &asked), None);
            let found = suggestions("recieve", &asked).expect("mot mal écrit");
            assert!(found.contains(&"receive".to_owned()), "{found:?}");
        }
        if has("fr-FR") {
            let asked = list(&["fr"]);
            assert_eq!(suggestions("aujourd'hui", &asked), None);
            let found = suggestions("l’abre", &asked).expect("mot mal écrit");
            assert!(found.contains(&"l’arbre".to_owned()), "{found:?}");
        }
        if has("fr-FR") && has("en-US") {
            let both = list(&["fr", "en"]);
            assert_eq!(suggestions("hello", &both), None);
            for (wrong, right) in [("l’abre", "l’arbre"), ("recieve", "receive")] {
                let found = suggestions(wrong, &both).expect("mot mal écrit");
                assert!(found.contains(&right.to_owned()), "{found:?}");
            }
        }
    }
}
