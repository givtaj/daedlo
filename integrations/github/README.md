# GitHub in your open Chrome

On the signed-in GitHub homepage, **Verify signed-in GitHub account** checks whether the selected tab identifies the account you configured. **Open all repositories** brings that tab forward and clicks GitHub’s **All repositories** link. Daedlo reports success when it observes the configured account, the `/repos` page, the **My repositories** link and the repository filter.

From **All repositories**, enter the full GitHub name in **Repository (owner/name)** and click **Open repository**. If the matching link is missing from the current results, Daedlo searches by repository name and follows the exact owner/name link. It verifies the configured account, the URL and GitHub’s repository identity before reporting success. Use Back in the GitHub tab to choose another repository.

## Run from the repository root

Follow the [source checkout setup](../../CONTRIBUTING.md#set-up-a-source-checkout). Open [the GitHub homepage](https://github.com/) in your regular Chrome profile. Use the GitHub login shown in your account menu for `DAEDLO_GITHUB_LOGIN`.

```sh
cargo build --locked --manifest-path integrations/github/engine/Cargo.toml
DAEDLO_GITHUB_LOGIN=your-github-login node packages/runtime/src/cli.mjs \
  --project integrations/github/project.mjs --use-my-open-chrome
```

Approve Chrome’s connection request. If Daedlo offers several GitHub tabs, choose the homepage or the **All repositories** tab you intend to use. Open the monitor URL printed by the CLI and click **Open all repositories**. To run it again, use Back in the GitHub tab. See [Use my open Chrome](../../packages/runtime/README.md#use-my-open-chrome) for connection setup and the optional local server address.

## Run the regression checks

After building the model, run both commands from the repository root. The browser check serves synthetic GitHub pages in a disposable Chromium context.

```sh
node integrations/github/model-test.mjs
node integrations/github/synthetic-test.mjs
```
