# Daedlo technical docs

Read the [on-site guide](https://daedlo.com/docs) to follow a recorded example through setup and troubleshooting. This index also links to the detailed source references.

## How do I run one flow in my project?

- **Browser journey.** On macOS arm64, open your app in Codex and choose one existing flow. Your project supplies its model, browser adapter and fixture. Keep the tested viewer command and report so a teammate can repeat the run. [Assisted setup](https://daedlo.com/install#agent) · [Worked handoff](agent-onboarding.md#worked-first-flow-handoff)
- **Swagger UI.** Use the standalone CLI and a profile listing allowed operations. Writes require separate permission. [Supported OpenAPI subset](../integrations/swagger/README.md#compatibility) · [Launch from the verified kit](../integrations/swagger/README.md#start-from-the-verified-installed-kit)
- **Existing Compose stack.** Build the runtime and matching model SDK locally, then connect your app’s integration as a service. [Compose prerequisites](compose.md#before-you-start)

## What proves the flow worked?

In the recorded Roots Journal keyboard save, the browser completed ten steps and the application reported `saved`. An independent API read found exactly one new row. Reloading the browser showed the same row with zero further writes. [Roots recording](https://daedlo.com/demo.html#roots-recording) · [Recorded values](../website/public/demo-roots-evidence.json)

For a negative case, Architecture Studio’s editor detected an empty model name and made Save and Reload unavailable. The workspace received zero PUT requests and its revision stayed unchanged. This measured client-side validation before any save request reached the server. [Architecture Studio recording](https://daedlo.com/demo.html#architecture-recording) · [Recorded values](../website/public/demo-evidence.json)

## What do I check when something goes wrong?

- **The save finished with an uncertain effect.** Read back the exact operation independently. If proof arrives after finalization, keep a separate record linked by `runId`. [Persistence evidence](evidence-reporting.md#connect-independent-verification-before-the-result-is-frozen)
- **The managed viewer lost observation.** Use `status` on the existing owner to obtain a fresh measurement. [Recover observation](native-setup.md#recover-observation-in-the-existing-owned-session)
- **A managed report failed to archive.** Repair local storage and use `retry-evidence` to archive the existing result. [Evidence and recovery](native-setup.md#evidence-and-recovery)

## Where do I check contracts and tested versions?

Read the [shared contracts](contracts.md) for runtime and integration responsibilities, the [contributor setup](../CONTRIBUTING.md#set-up-a-source-checkout) to run the independent fixture, and the [verification record](verification.md) for dated results, versions and limits.
