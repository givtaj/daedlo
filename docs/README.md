# Daedlo technical docs

Read the [on-site guide](https://daedlo.com/docs) to run a sample save, follow a recorded example and continue through setup and troubleshooting. This index also links to the detailed source references.

## Where do I start?

Run the sample save. On macOS or Linux, three commands run a disposable note editor without a coding agent or an account. One save succeeds, a second is refused, and you read both reports. It has been run on Apple silicon Macs and, in CI, on Ubuntu 24.04; Intel Macs and Windows are untested. [Sample walkthrough](https://daedlo.com/docs#sample-save) · [Commands in the README](../README.md#start-here-run-a-sample-save)

Trying Daedlo with someone new? The [tester guide](tester-guide.md) says what to time and what to note.

## How do I run one flow in my project?

- **Browser journey.** After the sample, on an Apple silicon Mac, open your app in your coding agent and choose one existing flow. Your project supplies its model, browser adapter and fixture. The first run uses the plain `daedlo` CLI; managed updates are a later step. Keep the tested launch command and the reports so a teammate can repeat the run. [First-run prompt](https://daedlo.com/install#agent) · [Worked handoff](agent-onboarding.md#worked-first-flow-handoff)
- **Swagger UI.** Use the standalone CLI and a profile listing allowed operations. Writes require separate permission. [Supported OpenAPI subset](../integrations/swagger/README.md#compatibility) · [Launch from the verified kit](../integrations/swagger/README.md#start-from-the-verified-installed-kit)
- **Existing Compose stack.** Build the runtime and matching model SDK locally, then connect your app’s integration as a service. [Compose prerequisites](compose.md#before-you-start)

## What proves the flow worked?

In the recorded Roots Journal keyboard save, the browser completed ten steps and the application reported `saved`. An independent API read found exactly one new row. Reloading the browser showed the same row with zero further writes. [Roots recording](https://daedlo.com/demo.html#roots-recording) · [Recorded values](../website/public/demo-roots-evidence.json)

For a negative case, Architecture Studio’s editor detected an empty model name and made Save and Reload unavailable. The workspace received zero PUT requests and its revision stayed unchanged. This measured client-side validation before any save request reached the server. [Architecture Studio recording](https://daedlo.com/demo.html#architecture-recording) · [Recorded values](../website/public/demo-evidence.json)

## What do I check when something goes wrong?

- **A first-run report is missing.** The plain `daedlo` CLI writes the `--report` file once, when you stop it with Ctrl+C, and it keeps up to 1,000 completed runs of that launch. Check that the report directory existed before launch, then relaunch with a new report file name. [Complete the first onboarding](agent-onboarding.md#complete-the-first-onboarding)
- **The save finished with an uncertain effect.** Read back the exact operation independently. If proof arrives after finalization, keep a separate record linked by `runId`. [Persistence evidence](evidence-reporting.md#connect-independent-verification-before-the-result-is-frozen)
- **After you add managed updates: the managed viewer lost observation.** Use `status` on the existing owner to obtain a fresh measurement. [Recover observation](native-setup.md#recover-observation-in-the-existing-owned-session)
- **After you add managed updates: a managed report failed to archive.** Repair local storage and use `retry-evidence` to archive the existing result. [Evidence and recovery](native-setup.md#evidence-and-recovery)

## Where do I check contracts and tested versions?

Read the [shared contracts](contracts.md) for runtime and integration responsibilities, the [contributor setup](../CONTRIBUTING.md#set-up-a-source-checkout) to run the independent fixture, and the [verification record](verification.md) for dated results, versions and limits.
