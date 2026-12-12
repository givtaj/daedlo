# GitHub in your open Chrome

On the signed-in GitHub homepage, **Verify signed-in GitHub account** checks whether the selected tab identifies the account you configured. **Open all repositories** brings that tab forward and clicks GitHub’s **All repositories** link. Daedlo reports success when it observes the configured account, the `/repos` page, the **My repositories** link and the repository filter.

From **All repositories**, enter the full GitHub name in **Repository (owner/name)** and click **Open repository**. If the matching link is missing from the current results, Daedlo searches by repository name and follows the exact owner/name link. It verifies the configured account, the URL and GitHub’s repository identity before reporting success. Use Back in the GitHub tab to choose another repository.

## Create a test issue in a private repository

This is a write flow, so it only works in one private repository that you name. Create a private repository for testing with Issues turned on and no issue templates; Daedlo does not handle GitHub's template chooser. Each run opens a real issue. Close or delete test issues yourself afterwards.

Start on the repository's **Code** page and run **Create a test issue**. It takes three steps, each checked before and after its click:

1. **Open test repository issues** clicks the **Issues** tab. The page must show GitHub's **Private** label, and GitHub's page metadata must mark the repository private.
2. **Open new issue form** clicks **New issue** on that repository's issue list.
3. **Create issue** types the title (`Daedlo check` in the recipe) and clicks GitHub's create button, then waits for the new issue page.

The Rust model refuses each step unless you are signed in as `DAEDLO_GITHUB_LOGIN`, the page belongs to `DAEDLO_GITHUB_TEST_REPOSITORY` by both its URL and GitHub's repository metadata, and GitHub marks that repository private. A blank title is refused with `title_required` before anything is typed or clicked. The run shows as rejected and the effect as `not_attempted`.

After the click, Daedlo reads your issues back from GitHub's REST API. It reports **Exactly one matching issue confirmed** and the effect `saved` only when the API lists exactly one issue with that title, created by your account since the run started, and its number matches the issue page. Otherwise the outcome is `unknown` and the effect `uncertain`, including when no token is set or the API call fails. The token is read from the environment for each readback. Daedlo does not print it, store it or put it in reports.

### Make a read-only token for the readback

In GitHub, open **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** and choose **Generate new token**. Use a short expiration and select:

- **Resource owner:** the account that owns the test repository.
- **Repository access:** **Only select repositories**, then only the test repository.
- **Repository permissions:** **Issues: Read-only**. GitHub adds **Metadata: Read-only** itself.

Do not grant write access: Daedlo creates the issue through the page in your signed-in Chrome, not through the API.

## Run from the repository root

Follow the [source checkout setup](../../CONTRIBUTING.md#set-up-a-source-checkout). Open [the GitHub homepage](https://github.com/) in your regular Chrome profile. Use the GitHub login shown in your account menu for `DAEDLO_GITHUB_LOGIN`.

```sh
cargo build --locked --manifest-path integrations/github/engine/Cargo.toml
DAEDLO_GITHUB_LOGIN=your-github-login node packages/runtime/src/cli.mjs \
  --project integrations/github/project.mjs --use-my-open-chrome
```

Approve Chrome’s connection request. If Daedlo offers several GitHub tabs, choose the homepage or the **All repositories** tab you intend to use. Open the monitor URL printed by the CLI and click **Open all repositories**. To run it again, use Back in the GitHub tab. See [Use my open Chrome](../../packages/runtime/README.md#use-my-open-chrome) for connection setup and the optional local server address.

For test issues, open your private test repository's **Code** page in that Chrome profile and set the two extra variables. `read -rs` keeps the token out of your shell history: paste it and press Enter.

```sh
read -rs DAEDLO_GITHUB_TOKEN && export DAEDLO_GITHUB_TOKEN
DAEDLO_GITHUB_LOGIN=your-github-login \
DAEDLO_GITHUB_TEST_REPOSITORY=your-github-login/your-private-test-repository \
  node packages/runtime/src/cli.mjs \
  --project integrations/github/project.mjs --use-my-open-chrome
```

Choose the repository tab when Daedlo asks, then run **Create a test issue** in the monitor. Without `DAEDLO_GITHUB_TEST_REPOSITORY`, or with a value that is not `owner/name`, the issue actions stay unavailable and the account and repository actions work as before.

## Run the regression checks

After building the model, run both commands from the repository root. The browser check serves synthetic GitHub pages in a disposable Chromium context and a fake issues API on `127.0.0.1`. Its browser uses a proxy that refuses every connection, so a request the fixtures do not serve fails instead of reaching github.com. It does not read your `DAEDLO_GITHUB_TEST_REPOSITORY` or `DAEDLO_GITHUB_TOKEN`.

```sh
node integrations/github/model-test.mjs
node integrations/github/synthetic-test.mjs
```
