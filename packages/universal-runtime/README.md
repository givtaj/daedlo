# Daedlo Universal runtime

This standalone recorder for the Universal alpha.7 workspace provides
guarded browser sessions and version-1 live run journals. A healthy slow status
read keeps Save usable. Stop requires fresh status for the current run.

From 0.1.0-alpha.8 the recorder ships the shared Daedlo runtime in
`packages/runtime/src`; this directory holds only the package metadata. The
release script stages that source when it packs the archive, so runtime fixes
on `main` reach the recorder without a second copy.

Use Node 22.23.4 or 24.22.2 and npm 11.21.2. From the directory containing the
verified recorder archive, install it in a fresh consumer and check its executable:

```sh
npm install --prefix ./recorder-consumer --workspaces=false --ignore-scripts --no-audit --no-fund ./daedlo-universal-runtime-0.1.0-alpha.8.tgz
./recorder-consumer/node_modules/.bin/daedlo-universal-runtime --help
```

To run a project, supply its accepted Rust model, browser adapter and the
Chromium build for Playwright 1.65.0. The published Universal alpha.7 kit
includes recorder alpha.6. The standalone recorder uses its own archive.

```js
import {
  createDriverSession,
  RUNTIME_CAPABILITIES,
} from "@daedlo/universal-runtime";
```

Supply `runJournal.startRun` and `runJournal.beforeEffect` when you create the
session, then persist the completed report for the same run through the
Universal writer. The recorder example in the release guide covers registration,
observing the result, independent application readback and closing the writer.
Storage-only repair retries the writer. Each new application command requires
a fresh observation and the integration's authorization.

The command-line entry is `daedlo-universal-runtime`. A plain CLI project uses
the integration's session factory to supply its journal. The default adapter-only
session does not start recording automatically. For the typed interfaces see
`src/index.d.ts`. The complete release instructions accompany the download.

This package includes the Apache-2.0 license, preserved MIT terms and third-party
notices. The application retains ownership of its models, data and adapters.
