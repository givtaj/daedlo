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

/// What one of GitHub's visibility witnesses says: the lock in the breadcrumb
/// link, the visible repository label or the `repository_public` metadata.
/// Several disagreeing values of one witness are ambiguous.
#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Visibility {
    Private,
    Public,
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
    /// DAEDLO_GITHUB_TEST_REPOSITORY as configured; validated here.
    test_repository: Option<String>,
    issues_route: Option<String>,
    new_issue_route: Option<String>,
    issue_route: Option<String>,
    issue_number: Option<u64>,
    issue_title: Option<String>,
    visibility_label: Visibility,
    visibility_metadata: Visibility,
    visibility_lock: Visibility,
    issues_control: bool,
    new_issue_control: bool,
    title_field: bool,
    create_control: bool,
}

fn same(value: Option<&str>, expected: &str) -> bool {
    value.is_some_and(|value| value.eq_ignore_ascii_case(expected))
}

impl Facts {
    /// Each observation names one GitHub route; several would be contradictory.
    fn single_route(&self) -> bool {
        [
            self.home_route,
            self.repositories_route,
            self.repository_route.is_some(),
            self.issues_route.is_some(),
            self.new_issue_route.is_some(),
            self.issue_route.is_some(),
        ]
        .into_iter()
        .filter(|route| *route)
        .count()
            == 1
    }

    fn on_repository_list(&self) -> bool {
        self.repositories_route
            && self.repositories_marker
            && self.single_route()
            && self.repository_marker.is_none()
    }

    /// Route and GitHub's repository metadata are two independent witnesses.
    fn identifies(&self, route: &Option<String>, requested: &str) -> bool {
        self.single_route()
            && same(route.as_deref(), requested)
            && same(self.repository_marker.as_deref(), requested)
    }

    fn shows_repository(&self, requested: &str) -> bool {
        self.identifies(&self.repository_route, requested)
    }

    fn shows_issues(&self, requested: &str) -> bool {
        self.identifies(&self.issues_route, requested) && self.new_issue_control
    }

    fn shows_new_issue_form(&self, requested: &str) -> bool {
        self.identifies(&self.new_issue_route, requested) && self.title_field && self.create_control
    }

    fn shown_issue(&self, requested: &str) -> Option<u64> {
        if self.identifies(&self.issue_route, requested) {
            self.issue_number
        } else {
            None
        }
    }

    /// The route repository, whichever repository page is shown.
    fn route_repository(&self) -> Option<&str> {
        self.repository_route
            .as_deref()
            .or(self.issues_route.as_deref())
            .or(self.new_issue_route.as_deref())
            .or(self.issue_route.as_deref())
    }

    fn test_repository(&self) -> Result<&str> {
        match self.test_repository.as_deref() {
            None => Err(DriverError::new(
                "test_repository_unset",
                "Set DAEDLO_GITHUB_TEST_REPOSITORY to owner/name of your private test repository",
            )),
            Some(value) if !valid_repository(value) => Err(DriverError::new(
                "test_repository_invalid",
                "DAEDLO_GITHUB_TEST_REPOSITORY must be owner/name of your private test repository",
            )),
            Some(value) => Ok(value),
        }
    }

    /// Guards a test-issue step on a page of the configured repository.
    fn on_test_repository(&self, route: &Option<String>, page: &str) -> Result<&str> {
        let repository = self.test_repository()?;
        let Some(shown) = self.route_repository() else {
            return Err(DriverError::new("wrong_page", page));
        };
        if !shown.eq_ignore_ascii_case(repository) {
            return Err(DriverError::new(
                "wrong_repository",
                "This is not the repository in DAEDLO_GITHUB_TEST_REPOSITORY",
            ));
        }
        if !self.identifies(route, repository) {
            return Err(DriverError::new("wrong_page", page));
        }
        Ok(repository)
    }

    /// GitHub draws a lock in its breadcrumb link to a private repository on
    /// each of the repository's pages: that lock is required. On the
    /// repository's own page the Private label is required too. A label or
    /// page metadata that says public refuses; GitHub leaves that metadata out
    /// of private pages, so its absence decides nothing. A refusal names every
    /// reason it found.
    fn private_repository(&self, label_required: bool) -> Result<()> {
        let lock = match self.visibility_lock {
            Visibility::Private => None,
            Visibility::Absent => Some("its breadcrumb shows no link to it"),
            Visibility::Public => Some("its breadcrumb link shows no lock"),
            Visibility::Ambiguous => Some("its breadcrumb links disagree about the lock"),
        };
        let label = match self.visibility_label {
            Visibility::Private => None,
            Visibility::Absent if !label_required => None,
            Visibility::Absent => Some("no Private label is shown beside its name"),
            Visibility::Public => Some("the label beside its name says Public or Internal"),
            Visibility::Ambiguous => Some("the labels beside its name conflict"),
        };
        let metadata = match self.visibility_metadata {
            Visibility::Private | Visibility::Absent => None,
            Visibility::Public => Some("its page metadata says repository_public is true"),
            Visibility::Ambiguous => {
                Some("its page metadata has conflicting or unknown repository_public values")
            }
        };
        let reasons: Vec<&str> = [lock, label, metadata].into_iter().flatten().collect();
        if reasons.is_empty() {
            return Ok(());
        }
        Err(DriverError::new(
            "not_private",
            format!(
                "GitHub does not identify the test repository as private: {}",
                reasons.join(", and ")
            ),
        ))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Readback {
    count: u64,
    matching: bool,
    number: Option<u64>,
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
    OpenIssues,
    OpenNewIssue,
    /// The trimmed title GitHub stores.
    CreateIssue(String),
}

impl Command {
    fn id(&self) -> &'static str {
        match self {
            Self::VerifyAccount => "verify_account",
            Self::OpenAllRepositories => "open_all_repositories",
            Self::OpenRepository(_) => "open_repository",
            Self::OpenIssues => "open_issues",
            Self::OpenNewIssue => "open_new_issue",
            Self::CreateIssue(_) => "create_issue",
        }
    }
}

const TITLE_LIMIT: usize = 256;
const TEST_ISSUE_TITLE: &str = "Daedlo check";

fn issue_title(params: &Value) -> Result<String> {
    let raw = params.get("title").and_then(Value::as_str).unwrap_or("");
    let title = raw.trim();
    if title.is_empty() {
        return Err(DriverError::new("title_required", "Enter an issue title"));
    }
    if raw.chars().any(char::is_control) {
        return Err(DriverError::new(
            "title_invalid",
            "Use a single-line issue title without control characters",
        ));
    }
    if title.chars().count() > TITLE_LIMIT {
        return Err(DriverError::new(
            "title_too_long",
            "GitHub issue titles are limited to 256 characters",
        ));
    }
    Ok(title.into())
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
        let title = Parameter {
            kind: ParameterType::Text,
            label: "Issue title".into(),
            required: true,
            default: None,
            options: vec![],
            minimum: None,
            maximum: None,
            max_length: Some(TITLE_LIMIT),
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
            (
                "open_issues",
                "Open test repository issues",
                Default::default(),
            ),
            ("open_new_issue", "Open new issue form", Default::default()),
            (
                "create_issue",
                "Create issue",
                [("title".into(), title)].into(),
            ),
        ]
        .map(|(id, label, params)| CommandDescriptor {
            id: id.into(),
            label: label.into(),
            params,
            changes_session: false,
            // Steps 2 and 3 run only inside the recipe, so step 1 has always
            // checked the Private label on the repository's own page.
            recipe_only: matches!(id, "open_new_issue" | "create_issue"),
            writes: None,
        });
        ModelDescriptor {
            id: "github_session_check".into(),
            version: "4".into(),
            label: "GitHub account check".into(),
            states: states.into(),
            commands: commands.into(),
            recipes: vec![RecipeDescriptor {
                id: "create_test_issue".into(),
                label: "Create a test issue".into(),
                steps: vec![
                    RecipeStep {
                        command: "open_issues".into(),
                        params: Value::Object(Default::default()),
                    },
                    RecipeStep {
                        command: "open_new_issue".into(),
                        params: Value::Object(Default::default()),
                    },
                    RecipeStep {
                        command: "create_issue".into(),
                        params: serde_json::json!({ "title": TEST_ISSUE_TITLE }),
                    },
                ],
            }],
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
            "open_issues" => Ok(Command::OpenIssues),
            "open_new_issue" => Ok(Command::OpenNewIssue),
            "create_issue" => Ok(Command::CreateIssue(issue_title(params)?)),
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
            "open_issues" => {
                facts.on_test_repository(
                    &facts.repository_route,
                    "Open the repository in DAEDLO_GITHUB_TEST_REPOSITORY",
                )?;
                // On its own page the repository must also show GitHub's Private label.
                facts.private_repository(true)?;
                if !facts.issues_control {
                    return Err(DriverError::new(
                        "control_unavailable",
                        "GitHub's Issues tab is unavailable",
                    ));
                }
            }
            "open_new_issue" => {
                facts.on_test_repository(
                    &facts.issues_route,
                    "Open the issues of the repository in DAEDLO_GITHUB_TEST_REPOSITORY",
                )?;
                facts.private_repository(false)?;
                if !facts.new_issue_control {
                    return Err(DriverError::new(
                        "control_unavailable",
                        "GitHub's New issue link is unavailable",
                    ));
                }
            }
            "create_issue" => {
                facts.on_test_repository(
                    &facts.new_issue_route,
                    "Open the new-issue form of the repository in DAEDLO_GITHUB_TEST_REPOSITORY",
                )?;
                facts.private_repository(false)?;
                if !facts.title_field || !facts.create_control {
                    return Err(DriverError::new(
                        "control_unavailable",
                        "GitHub's issue form is unavailable",
                    ));
                }
            }
            _ => return Err(DriverError::new("invalid_command", "Unknown GitHub action")),
        }
        Ok(())
    }

    fn authorize(&self, observation: &Observation<Facts>, command: &Command) -> Result<()> {
        self.command_available(observation, command.id())
    }

    fn authorize_recipe(&self, observation: &Observation<Facts>, id: &str) -> Result<()> {
        if id != "create_test_issue" {
            return Err(DriverError::new("unknown_recipe", "Unknown GitHub recipe"));
        }
        self.command_available(observation, "open_issues")
    }

    fn verify(
        &self,
        _: &Observation<Facts>,
        after: &Observation<Facts>,
        command: &Command,
        evidence: &Value,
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
            Command::OpenIssues
                if facts
                    .test_repository()
                    .is_ok_and(|repository| facts.shows_issues(repository)) =>
            {
                (OutcomeKind::Success, "Opened the test repository's issues")
            }
            Command::OpenIssues => (
                OutcomeKind::Unknown,
                "The test repository's issues could not be verified",
            ),
            Command::OpenNewIssue
                if facts
                    .test_repository()
                    .is_ok_and(|repository| facts.shows_new_issue_form(repository)) =>
            {
                (OutcomeKind::Success, "Opened the new-issue form")
            }
            Command::OpenNewIssue => (
                OutcomeKind::Unknown,
                "The new-issue form could not be verified",
            ),
            Command::CreateIssue(title) => verify_issue(facts, title, evidence),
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

/// A created issue needs the flow's issue page and an independent browser
/// readback that agree: the adapter loads the issue page and the issues list
/// fresh in another tab. Missing or malformed readback is never success.
fn verify_issue(facts: &Facts, title: &str, evidence: &Value) -> (OutcomeKind, &'static str) {
    let Some(number) = facts
        .test_repository()
        .ok()
        .and_then(|repository| facts.shown_issue(repository))
    else {
        return (OutcomeKind::Unknown, "GitHub did not show the new issue");
    };
    if facts.issue_title.as_deref().map(str::trim) != Some(title) {
        return (
            OutcomeKind::Unknown,
            "The shown issue title does not match the request",
        );
    }
    if evidence.as_object().is_some_and(|fields| fields.is_empty()) {
        return (
            OutcomeKind::Unknown,
            "Independent issue readback unavailable",
        );
    }
    match serde_json::from_value::<Readback>(evidence.clone()) {
        Ok(readback)
            if readback.count == 1 && readback.matching && readback.number == Some(number) =>
        {
            (OutcomeKind::Success, "Exactly one matching issue confirmed")
        }
        _ => (
            OutcomeKind::Unknown,
            "Readback did not confirm exactly one matching issue",
        ),
    }
}

fn main() -> std::io::Result<()> {
    serve(GitHub)
}
