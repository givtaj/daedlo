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

Daedlo checks the save through GitHub's pages only, in the same signed-in Chrome. It calls no GitHub API and needs no token. Before typing the title, it opens a new tab, loads the repository's issues list (all states, newest first), notes the highest issue number and closes the tab. If that list cannot be read, it creates nothing. After the click it opens another tab and:

1. loads the new issue's page (the number from the page the click landed on) and checks the repository, the exact title and that the author is `DAEDLO_GITHUB_LOGIN`;
2. loads the issues list again and counts issues with that exact title, opened by your account, numbered above the one noted before the click. GitHub's list can show a new issue a few seconds late, so Daedlo reads it up to 6 times, 1.5 seconds apart, and stops as soon as the new issue is listed.

The tab is then closed and the GitHub tab you started from is brought back to the front. Daedlo reports **Exactly one matching issue confirmed** and the effect `saved` only when both pages agree: one such issue in the list, with the number of the page the click landed on. Otherwise the outcome is `unknown` and the effect `uncertain`, for example when the list shows two matching issues, the issue page shows another author, or the list still lacks the issue after the last read. Running the recipe twice within a few seconds can also give `unknown`, because the earlier issue may not be listed yet when the second run notes the highest number.

## Run from the repository root

Follow the [source checkout setup](../../CONTRIBUTING.md#set-up-a-source-checkout). Open [the GitHub homepage](https://github.com/) in your regular Chrome profile. Use the GitHub login shown in your account menu for `DAEDLO_GITHUB_LOGIN`.

```sh
cargo build --locked --manifest-path integrations/github/engine/Cargo.toml
DAEDLO_GITHUB_LOGIN=your-github-login node packages/runtime/src/cli.mjs \
  --project integrations/github/project.mjs --use-my-open-chrome
```

Approve Chrome’s connection request. If Daedlo offers several GitHub tabs, choose the homepage or the **All repositories** tab you intend to use. Open the monitor URL printed by the CLI and click **Open all repositories**. To run it again, use Back in the GitHub tab. See [Use my open Chrome](../../packages/runtime/README.md#use-my-open-chrome) for connection setup and the optional local server address.

For test issues, open your private test repository's **Code** page in that Chrome profile and also set `DAEDLO_GITHUB_TEST_REPOSITORY`:

```sh
DAEDLO_GITHUB_LOGIN=your-github-login \
DAEDLO_GITHUB_TEST_REPOSITORY=your-github-login/your-private-test-repository \
  node packages/runtime/src/cli.mjs \
  --project integrations/github/project.mjs --use-my-open-chrome
```

Choose the repository tab when Daedlo asks, then run **Create a test issue** in the monitor. Without `DAEDLO_GITHUB_TEST_REPOSITORY`, or with a value that is not `owner/name`, the issue actions stay unavailable and the account and repository actions work as before.

## Run the regression checks

After building the model, run both commands from the repository root. The browser check serves synthetic GitHub pages, including the issue page and issues list the readback loads, in a disposable Chromium context. Its browser uses a proxy that refuses every connection, so a request the fixtures do not serve fails instead of reaching github.com. It also checks that no request goes to `api.github.com`. It does not read your `DAEDLO_GITHUB_TEST_REPOSITORY`.

```sh
node integrations/github/model-test.mjs
node integrations/github/synthetic-test.mjs
```
