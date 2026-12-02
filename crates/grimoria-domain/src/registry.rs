//! Global character registry.
//!
//! One record per character holds the stable id, team, edition, ability key,
//! night positions, setup flag, support level, pinned source and capabilities.
//! The official snapshot supplies the known-official set, so a character can be
//! known without being registered.

use std::sync::LazyLock;

use grimoria_wire::Value;

/// The official roles snapshot committed in `docs/official/roles.json`.
const OFFICIAL_ROLES: &str = include_str!("../../../docs/official/roles.json");

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Team {
    Townsfolk,
    Outsider,
    Minion,
    Demon,
}

impl Team {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Townsfolk => "townsfolk",
            Self::Outsider => "outsider",
            Self::Minion => "minion",
            Self::Demon => "demon",
        }
    }

    pub fn is_good(self) -> bool {
        matches!(self, Self::Townsfolk | Self::Outsider)
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "townsfolk" => Some(Self::Townsfolk),
            "outsider" => Some(Self::Outsider),
            "minion" => Some(Self::Minion),
            "demon" => Some(Self::Demon),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Edition {
    Tb,
    Bmr,
    Snv,
    Carousel,
}

impl Edition {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Tb => "tb",
            Self::Bmr => "bmr",
            Self::Snv => "snv",
            Self::Carousel => "carousel",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "tb" => Some(Self::Tb),
            "bmr" => Some(Self::Bmr),
            "snv" => Some(Self::Snv),
            "carousel" => Some(Self::Carousel),
            _ => None,
        }
    }
}

/// The weakest support level wins when a script combines characters.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Support {
    Unsupported,
    Storyteller,
    Verified,
}

impl Support {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Unsupported => "unsupported",
            Self::Storyteller => "requires-storyteller-choice",
            Self::Verified => "verified",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "unsupported" => Some(Self::Unsupported),
            "requires-storyteller-choice" => Some(Self::Storyteller),
            "verified" => Some(Self::Verified),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CapabilityKind {
    Setup,
    NightStep,
    DeathStep,
    DeathTrigger,
    DayAction,
    Win,
    Transformation,
    Information,
    Adjudication,
    Execution,
    Nomination,
    Vote,
    Effect,
}

#[derive(Clone, Copy, Debug)]
pub struct CharacterDefinition {
    pub id: &'static str,
    pub name: &'static str,
    pub team: Team,
    pub edition: Edition,
    pub first_night: Option<u32>,
    pub other_night: Option<u32>,
    pub setup: bool,
    pub support: Support,
    pub oldid: &'static str,
    pub capabilities: &'static [CapabilityKind],
}

const INFO: &[CapabilityKind] = &[CapabilityKind::Information];

/// Trouble Brewing records. Other editions register their own records in the
/// same table; a character is registered exactly once.
pub const CHARACTERS: &[CharacterDefinition] = &[
    CharacterDefinition {
        id: "washerwoman",
        name: "Washerwoman",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: Some(51),
        other_night: None,
        setup: false,
        support: Support::Verified,
        oldid: "r2630",
        capabilities: INFO,
    },
    CharacterDefinition {
        id: "librarian",
        name: "Librarian",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: Some(52),
        other_night: None,
        setup: false,
        support: Support::Verified,
        oldid: "r1721",
        capabilities: INFO,
    },
    CharacterDefinition {
        id: "investigator",
        name: "Investigator",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: Some(53),
        other_night: None,
        setup: false,
        support: Support::Verified,
        oldid: "r2983",
        capabilities: INFO,
    },
    CharacterDefinition {
        id: "chef",
        name: "Chef",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: Some(54),
        other_night: None,
        setup: false,
        support: Support::Storyteller,
        oldid: "r2510",
        capabilities: INFO,
    },
    CharacterDefinition {
        id: "empath",
        name: "Empath",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: Some(55),
        other_night: Some(75),
        setup: false,
        support: Support::Storyteller,
        oldid: "r1724",
        capabilities: INFO,
    },
    CharacterDefinition {
        id: "fortuneteller",
        name: "Fortune Teller",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: Some(56),
        other_night: Some(76),
        setup: false,
        support: Support::Verified,
        oldid: "r3123",
        capabilities: INFO,
    },
    CharacterDefinition {
        id: "undertaker",
        name: "Undertaker",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: None,
        other_night: Some(77),
        setup: false,
        support: Support::Verified,
        oldid: "r3115",
        capabilities: INFO,
    },
    CharacterDefinition {
        id: "monk",
        name: "Monk",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: None,
        other_night: Some(23),
        setup: false,
        support: Support::Verified,
        oldid: "r3124",
        capabilities: &[CapabilityKind::Effect],
    },
    CharacterDefinition {
        id: "ravenkeeper",
        name: "Ravenkeeper",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: None,
        other_night: Some(74),
        setup: false,
        support: Support::Verified,
        oldid: "r3125",
        capabilities: &[CapabilityKind::DeathTrigger, CapabilityKind::Information],
    },
    CharacterDefinition {
        id: "virgin",
        name: "Virgin",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: None,
        other_night: None,
        setup: false,
        support: Support::Verified,
        oldid: "r1729",
        capabilities: &[CapabilityKind::DayAction],
    },
    CharacterDefinition {
        id: "slayer",
        name: "Slayer",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: None,
        other_night: None,
        setup: false,
        support: Support::Verified,
        oldid: "r3122",
        capabilities: &[CapabilityKind::DayAction, CapabilityKind::Execution],
    },
    CharacterDefinition {
        id: "soldier",
        name: "Soldier",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: None,
        other_night: None,
        setup: false,
        support: Support::Verified,
        oldid: "r3121",
        capabilities: &[CapabilityKind::Effect],
    },
    CharacterDefinition {
        id: "mayor",
        name: "Mayor",
        team: Team::Townsfolk,
        edition: Edition::Tb,
        first_night: None,
        other_night: None,
        setup: false,
        support: Support::Verified,
        oldid: "r2995",
        capabilities: &[CapabilityKind::Win, CapabilityKind::Adjudication],
    },
    CharacterDefinition {
        id: "butler",
        name: "Butler",
        team: Team::Outsider,
        edition: Edition::Tb,
        first_night: Some(57),
        other_night: Some(90),
        setup: false,
        support: Support::Verified,
        oldid: "r3120",
        capabilities: &[CapabilityKind::Vote],
    },
    CharacterDefinition {
        id: "drunk",
        name: "Drunk",
        team: Team::Outsider,
        edition: Edition::Tb,
        first_night: None,
        other_night: None,
        setup: true,
        support: Support::Verified,
        oldid: "r3165",
        capabilities: &[CapabilityKind::Setup],
    },
    CharacterDefinition {
        id: "recluse",
        name: "Recluse",
        team: Team::Outsider,
        edition: Edition::Tb,
        first_night: None,
        other_night: None,
        setup: false,
        support: Support::Verified,
        oldid: "r3007",
        capabilities: &[CapabilityKind::Adjudication],
    },
    CharacterDefinition {
        id: "saint",
        name: "Saint",
        team: Team::Outsider,
        edition: Edition::Tb,
        first_night: None,
        other_night: None,
        setup: false,
        support: Support::Verified,
        oldid: "r3119",
        capabilities: &[CapabilityKind::Win],
    },
    CharacterDefinition {
        id: "poisoner",
        name: "Poisoner",
        team: Team::Minion,
        edition: Edition::Tb,
        first_night: Some(32),
        other_night: Some(16),
        setup: false,
        support: Support::Verified,
        oldid: "r1737",
        capabilities: &[CapabilityKind::Effect],
    },
    CharacterDefinition {
        id: "spy",
        name: "Spy",
        team: Team::Minion,
        edition: Edition::Tb,
        first_night: Some(71),
        other_night: Some(91),
        setup: false,
        support: Support::Verified,
        oldid: "r3118",
        capabilities: &[CapabilityKind::Information, CapabilityKind::Adjudication],
    },
    CharacterDefinition {
        id: "scarletwoman",
        name: "Scarlet Woman",
        team: Team::Minion,
        edition: Edition::Tb,
        first_night: None,
        other_night: Some(32),
        setup: false,
        support: Support::Verified,
        oldid: "r3117",
        capabilities: &[CapabilityKind::Transformation],
    },
    CharacterDefinition {
        id: "baron",
        name: "Baron",
        team: Team::Minion,
        edition: Edition::Tb,
        first_night: None,
        other_night: None,
        setup: true,
        support: Support::Verified,
        oldid: "r2961",
        capabilities: &[CapabilityKind::Setup],
    },
    CharacterDefinition {
        id: "imp",
        name: "Imp",
        team: Team::Demon,
        edition: Edition::Tb,
        first_night: None,
        other_night: Some(39),
        setup: false,
        support: Support::Verified,
        oldid: "r3116",
        capabilities: &[CapabilityKind::NightStep, CapabilityKind::Transformation],
    },
];

#[derive(Clone, Copy)]
pub struct Registry<'a> {
    characters: &'a [CharacterDefinition],
}

impl<'a> Registry<'a> {
    pub const fn new(characters: &'a [CharacterDefinition]) -> Self {
        Self { characters }
    }

    pub fn all(&self) -> &'a [CharacterDefinition] {
        self.characters
    }

    pub fn character(&self, id: &str) -> Option<&'a CharacterDefinition> {
        self.characters.iter().find(|character| character.id == id)
    }

    pub fn team_of(&self, id: &str) -> Option<Team> {
        self.character(id).map(|character| character.team)
    }

    pub fn support_of(&self, id: &str) -> Option<Support> {
        self.character(id).map(|character| character.support)
    }

    pub fn night_position(&self, id: &str, first_night: bool) -> Option<u32> {
        let character = self.character(id)?;
        if first_night {
            character.first_night
        } else {
            character.other_night
        }
    }

    /// Three states: `Some(Ok(record))` registered, `Some(Err(()))` known
    /// official but unregistered, `None` unknown.
    pub fn lookup(&self, id: &str) -> Option<Result<&'a CharacterDefinition, ()>> {
        match self.character(id) {
            Some(record) => Some(Ok(record)),
            None if is_official(id) => Some(Err(())),
            None => None,
        }
    }
}

pub const GLOBAL: Registry<'static> = Registry::new(CHARACTERS);

pub fn all() -> &'static [CharacterDefinition] {
    GLOBAL.all()
}

pub fn character(id: &str) -> Option<&'static CharacterDefinition> {
    GLOBAL.character(id)
}

pub fn team_of(id: &str) -> Option<Team> {
    GLOBAL.team_of(id)
}

pub fn support_of(id: &str) -> Option<Support> {
    GLOBAL.support_of(id)
}

pub fn night_position(id: &str, first_night: bool) -> Option<u32> {
    GLOBAL.night_position(id, first_night)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OfficialCharacter {
    pub id: String,
    pub name: String,
    pub team: Option<Team>,
    pub edition: Option<Edition>,
    pub setup: bool,
}

static OFFICIAL: LazyLock<Vec<OfficialCharacter>> = LazyLock::new(|| {
    let Ok(root) = Value::parse(OFFICIAL_ROLES) else {
        return Vec::new();
    };
    let Value::Array(entries) = root else {
        return Vec::new();
    };
    entries
        .into_iter()
        .filter_map(|entry| {
            let Value::Object(fields) = entry else {
                return None;
            };
            let field = |name: &str| {
                fields
                    .iter()
                    .find(|(key, _)| key.to_utf8().ok().as_deref() == Some(name))
                    .map(|(_, value)| value)
            };
            let id = match field("id") {
                Some(Value::String(text)) => text.to_utf8().ok()?,
                _ => return None,
            };
            let name = match field("name") {
                Some(Value::String(text)) => text.to_utf8().ok().unwrap_or_default(),
                _ => String::new(),
            };
            let team = match field("team") {
                Some(Value::String(text)) => text.to_utf8().ok().as_deref().and_then(Team::parse),
                _ => None,
            };
            let edition = match field("edition") {
                Some(Value::String(text)) => {
                    text.to_utf8().ok().as_deref().and_then(Edition::parse)
                }
                _ => None,
            };
            Some(OfficialCharacter {
                id,
                name,
                team,
                edition,
                setup: matches!(field("setup"), Some(Value::Bool(true))),
            })
        })
        .collect()
});

pub fn official() -> &'static [OfficialCharacter] {
    &OFFICIAL
}

pub fn is_official(id: &str) -> bool {
    official().iter().any(|character| character.id == id)
}

/// Three states: `Some(Ok(record))` registered, `Some(Err(()))` known
/// official but unregistered, `None` unknown.
pub fn lookup(id: &str) -> Option<Result<&'static CharacterDefinition, ()>> {
    GLOBAL.lookup(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_trouble_brewing_records_are_complete_and_unique() {
        assert_eq!(CHARACTERS.len(), 22);
        let mut ids: Vec<&str> = CHARACTERS.iter().map(|character| character.id).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), 22);
        assert_eq!(
            CHARACTERS
                .iter()
                .filter(|character| character.team == Team::Townsfolk)
                .count(),
            13
        );
        assert_eq!(
            CHARACTERS
                .iter()
                .filter(|character| character.team == Team::Outsider)
                .count(),
            4
        );
        assert_eq!(
            CHARACTERS
                .iter()
                .filter(|character| character.team == Team::Minion)
                .count(),
            4
        );
        assert_eq!(
            CHARACTERS
                .iter()
                .filter(|character| character.team == Team::Demon)
                .count(),
            1
        );
        assert!(
            CHARACTERS
                .iter()
                .all(|character| character.oldid.starts_with('r'))
        );
    }

    #[test]
    fn the_official_snapshot_separates_known_from_registered() {
        assert_eq!(official().len(), 181);
        let pukka = official()
            .iter()
            .find(|character| character.id == "pukka")
            .expect("pukka is official");
        assert_eq!(pukka.edition, Some(Edition::Bmr));
        assert_eq!(pukka.team, Some(Team::Demon));
        assert!(character("pukka").is_none());
        assert!(is_official("pukka"));
        assert!(matches!(lookup("pukka"), Some(Err(()))));
        assert!(matches!(lookup("imp"), Some(Ok(record)) if record.id == "imp"));
        assert!(lookup("notarole").is_none());
    }

    #[test]
    fn the_night_positions_match_the_legacy_table() {
        for id in [
            "washerwoman",
            "librarian",
            "investigator",
            "chef",
            "empath",
            "fortuneteller",
            "undertaker",
            "monk",
            "ravenkeeper",
            "butler",
            "poisoner",
            "spy",
            "scarletwoman",
            "imp",
        ] {
            assert!(
                night_position(id, true).is_some() || night_position(id, false).is_some(),
                "{id}"
            );
        }
        assert_eq!(night_position("imp", false), Some(39));
        assert_eq!(night_position("mayor", false), None);
    }
}
