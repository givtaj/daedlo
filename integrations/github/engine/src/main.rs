use daedlo_engine::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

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
}

impl Command {
    fn from_id(id: &str) -> Result<Self> {
        match id {
            "verify_account" => Ok(Self::VerifyAccount),
            "open_all_repositories" => Ok(Self::OpenAllRepositories),
            _ => Err(DriverError::new("invalid_command", "Unknown GitHub action")),
        }
    }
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
        let commands = [
            ("verify_account", "Verify signed-in GitHub account"),
            ("open_all_repositories", "Open all repositories"),
        ]
        .map(|(id, label)| CommandDescriptor {
            id: id.into(),
            label: label.into(),
            params: Default::default(),
            changes_session: false,
            recipe_only: false,
        });
        ModelDescriptor {
            id: "github_session_check".into(),
            version: "2".into(),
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
        if params != &json!({}) {
            return Err(DriverError::new(
                "invalid_command",
                "GitHub actions take no parameters",
            ));
        }
        Command::from_id(id)
    }

    fn command_available(&self, observation: &Observation<Facts>, id: &str) -> Result<()> {
        self.authorize(observation, &Command::from_id(id)?)
    }

    fn authorize(&self, observation: &Observation<Facts>, command: &Command) -> Result<()> {
        if let Command::OpenAllRepositories = command {
            let facts = &observation.facts;
            if Account::identify(facts) != Account::Expected {
                return Err(DriverError::new(
                    "wrong_account",
                    "Sign in to the configured GitHub account",
                ));
            }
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
        Ok(())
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
        if matches!(command, Command::VerifyAccount) || account != Account::Expected {
            return Ok(account.report());
        }
        if facts.repositories_route && !facts.home_route && facts.repositories_marker {
            Ok(OutcomeReport {
                kind: OutcomeKind::Success,
                label: "Opened all repositories".into(),
            })
        } else {
            Ok(OutcomeReport {
                kind: OutcomeKind::Unknown,
                label: "GitHub's repositories list could not be verified".into(),
            })
        }
    }

    fn outcome_report(&self, outcome: &OutcomeReport) -> OutcomeReport {
        outcome.clone()
    }
}

fn main() -> std::io::Result<()> {
    serve(GitHub)
}
