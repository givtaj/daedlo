//! Narrow observation model for the isolated, synthetic check-in recording.
use daedlo_engine::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
enum Phase {
    #[serde(rename = "Editing::Draft")]
    Draft,
    #[serde(rename = "Editing::Saving")]
    Saving,
    #[serde(rename = "Recovery::Uncertain")]
    Uncertain,
    #[serde(rename = "Recovery::Refresh")]
    Refreshing,
    Loading,
    Viewing,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Facts {
    phase: Phase,
    intent_matches: bool,
    operation_matches: bool,
    locked: bool,
    recorded: bool,
}

enum Command {
    Save,
    Retry,
    Reload,
}
struct Checkin;

impl ApplicationModel for Checkin {
    type Facts = Facts;
    type State = Phase;
    type Command = Command;
    type Outcome = OutcomeReport;

    fn descriptor(&self) -> ModelDescriptor {
        serde_json::from_value(json!({
            "id":"roots.checkin","version":"1","label":"Roots daily check-in",
            "states":[
                {"id":"checkin","label":"Daily check-in","parent":null,"support":"supported"},
                {"id":"draft","label":"Sample draft","parent":"checkin","support":"supported"},
                {"id":"pending","label":"Reading or saving","parent":"checkin","support":"supported"},
                {"id":"uncertain","label":"Save unconfirmed","parent":"checkin","support":"supported"},
                {"id":"viewing","label":"Saved check-in","parent":"checkin","support":"supported"}
            ],
            "commands":[
                {"id":"save","label":"Save check-in","params":{}},
                {"id":"retry","label":"Retry same save","params":{}},
                {"id":"reload","label":"Reload and compare","params":{}}
            ],
            "recipes":[]
        })).expect("static descriptor")
    }
    fn state(&self, observation: &Observation<Facts>) -> Result<Phase> {
        Ok(observation.facts.phase)
    }
    fn state_id(&self, phase: &Phase) -> String {
        match phase {
            Phase::Draft => "draft",
            Phase::Uncertain => "uncertain",
            Phase::Loading | Phase::Refreshing | Phase::Saving => "pending",
            Phase::Viewing => "viewing",
        }
        .into()
    }
    fn decode_command(&self, id: &str, params: &Value) -> Result<Command> {
        if params != &json!({}) {
            return Err(DriverError::new("invalid_params", "No parameters expected"));
        }
        match id {
            "save" => Ok(Command::Save),
            "retry" => Ok(Command::Retry),
            "reload" => Ok(Command::Reload),
            _ => Err(DriverError::new(
                "unknown_command",
                "Unknown check-in command",
            )),
        }
    }
    fn command_available(&self, obs: &Observation<Facts>, id: &str) -> Result<()> {
        self.authorize(obs, &self.decode_command(id, &json!({}))?)
    }
    fn authorize(&self, obs: &Observation<Facts>, command: &Command) -> Result<()> {
        let f = &obs.facts;
        let allowed = match command {
            Command::Save => f.phase == Phase::Draft && f.intent_matches && !f.locked,
            Command::Retry => {
                f.phase == Phase::Uncertain && f.intent_matches && f.locked && f.operation_matches
            }
            Command::Reload => f.phase == Phase::Viewing && f.recorded,
        };
        if obs.connected && allowed {
            Ok(())
        } else {
            Err(DriverError::new(
                "command_disabled",
                "Expected synthetic check-in state not found",
            ))
        }
    }
    fn verify(
        &self,
        before: &Observation<Facts>,
        after: &Observation<Facts>,
        command: &Command,
        evidence: &Value,
    ) -> Result<OutcomeReport> {
        self.authorize(before, command)?;
        let f = &after.facts;
        let (kind, label) = if before.session != after.session || !after.connected {
            (OutcomeKind::Unknown, "Session unavailable")
        } else if matches!(command, Command::Save)
            && f.phase == Phase::Uncertain
            && f.intent_matches
            && f.operation_matches
            && f.locked
        {
            (
                OutcomeKind::RecoverableError,
                "Save acknowledgement missing",
            )
        } else if f.phase == Phase::Viewing
            && f.recorded
            && evidence == &json!({"matches":true,"count":1})
        {
            (OutcomeKind::Success, "One matching check-in verified")
        } else {
            (
                OutcomeKind::Unknown,
                "The independent read did not confirm the requested check-in",
            )
        };
        Ok(OutcomeReport {
            kind,
            label: label.into(),
        })
    }
    fn outcome_report(&self, report: &OutcomeReport) -> OutcomeReport {
        report.clone()
    }
}
fn main() -> std::io::Result<()> {
    serve(Checkin)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn view(phase: Phase) -> Observation<Facts> {
        Observation {
            connected: true,
            session: "synthetic-owner".into(),
            facts: Facts {
                phase,
                intent_matches: true,
                operation_matches: phase == Phase::Uncertain,
                locked: phase == Phase::Uncertain,
                recorded: phase == Phase::Viewing,
            },
        }
    }

    #[test]
    fn only_a_locked_matching_intent_can_be_retried() {
        let draft = view(Phase::Draft);
        let mut recovery = view(Phase::Uncertain);
        assert!(Checkin.authorize(&draft, &Command::Retry).is_err());
        assert!(Checkin.authorize(&recovery, &Command::Save).is_err());
        assert!(Checkin.authorize(&recovery, &Command::Retry).is_ok());
        recovery.facts.locked = false;
        assert!(Checkin.authorize(&recovery, &Command::Retry).is_err());
        recovery.facts.locked = true;
        recovery.facts.operation_matches = false;
        assert!(Checkin.authorize(&recovery, &Command::Retry).is_err());
        assert_eq!(
            Checkin
                .verify(&draft, &recovery, &Command::Save, &Value::Null)
                .unwrap()
                .kind,
            OutcomeKind::Unknown
        );
    }

    #[test]
    fn saved_screen_alone_cannot_confirm_the_original_checkin() {
        let before = view(Phase::Viewing);
        let mut after = view(Phase::Viewing);
        let compare = |observed: &Observation<Facts>, evidence| {
            Checkin
                .verify(&before, observed, &Command::Reload, &evidence)
                .unwrap()
                .kind
        };
        let matching = json!({"matches":true,"count":1});
        assert_eq!(compare(&after, matching.clone()), OutcomeKind::Success);
        for rejected in [
            Value::Null,
            json!({"matches":false,"count":1}),
            json!({"matches":true,"count":0}),
            json!({"matches":true,"count":2}),
        ] {
            assert_eq!(compare(&after, rejected), OutcomeKind::Unknown);
        }
        after.session = "different".into();
        assert_eq!(compare(&after, matching), OutcomeKind::Unknown);
    }
}
