//! What the reading list may do, and what counts as proof that it did it.

use daedlo_engine::*;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};

const DUPLICATE: &str = "This book is already on your list.";
const NO_TITLE: &str = "A book needs a title.";
/// The line that the `add_book` recipe leaves on the list.
const TEST_LINE: &str = "Daedlo test book by Test Author · Reading";

/// What the page shows.
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Facts {
    count: String,
    shown: Vec<String>,
    /// The "Add a book" dialog, while it is open.
    form: Option<Form>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Form {
    book: Book,
    problem: String,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Book {
    title: String,
    author: String,
    status: Status,
}

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
enum Status {
    #[serde(rename = "To read")]
    ToRead,
    Reading,
    Done,
}

/// What the browser's storage held right before and after a command.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Proof {
    /// The old records are intact, and exactly one record was added: the typed book.
    saved: bool,
    /// The storage is the same, byte for byte.
    unchanged: bool,
}

enum State {
    List(ListState),
    Form(FormState),
}
enum ListState {
    Empty,
    Filled,
}
enum FormState {
    Open,
    Refused,
}

enum Command {
    OpenForm,
    FillForm(Book),
    SaveBook,
    Reload,
}

struct ReadingList;

fn decode<T: DeserializeOwned>(value: &Value, code: &str, message: &str) -> Result<T> {
    serde_json::from_value(value.clone()).map_err(|_| DriverError::new(code, message))
}

impl Book {
    fn line(&self) -> String {
        let status = match self.status {
            Status::ToRead => "To read",
            Status::Reading => "Reading",
            Status::Done => "Done",
        };
        let author = match self.author.trim() {
            "" => String::new(),
            author => format!("by {author}"),
        };
        let line = format!("{} {author} · {status}", self.title);
        line.split_whitespace().collect::<Vec<_>>().join(" ")
    }
}

impl Facts {
    fn count_is_right(&self) -> bool {
        self.count
            == match self.shown.len() {
                1 => "1 book".to_string(),
                n => format!("{n} books"),
            }
    }
}

impl ApplicationModel for ReadingList {
    type Facts = Facts;
    type State = State;
    type Command = Command;
    type Outcome = OutcomeReport;

    fn descriptor(&self) -> ModelDescriptor {
        serde_json::from_value(json!({
            "id": "reading-list", "version": "1", "label": "Reading list",
            "states": [
                {"id": "list", "label": "List", "parent": null, "support": "supported"},
                {"id": "list.empty", "label": "No books", "parent": "list", "support": "supported"},
                {"id": "list.filled", "label": "Has books", "parent": "list", "support": "supported"},
                {"id": "form", "label": "Add a book", "parent": null, "support": "supported"},
                {"id": "form.open", "label": "Open", "parent": "form", "support": "supported"},
                {"id": "form.refused", "label": "Refused", "parent": "form", "support": "supported"}
            ],
            "commands": [
                {"id": "open_form", "label": "Open the form", "params": {}, "writes": false},
                {"id": "fill_form", "label": "Fill in the form", "writes": false, "params": {
                    "title": {"type": "text", "label": "Title", "required": true, "maxLength": 120},
                    "author": {"type": "text", "label": "Author", "required": true, "maxLength": 80},
                    "status": {"type": "select", "label": "Status", "required": true, "options": [
                        {"value": "To read", "label": "To read"},
                        {"value": "Reading", "label": "Reading"},
                        {"value": "Done", "label": "Done"}
                    ]}
                }},
                {"id": "save_book", "label": "Save the book", "params": {}, "writes": true},
                {"id": "reload", "label": "Reload the page", "params": {}, "writes": false}
            ],
            "recipes": [
                {"id": "add_book", "label": "Add a book", "steps": [
                    {"command": "open_form", "params": {}},
                    {"command": "fill_form", "params": {"title": "Daedlo test book", "author": "Test Author", "status": "Reading"}},
                    {"command": "save_book", "params": {}},
                    {"command": "reload", "params": {}}
                ]},
                {"id": "refuse_duplicate", "label": "Refuse the same title again", "steps": [
                    {"command": "open_form", "params": {}},
                    {"command": "fill_form", "params": {"title": "DAEDLO TEST BOOK", "author": "Test Author", "status": "Reading"}},
                    {"command": "save_book", "params": {}}
                ]}
            ]
        }))
        .expect("static descriptor")
    }

    fn state(&self, observation: &Observation<Facts>) -> Result<State> {
        let facts = &observation.facts;
        Ok(match &facts.form {
            Some(form) if form.problem.is_empty() => State::Form(FormState::Open),
            Some(_) => State::Form(FormState::Refused),
            None if facts.shown.is_empty() => State::List(ListState::Empty),
            None => State::List(ListState::Filled),
        })
    }

    fn state_id(&self, state: &State) -> String {
        match state {
            State::List(ListState::Empty) => "list.empty",
            State::List(ListState::Filled) => "list.filled",
            State::Form(FormState::Open) => "form.open",
            State::Form(FormState::Refused) => "form.refused",
        }
        .into()
    }

    fn decode_command(&self, id: &str, params: &Value) -> Result<Command> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Empty {}
        const MESSAGE: &str = "Parameters do not match the command";
        if id == "fill_form" {
            return decode(params, "invalid_params", MESSAGE).map(Command::FillForm);
        }
        let _: Empty = decode(params, "invalid_params", MESSAGE)?;
        match id {
            "open_form" => Ok(Command::OpenForm),
            "save_book" => Ok(Command::SaveBook),
            "reload" => Ok(Command::Reload),
            _ => Err(DriverError::new("unknown_command", "Unknown command")),
        }
    }

    fn authorize(&self, observation: &Observation<Facts>, command: &Command) -> Result<()> {
        // Runs again before each typed character, so it never looks at the fields.
        let id = match command {
            Command::OpenForm => "open_form",
            Command::FillForm(_) => "fill_form",
            Command::SaveBook => "save_book",
            Command::Reload => "reload",
        };
        self.command_available(observation, id)
    }

    fn command_available(&self, observation: &Observation<Facts>, id: &str) -> Result<()> {
        let refuse = |message| Err(DriverError::new("command_disabled", message));
        match (id, observation.facts.form.is_some()) {
            ("open_form", true) => refuse("The form is already open"),
            ("fill_form" | "save_book", false) => refuse("Open the form first"),
            _ => Ok(()),
        }
    }

    fn authorize_recipe(&self, observation: &Observation<Facts>, id: &str) -> Result<()> {
        let refuse = |message| Err(DriverError::new("recipe_disabled", message));
        let facts = &observation.facts;
        match id {
            _ if facts.form.is_some() => refuse("Reload the page first: the form is open"),
            "add_book" if !facts.shown.is_empty() => {
                refuse("This flow starts from an empty list: launch again")
            }
            "refuse_duplicate" if facts.shown != [TEST_LINE] => {
                refuse("Run \"Add a book\" first: only the test book may be on the list")
            }
            _ => Ok(()),
        }
    }

    fn verify(
        &self,
        before: &Observation<Facts>,
        after: &Observation<Facts>,
        command: &Command,
        evidence: &Value,
    ) -> Result<OutcomeReport> {
        let (before, after) = (&before.facts, &after.facts);
        let proof = || -> Result<Proof> {
            decode(
                evidence,
                "invalid_evidence",
                "This step needs a look at the browser's storage",
            )
        };
        let same_list = after.shown == before.shown && after.count_is_right();
        let (kind, label) = match (command, &before.form, &after.form) {
            (Command::OpenForm, None, Some(form))
                if same_list
                    && form.problem.is_empty()
                    && form.book.title.is_empty()
                    && form.book.author.is_empty() =>
            {
                (OutcomeKind::Success, "The form is open and empty")
            }
            (Command::FillForm(book), Some(_), Some(form)) if same_list && form.book == *book => {
                (OutcomeKind::Success, "The form holds the book")
            }
            (Command::SaveBook, Some(form), None)
                if after.count_is_right()
                    && after.shown == [before.shown.clone(), vec![form.book.line()]].concat()
                    && proof()?.saved =>
            {
                (OutcomeKind::Success, "The book is on the list and stored once")
            }
            (Command::SaveBook, Some(typed), Some(form))
                if same_list && form.book == typed.book && proof()?.unchanged =>
            {
                match form.problem.as_str() {
                    DUPLICATE => (
                        OutcomeKind::Validation,
                        "Refused: already on the list. Nothing was stored",
                    ),
                    NO_TITLE => (
                        OutcomeKind::Validation,
                        "Refused: no title. Nothing was stored",
                    ),
                    _ => (OutcomeKind::Unknown, "The app gave no known reason"),
                }
            }
            (Command::Reload, _, None) if same_list && proof()?.unchanged => (
                OutcomeKind::Success,
                "The list and the storage are the same after a reload",
            ),
            _ => (OutcomeKind::Unknown, "The expected change was not observed"),
        };
        Ok(OutcomeReport {
            kind,
            label: label.into(),
        })
    }

    fn outcome_report(&self, outcome: &OutcomeReport) -> OutcomeReport {
        outcome.clone()
    }
}

fn main() -> std::io::Result<()> {
    serve(ReadingList)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(shown: &[&str], form: Option<(&str, &str)>) -> Observation<Facts> {
        Observation {
            connected: true,
            session: "test".into(),
            facts: Facts {
                count: match shown.len() {
                    1 => "1 book".into(),
                    n => format!("{n} books"),
                },
                shown: shown.iter().map(|line| line.to_string()).collect(),
                form: form.map(|(title, problem)| Form {
                    book: Book {
                        title: title.into(),
                        author: "Test Author".into(),
                        status: Status::Reading,
                    },
                    problem: problem.into(),
                }),
            },
        }
    }

    fn save(
        before: &Observation<Facts>,
        after: &Observation<Facts>,
        evidence: Value,
    ) -> Result<OutcomeKind> {
        ReadingList
            .verify(before, after, &Command::SaveBook, &evidence)
            .map(|report| report.kind)
    }

    #[test]
    fn a_save_counts_only_when_it_is_stored() {
        let before = page(&[], Some(("Daedlo test book", "")));
        let after = page(&[TEST_LINE], None);
        let stored = |saved: bool| json!({"saved": saved, "unchanged": !saved});
        assert_eq!(save(&before, &after, stored(true)).unwrap(), OutcomeKind::Success);
        assert_eq!(save(&before, &after, stored(false)).unwrap(), OutcomeKind::Unknown);
        assert!(save(&before, &after, json!({})).is_err());
    }

    #[test]
    fn a_refusal_counts_only_when_nothing_is_stored() {
        let before = page(&[TEST_LINE], Some(("DAEDLO TEST BOOK", "")));
        let after = page(&[TEST_LINE], Some(("DAEDLO TEST BOOK", DUPLICATE)));
        let stored = |unchanged: bool| json!({"saved": false, "unchanged": unchanged});
        assert_eq!(save(&before, &after, stored(true)).unwrap(), OutcomeKind::Validation);
        assert_eq!(save(&before, &after, stored(false)).unwrap(), OutcomeKind::Unknown);
        assert!(save(&before, &after, json!({})).is_err());
    }
}
