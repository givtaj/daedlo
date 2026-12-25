# GitHub in your open Chrome

On the signed-in GitHub homepage, **Verify signed-in GitHub account** checks whether the selected tab identifies the account you configured. **Open all repositories** brings that tab forward and clicks GitHub’s **All repositories** link. Daedlo reports success when it observes the configured account, the `/repos` page, the **My repositories** link and the repository filter.

From **All repositories**, enter the full GitHub name in **Repository (owner/name)** and click **Open repository**. If the matching link is missing from the current results, Daedlo searches by repository name and follows the exact owner/name link. It verifies the configured account, the URL and GitHub’s repository identity before reporting success. Use Back in the GitHub tab to choose another repository.

## Create a test issue in a private repository

This is a write flow, so it only works in one private repository that you name. Create a private repository for testing with Issues turned on and no issue templates; Daedlo does not handle GitHub's template chooser. Each run opens a real issue. Close or delete test issues yourself afterwards.

Start on the repository's **Code** page and run **Create a test issue**. It takes three steps, each checked before and after it acts:

1. **Open test repository issues** clicks the **Issues** tab. The page must show GitHub's **Private** label beside the repository's name.
2. **Open new issue form** checks that the issues list shows GitHub's **New issue** link for that repository, then opens the repository's new-issue page, `/owner/name/issues/new`, in the same tab. It does not click the link: GitHub's **New issue** button opens a dialog instead of that page.
3. **Create issue** types the title `Daedlo check` and clicks GitHub's create button, then waits for the new issue page.

Steps 2 and 3 run only inside the recipe, so step 1 always checks the **Private** label first; the monitor does not offer them on their own. The Rust model refuses each step unless you are signed in as `DAEDLO_GITHUB_LOGIN`, the page belongs to `DAEDLO_GITHUB_TEST_REPOSITORY` by both its URL and GitHub's repository metadata, and the page shows GitHub's lock in its breadcrumb link to that repository. A visibility label or page metadata that says the repository is public refuses the step too. GitHub leaves that metadata out of a private repository's pages, so its absence decides nothing. If GitHub changes its page header so that Daedlo no longer finds that link or its lock, every step is refused and the refusal names what is missing. A step refused at its start stops the recipe before it types or clicks anything, and the effect is `not_attempted`. Step 3 checks the page again before each character it types, so a refusal there can leave part of the title in the form.

Daedlo checks the save through GitHub's pages only, in the same signed-in Chrome. It calls no GitHub API and needs no token. Before typing the title, it opens a new tab, loads the repository's issues list (all states, newest first), notes the highest issue number and closes the tab. If that list cannot be read, it creates nothing: Daedlo must recognize at least one issue row, or GitHub's empty-list message inside the list. After the click it opens another tab and:

1. loads the new issue's page (the number from the page the click landed on) and checks the repository, the exact title and that the author is `DAEDLO_GITHUB_LOGIN`;
2. loads the issues list again and counts issues with that exact title, opened by your account, numbered above the one noted before the click. Daedlo assumes that GitHub's list can show a new issue a few seconds late, so it reads the list up to 6 times, 1.5 seconds apart, and stops as soon as the new issue is listed.

The tab is then closed and the GitHub tab you started from is brought back to the front. The outcome is **Exactly one matching issue confirmed** (`success`) only when three views agree: the tab the click landed on shows your account and the new issue's page in the test repository with the exact title; the freshly loaded issue page shows the repository, the exact title and your account as author; and the list shows exactly one such issue, with that page's number. The effect is `saved` when the issue page and the list agree on the issue whose number the clicked tab shows, even if that tab shows another title or no title: the outcome is then `unknown` (or `validation` if that tab shows another account or no sign-in) while the effect is `saved`. Otherwise the effect is `uncertain`, and the outcome is `unknown` (again `validation` if that tab shows another account or no sign-in), for example when the list shows two matching issues, the issue page shows another author, or the list still lacks the issue after the last read. If the click on Create fails with an error, the run is `failed` with no outcome and the effect `uncertain`.

The list is counted once, as soon as the new issue is listed. A second issue with the same title that GitHub lists later is not seen, so **Exactly one matching issue confirmed** can be reported while a duplicate is still unlisted. The flow clicks Create once and never retries. Running the recipe twice within a few seconds can also give `unknown`, because the earlier issue may not be listed yet when the second run notes the highest number.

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
