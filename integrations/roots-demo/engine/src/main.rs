//! Roots demo journal: start a throwaway demo account, log one experience and
//! confirm it after a reload. The adapter reads Roots' visible pages; this
//! model decides what is allowed and what each result means.

use daedlo_engine::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Roots accepts experience notes of 1–4000 characters.
const NOTE_LIMIT: usize = 4000;
const DEMO_DOMAIN: &str = "@demo.roots.invalid";

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Day {
    date: String,
    count: u32,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Facts {
    bot_check: bool,
    try_demo: bool,
    demo_busy: bool,
    account: Option<String>,
    demo_banner: bool,
    journal: bool,
    loading: bool,
    selected_day: Option<Day>,
    log_button: bool,
    form: bool,
    saving: bool,
    target_date: Option<String>,
    note: Option<String>,
    saved_status: bool,
    note_error: bool,
    form_alert: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    BotCheck,
    SignedOut,
    OtherAccount,
    Unknown,
    Demo(Page),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Page {
    Elsewhere,
    Journal(Journal),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Journal {
    Loading,
    Ready,
    Draft,
    Saving,
}

use Journal::{Draft, Loading, Ready, Saving};

const STATES: [State; 9] = [
    State::BotCheck,
    State::SignedOut,
    State::OtherAccount,
    State::Unknown,
    State::Demo(Page::Elsewhere),
    State::Demo(Page::Journal(Loading)),
    State::Demo(Page::Journal(Ready)),
    State::Demo(Page::Journal(Draft)),
    State::Demo(Page::Journal(Saving)),
];

impl State {
    fn of(facts: &Facts) -> Self {
        if facts.bot_check {
            return Self::BotCheck;
        }
        match &facts.account {
            Some(account) if facts.demo_banner && account.ends_with(DEMO_DOMAIN) => {
                Self::Demo(Page::of(facts))
            }
            Some(_) => Self::OtherAccount,
            None if facts.try_demo => Self::SignedOut,
            None => Self::Unknown,
        }
    }

    fn id(self) -> &'static str {
        match self {
            Self::BotCheck => "bot_check",
            Self::SignedOut => "signed_out",
            Self::OtherAccount => "other_account",
            Self::Unknown => "unknown",
            Self::Demo(Page::Elsewhere) => "demo.elsewhere",
            Self::Demo(Page::Journal(Loading)) => "demo.journal.loading",
            Self::Demo(Page::Journal(Ready)) => "demo.journal.ready",
            Self::Demo(Page::Journal(Draft)) => "demo.journal.draft",
            Self::Demo(Page::Journal(Saving)) => "demo.journal.saving",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::BotCheck => "Bot check showing; Daedlo never answers it",
            Self::SignedOut => "Signed out, Try the demo available",
            Self::OtherAccount => "Signed in, but not to a demo account",
            Self::Unknown => "Page not recognised",
            Self::Demo(Page::Elsewhere) => "Another page",
            Self::Demo(Page::Journal(Loading)) => "Loading",
            Self::Demo(Page::Journal(Ready)) => "Ready",
            Self::Demo(Page::Journal(Draft)) => "Experience draft open",
            Self::Demo(Page::Journal(Saving)) => "Saving experience",
        }
    }

    fn parent(self) -> Option<&'static str> {
        match self {
            Self::Demo(Page::Elsewhere) => Some("demo"),
            Self::Demo(Page::Journal(_)) => Some("demo.journal"),
            _ => None,
        }
    }
}

impl Page {
    fn of(facts: &Facts) -> Self {
        if !facts.journal {
            Self::Elsewhere
        } else if facts.loading || facts.selected_day.is_none() {
            Self::Journal(Loading)
        } else if facts.saving {
            Self::Journal(Saving)
        } else if facts.form {
            Self::Journal(Draft)
        } else if facts.log_button {
            Self::Journal(Ready)
        } else {
            Self::Journal(Loading)
        }
    }
}

enum Command {
    StartDemo,
    OpenJournal,
    LogExperience,
    FillNote(String),
    Save,
    Cancel,
    SignOut,
}

/// What the adapter read back after a save: on the page, then in a fresh tab.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields, default)]
struct Readback {
    page_matches: Option<u32>,
    reload_count: Option<u32>,
    reload_matches: Option<u32>,
}

fn refuse(code: &str, message: &str) -> DriverError {
    DriverError::new(code, message)
}

fn report(kind: OutcomeKind, label: &str) -> Result<OutcomeReport> {
    Ok(OutcomeReport {
        kind,
        label: label.into(),
    })
}

struct RootsDemo;

impl RootsDemo {
    fn verify_save(
        &self,
        before: &Facts,
        after: &Facts,
        evidence: &Value,
    ) -> Result<OutcomeReport> {
        let readback: Readback = serde_json::from_value(evidence.clone())
            .map_err(|_| refuse("invalid_evidence", "Save evidence has an unexpected shape"))?;
        let (Some(date), Some(day)) = (&before.target_date, &before.selected_day) else {
            return report(OutcomeKind::Unknown, "The draft's day was not known");
        };
        let shown = |count| {
            after.selected_day
                == Some(Day {
                    date: date.clone(),
                    count,
                })
        };
        let found = |count, matches| {
            readback.reload_count == Some(count) && readback.reload_matches == Some(matches)
        };
        let added = day.count + 1;
        let state = State::of(after);
        if state == State::Demo(Page::Journal(Ready))
            && after.saved_status
            && shown(added)
            && readback.page_matches == Some(1)
            && found(added, 1)
        {
            report(
                OutcomeKind::Success,
                "Experience saved and found once after reload",
            )
        } else if state == State::Demo(Page::Journal(Draft))
            && after.note_error
            && after.form_alert
            && shown(day.count)
            && readback.page_matches == Some(0)
            && found(day.count, 0)
        {
            report(
                OutcomeKind::Validation,
                "Roots asked for experience notes; nothing was saved",
            )
        } else if after.saved_status {
            report(
                OutcomeKind::Unknown,
                "Roots said saved, but the reloaded journal did not show exactly one new matching experience",
            )
        } else {
            report(
                OutcomeKind::Unknown,
                "The save result could not be confirmed",
            )
        }
    }
}

impl ApplicationModel for RootsDemo {
    type Facts = Facts;
    type State = State;
    type Command = Command;
    type Outcome = OutcomeReport;

    fn descriptor(&self) -> ModelDescriptor {
        let mut states = vec![
            StateDescriptor {
                id: "demo".into(),
                label: "Demo account".into(),
                parent: None,
                support: Support::Supported,
            },
            StateDescriptor {
                id: "demo.journal".into(),
                label: "Smoking Journal".into(),
                parent: Some("demo".into()),
                support: Support::Supported,
            },
        ];
        states.extend(STATES.map(|state| StateDescriptor {
            id: state.id().into(),
            label: state.label().into(),
            parent: state.parent().map(Into::into),
            support: Support::Supported,
        }));
        let note = Parameter {
            kind: ParameterType::Text,
            label: "How was it?".into(),
            required: true,
            default: None,
            options: vec![],
            minimum: None,
            maximum: None,
            max_length: None,
        };
        // Two commands write: Try the demo creates an account, and Save
        // experience saves a journal entry. The others only move around the page
        // or edit an unsaved draft.
        let commands = [
            ("start_demo", "Try the demo", None, true, true),
            ("open_journal", "Open Smoking Journal", None, false, false),
            ("log_experience", "Log experience", None, false, false),
            ("fill_note", "Fill “How was it?”", Some(note), false, false),
            ("save", "Save experience", None, false, true),
            ("cancel", "Cancel draft", None, false, false),
            ("sign_out", "Sign out", None, true, false),
        ]
        .map(
            |(id, label, note, changes_session, writes)| CommandDescriptor {
                id: id.into(),
                label: label.into(),
                params: note.map(|note| ("note".into(), note)).into_iter().collect(),
                changes_session,
                recipe_only: false,
                writes: Some(writes),
            },
        );
        ModelDescriptor {
            id: "roots_demo_journal".into(),
            version: "1".into(),
            label: "Roots demo journal".into(),
            states,
            commands: commands.into(),
            recipes: vec![],
        }
    }

    fn state(&self, observation: &Observation<Facts>) -> Result<State> {
        Ok(State::of(&observation.facts))
    }

    fn state_id(&self, state: &State) -> String {
        state.id().into()
    }

    fn decode_command(&self, id: &str, params: &Value) -> Result<Command> {
        Ok(match id {
            "start_demo" => Command::StartDemo,
            "open_journal" => Command::OpenJournal,
            "log_experience" => Command::LogExperience,
            "fill_note" => Command::FillNote(
                params
                    .get("note")
                    .and_then(Value::as_str)
                    .ok_or_else(|| refuse("invalid_params", "Enter a note"))?
                    .into(),
            ),
            "save" => Command::Save,
            "cancel" => Command::Cancel,
            "sign_out" => Command::SignOut,
            _ => return Err(refuse("unknown_command", "Unknown Roots demo action")),
        })
    }

    fn authorize(&self, observation: &Observation<Facts>, command: &Command) -> Result<()> {
        let facts = &observation.facts;
        let state = State::of(facts);
        match state {
            State::BotCheck => {
                return Err(refuse(
                    "bot_check",
                    "A bot check is showing. Daedlo never answers it; check the site by hand.",
                ))
            }
            State::OtherAccount => {
                return Err(refuse(
                    "not_demo",
                    "This is not a Roots demo account. Daedlo acts only in demo accounts.",
                ))
            }
            State::Unknown => return Err(refuse("unknown_page", "Roots page not recognised")),
            _ => {}
        }
        let draft = State::Demo(Page::Journal(Draft));
        let (allowed, reason) = match command {
            Command::StartDemo => (
                state == State::SignedOut,
                "Sign out first: Try the demo shows only when signed out",
            ),
            Command::OpenJournal => (
                state == State::Demo(Page::Elsewhere),
                "Open Smoking Journal from another page of the demo",
            ),
            Command::LogExperience => (
                state == State::Demo(Page::Journal(Ready)),
                "Wait for the Smoking Journal calendar",
            ),
            Command::FillNote(_) | Command::Cancel => (state == draft, "Log experience first"),
            Command::Save => (state == draft, "Log experience first"),
            Command::SignOut => match state {
                State::Demo(Page::Journal(Draft)) => {
                    (false, "Cancel the draft first: signing out discards it")
                }
                State::Demo(Page::Journal(Saving)) => (false, "Wait for the save to finish"),
                _ => (
                    matches!(state, State::Demo(_)),
                    "Not signed in to a demo account",
                ),
            },
        };
        if !allowed {
            return Err(refuse("not_available", reason));
        }
        if let Command::Save = command {
            let note = facts.note.as_deref().unwrap_or_default();
            if note.chars().count() > NOTE_LIMIT {
                return Err(refuse(
                    "note_too_long",
                    "Roots accepts at most 4000 characters, so Daedlo does not submit this note",
                ));
            }
            let day = facts.selected_day.as_ref().map(|day| &day.date);
            if facts.target_date.is_none() || facts.target_date.as_ref() != day {
                return Err(refuse(
                    "day_mismatch",
                    "The draft's date must be the selected calendar day",
                ));
            }
        }
        Ok(())
    }

    fn verify(
        &self,
        before: &Observation<Facts>,
        after: &Observation<Facts>,
        command: &Command,
        evidence: &Value,
    ) -> Result<OutcomeReport> {
        let facts = &after.facts;
        let state = State::of(facts);
        let draft = State::Demo(Page::Journal(Draft));
        let label = match command {
            Command::Save => return self.verify_save(&before.facts, facts, evidence),
            Command::StartDemo if matches!(state, State::Demo(_)) => "Demo account started",
            Command::StartDemo if state == State::SignedOut && facts.demo_busy => {
                return report(
                    OutcomeKind::RecoverableError,
                    "Roots is busy and asked to wait 5 seconds before the next demo",
                )
            }
            Command::OpenJournal if state == State::Demo(Page::Journal(Ready)) => {
                "Smoking Journal is open"
            }
            Command::LogExperience if state == draft && facts.note.as_deref() == Some("") => {
                "Empty experience draft open"
            }
            Command::FillNote(note) if state == draft && facts.note.as_ref() == Some(note) => {
                "Note filled"
            }
            Command::Cancel if state == State::Demo(Page::Journal(Ready)) => "Draft cancelled",
            Command::SignOut if state == State::SignedOut => "Signed out",
            _ => {
                return Ok(OutcomeReport {
                    kind: OutcomeKind::Unknown,
                    label: format!(
                        "Expected change not seen. Roots now shows: {}",
                        state.label()
                    ),
                })
            }
        };
        report(OutcomeKind::Success, label)
    }

    fn outcome_report(&self, outcome: &OutcomeReport) -> OutcomeReport {
        outcome.clone()
    }

    fn command_available(&self, observation: &Observation<Facts>, id: &str) -> Result<()> {
        let command = match id {
            "fill_note" => Command::FillNote(String::new()),
            _ => self.decode_command(id, &Value::Null)?,
        };
        self.authorize(observation, &command)
    }
}

fn main() -> std::io::Result<()> {
    serve(RootsDemo)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn journal(note: Option<&str>, count: u32) -> Facts {
        Facts {
            bot_check: false,
            try_demo: false,
            demo_busy: false,
            account: Some("demo-0123@demo.roots.invalid".into()),
            demo_banner: true,
            journal: true,
            loading: false,
            selected_day: Some(Day {
                date: "2026-12-14".into(),
                count,
            }),
            log_button: note.is_none(),
            form: note.is_some(),
            saving: false,
            target_date: note.map(|_| "2026-12-14".into()),
            note: note.map(Into::into),
            saved_status: false,
            note_error: false,
            form_alert: false,
        }
    }

    fn seen(facts: Facts) -> Observation<Facts> {
        Observation {
            connected: true,
            session: "demo".into(),
            facts,
        }
    }

    fn allowed(facts: Facts, command: Command) -> std::result::Result<(), String> {
        RootsDemo
            .authorize(&seen(facts), &command)
            .map_err(|error| error.code)
    }

    fn save(before: Facts, after: Facts, evidence: Value) -> Result<OutcomeKind> {
        RootsDemo
            .verify(&seen(before), &seen(after), &Command::Save, &evidence)
            .map(|outcome| outcome.kind)
    }

    #[test]
    fn only_try_the_demo_and_save_are_declared_as_writes() {
        let commands = RootsDemo.descriptor().commands;
        assert!(commands.iter().all(|command| command.writes.is_some()));
        let writes: Vec<_> = commands
            .iter()
            .filter(|command| command.writes == Some(true))
            .map(|command| command.id.as_str())
            .collect();
        assert_eq!(writes, ["start_demo", "save"]);
    }

    #[test]
    fn save_refuses_notes_over_4000_characters_and_allows_empty_ones() {
        let at_limit = "x".repeat(NOTE_LIMIT);
        let over = "x".repeat(NOTE_LIMIT + 1);
        assert_eq!(allowed(journal(Some(""), 0), Command::Save), Ok(()));
        assert_eq!(allowed(journal(Some(&at_limit), 0), Command::Save), Ok(()));
        assert_eq!(
            allowed(journal(Some(&over), 0), Command::Save),
            Err("note_too_long".into())
        );
        let mut elsewhere = journal(Some("note"), 0);
        elsewhere.target_date = Some("2026-12-15".into());
        assert_eq!(
            allowed(elsewhere, Command::Save),
            Err("day_mismatch".into())
        );
    }

    #[test]
    fn only_demo_accounts_without_a_bot_check_are_driven() {
        let mut other = journal(None, 0);
        other.account = Some("person@example.com".into());
        assert_eq!(
            allowed(other, Command::LogExperience),
            Err("not_demo".into())
        );
        let mut checked = journal(None, 0);
        checked.bot_check = true;
        assert_eq!(
            allowed(checked, Command::LogExperience),
            Err("bot_check".into())
        );
        let mut signed_out = journal(None, 0);
        signed_out.account = None;
        signed_out.demo_banner = false;
        signed_out.journal = false;
        signed_out.try_demo = true;
        assert_eq!(allowed(signed_out.clone(), Command::StartDemo), Ok(()));
        let mut busy = signed_out.clone();
        busy.demo_busy = true;
        let started = |after| {
            RootsDemo
                .verify(
                    &seen(signed_out.clone()),
                    &seen(after),
                    &Command::StartDemo,
                    &json!({}),
                )
                .unwrap()
                .kind
        };
        assert_eq!(started(busy), OutcomeKind::RecoverableError);
        assert_eq!(started(signed_out.clone()), OutcomeKind::Unknown);
        assert_eq!(started(journal(None, 0)), OutcomeKind::Success);
    }

    #[test]
    fn sign_out_keeps_an_open_draft() {
        assert_eq!(
            allowed(journal(Some("draft"), 0), Command::SignOut),
            Err("not_available".into())
        );
        assert_eq!(allowed(journal(Some("draft"), 0), Command::Cancel), Ok(()));
        assert_eq!(allowed(journal(None, 0), Command::SignOut), Ok(()));
    }

    #[test]
    fn save_needs_the_page_and_the_reload_to_agree() {
        let before = journal(Some("Daedlo check"), 2);
        let mut saved = journal(None, 3);
        saved.saved_status = true;
        let readback = |page, count, matches| json!({"page_matches": page, "reload_count": count, "reload_matches": matches});
        assert_eq!(
            save(before.clone(), saved.clone(), readback(1, 3, 1)).unwrap(),
            OutcomeKind::Success
        );
        for evidence in [
            readback(2, 4, 2),
            readback(1, 2, 0),
            readback(1, 3, 2),
            json!({}),
        ] {
            assert_eq!(
                save(before.clone(), saved.clone(), evidence).unwrap(),
                OutcomeKind::Unknown
            );
        }
        assert!(save(before, saved, json!({"extra": 1})).is_err());
    }

    #[test]
    fn roots_validation_is_reported_when_nothing_was_saved() {
        let before = journal(Some(""), 2);
        let mut rejected = journal(Some(""), 2);
        rejected.note_error = true;
        rejected.form_alert = true;
        let evidence = json!({"page_matches": 0, "reload_count": 2, "reload_matches": 0});
        assert_eq!(
            save(before.clone(), rejected.clone(), evidence).unwrap(),
            OutcomeKind::Validation
        );
        let changed = json!({"page_matches": 0, "reload_count": 3, "reload_matches": 0});
        assert_eq!(
            save(before, rejected, changed).unwrap(),
            OutcomeKind::Unknown
        );
    }
}
