use daedlo_engine::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Identity {
    Expected,
    Different,
    Absent,
    Ambiguous,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Facts {
    metadata: Identity,
    menu_identity: Identity,
    menu: bool,
    sign_in: bool,
    logged_out: bool,
    home_route: bool,
    all_repositories_control: bool,
    repositories_route: bool,
    repositories_marker: bool,
    repository_route: Option<String>,
    repository_marker: Option<String>,
}

impl Facts {
    fn on_repository_list(&self) -> bool {
        self.repositories_route
            && self.repositories_marker
            && !self.home_route
            && self.repository_route.is_none()
            && self.repository_marker.is_none()
    }

    fn shows_repository(&self, requested: &str) -> bool {
        !self.home_route
            && !self.repositories_route
            && self
                .repository_route
                .as_deref()
                .is_some_and(|route| route.eq_ignore_ascii_case(requested))
            && self
                .repository_marker
                .as_deref()
                .is_some_and(|marker| marker.eq_ignore_ascii_case(requested))
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Account {
    Expected,
    Different,
    SignedOut,
    Unknown,
}

impl Account {
    fn identify(facts: &Facts) -> Self {
        use Identity::*;
        let identity = match (facts.metadata, facts.menu_identity) {
            (Ambiguous, _) | (_, Ambiguous) | (Expected, Different) | (Different, Expected) => {
                return Self::Unknown;
            }
            (identity, Absent) | (Absent, identity) => identity,
            (identity, _) => identity,
        };
        if facts.logged_out || facts.sign_in {
            return if identity == Absent && !facts.menu {
                Self::SignedOut
            } else {
                Self::Unknown
            };
        }
        match identity {
            Expected => Self::Expected,
            Different => Self::Different,
            Absent | Ambiguous => Self::Unknown,
        }
    }

    fn id(self) -> &'static str {
        match self {
            Self::Expected => "github.signed_in_as_expected",
            Self::Different => "github.different_account",
            Self::SignedOut => "github.signed_out",
            Self::Unknown => "github.unverified",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Expected => "Signed in to the configured GitHub account",
            Self::Different => "GitHub identifies a different signed-in account",
            Self::SignedOut => "GitHub shows a signed-out session",
            Self::Unknown => "GitHub account identity unverified",
        }
    }

    fn report(self) -> OutcomeReport {
        let kind = match self {
            Self::Expected => OutcomeKind::Success,
            Self::Different | Self::SignedOut => OutcomeKind::Validation,
            Self::Unknown => OutcomeKind::Unknown,
        };
        OutcomeReport {
            kind,
            label: self.label().into(),
        }
    }
}

struct GitHub;

enum Command {
    VerifyAccount,
    OpenAllRepositories,
    OpenRepository(String),
}

impl Command {
    fn id(&self) -> &'static str {
        match self {
            Self::VerifyAccount => "verify_account",
            Self::OpenAllRepositories => "open_all_repositories",
            Self::OpenRepository(_) => "open_repository",
        }
    }
}

fn valid_repository(value: &str) -> bool {
    let Some((owner, name)) = value.split_once('/') else {
        return false;
    };
    owner.len() <= 39
        && owner.split('-').all(|segment| {
            !segment.is_empty() && segment.bytes().all(|c| c.is_ascii_alphanumeric())
        })
        && (1..=100).contains(&name.len())
        && name != "."
        && name != ".."
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'))
}

impl ApplicationModel for GitHub {
    type Facts = Facts;
    type State = Account;
    type Command = Command;
    type Outcome = OutcomeReport;

    fn descriptor(&self) -> ModelDescriptor {
        let states = [
            Account::Expected,
            Account::Different,
            Account::SignedOut,
            Account::Unknown,
        ]
        .map(|account| StateDescriptor {
            id: account.id().into(),
            label: account.label().into(),
            parent: None,
            support: Support::Supported,
        });
        let repository = Parameter {
            kind: ParameterType::Text,
            label: "Repository (owner/name)".into(),
            required: true,
            default: None,
            options: vec![],
            minimum: None,
            maximum: None,
            max_length: Some(140),
        };
        let commands = [
            (
                "verify_account",
                "Verify signed-in GitHub account",
                Default::default(),
            ),
            (
                "open_all_repositories",
                "Open all repositories",
                Default::default(),
            ),
            (
                "open_repository",
                "Open repository",
                [("repository".into(), repository)].into(),
            ),
        ]
        .map(|(id, label, params)| CommandDescriptor {
            id: id.into(),
            label: label.into(),
            params,
            changes_session: false,
            recipe_only: false,
            writes: None,
        });
        ModelDescriptor {
            id: "github_session_check".into(),
            version: "3".into(),
            label: "GitHub account check".into(),
            states: states.into(),
            commands: commands.into(),
            recipes: vec![],
        }
    }

    fn state(&self, observation: &Observation<Facts>) -> Result<Account> {
        Ok(Account::identify(&observation.facts))
    }

    fn state_id(&self, account: &Account) -> String {
        account.id().into()
    }

    fn decode_command(&self, id: &str, params: &Value) -> Result<Command> {
        match id {
            "verify_account" => Ok(Command::VerifyAccount),
            "open_all_repositories" => Ok(Command::OpenAllRepositories),
            "open_repository" => {
                let repository = params
                    .get("repository")
                    .and_then(Value::as_str)
                    .filter(|value| valid_repository(value))
                    .ok_or_else(|| {
                        DriverError::new("invalid_repository", "Enter a repository as owner/name")
                    })?;
                Ok(Command::OpenRepository(repository.into()))
            }
            _ => Err(DriverError::new("invalid_command", "Unknown GitHub action")),
        }
    }

    fn command_available(&self, observation: &Observation<Facts>, id: &str) -> Result<()> {
        if id == "verify_account" {
            return Ok(());
        }
        let facts = &observation.facts;
        if Account::identify(facts) != Account::Expected {
            return Err(DriverError::new(
                "wrong_account",
                "Sign in to the configured GitHub account",
            ));
        }
        match id {
            "open_all_repositories" => {
                if !facts.home_route || facts.repositories_route {
                    return Err(DriverError::new("wrong_page", "Open the GitHub homepage"));
                }
                if !facts.all_repositories_control {
                    return Err(DriverError::new(
                        "control_unavailable",
                        "GitHub's repositories control is unavailable",
                    ));
                }
            }
            "open_repository" if !facts.on_repository_list() => {
                return Err(DriverError::new(
                    "wrong_page",
                    "Open GitHub's All repositories list",
                ));
            }
            "open_repository" => {}
            _ => return Err(DriverError::new("invalid_command", "Unknown GitHub action")),
        }
        Ok(())
    }

    fn authorize(&self, observation: &Observation<Facts>, command: &Command) -> Result<()> {
        self.command_available(observation, command.id())
    }

    fn verify(
        &self,
        _: &Observation<Facts>,
        after: &Observation<Facts>,
        command: &Command,
        _: &Value,
    ) -> Result<OutcomeReport> {
        let facts = &after.facts;
        let account = Account::identify(facts);
        if account != Account::Expected {
            return Ok(account.report());
        }
        let (kind, label) = match command {
            Command::VerifyAccount => return Ok(account.report()),
            Command::OpenAllRepositories if facts.on_repository_list() => {
                (OutcomeKind::Success, "Opened all repositories")
            }
            Command::OpenAllRepositories => (
                OutcomeKind::Unknown,
                "GitHub's repositories list could not be verified",
            ),
            Command::OpenRepository(requested) if facts.shows_repository(requested) => {
                (OutcomeKind::Success, "Opened the requested repository")
            }
            Command::OpenRepository(_) => (
                OutcomeKind::Unknown,
                "The requested repository could not be verified",
            ),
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
    serve(GitHub)
}
