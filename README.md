<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="logo-dark.svg">
    <img src="logo-light.svg" alt="SAVR Logo" width="200"/>
  </picture>
  <br>
  SAVR
</h1>

> Keep draft releases ready so your team can publish manually from the GitHub Releases UI.

SAVR is a focused GitHub Action for repositories already using Conventional Commits. On every push, it updates a single draft release with the next semantic version and fresh release notes so the release is already waiting in GitHub when your team is ready to publish.

## Why SAVR?

SAVR exists for teams that do **not** want one of these two release workflows:

- Fully automated publishing on every qualifying merge
- A manual `workflow_dispatch` release job that someone has to remember to trigger

Instead, SAVR keeps the next release ready at all times:

1. Push commits to your release branch
2. SAVR updates the draft release and release notes automatically
3. A maintainer reviews and publishes from the GitHub Releases page when ready

### What Makes It Different

- **Always-ready draft releases**: your next release already exists in GitHub instead of being generated only at publish time
- **Manual publishing in GitHub UI**: publish from the Releases page without a separate release workflow
- **Conventional Commits in, semantic version out**: `feat`, `fix`, and breaking changes drive the next suggested version
- **Focused scope**: SAVR does not try to own package publishing, changelog files, or every release concern in your pipeline

### Use SAVR If

- You want release notes and the next version prepared continuously
- You want a human to decide when the release actually goes out
- You prefer publishing from GitHub's native Releases UI
- You already use Conventional Commits or can adopt them easily

### Skip SAVR If

- You want fully automated publishing to npm, containers, or app stores
- You need changelog file management as a first-class feature
- You do not want to use Conventional Commits
- You are happy with a manually triggered release workflow already

### Quick Comparison

| Workflow                      | Best fit                                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| Fully automated release tools | You want CI to publish releases for you with minimal human review                             |
| Manual release workflows      | You are comfortable triggering a release job each time someone wants to cut a release         |
| **SAVR**                      | You want the release prepared continuously and published manually from the GitHub Releases UI |

## Features

- 📝 **Always-ready draft releases**: Automatically updates the latest draft release on every push
- 🔍 **Visible release scope**: Team members can see what is in the next release before it ships
- 🎯 **GitHub UI publishing**: Publish when you're ready from the Releases page
- 🚫 **No manual release trigger**: No separate `workflow_dispatch` job for someone to remember
- 🔄 **Conventional Commits**: Leverages your existing commit messages to generate meaningful release notes
- 🏷️ **Semantic Versioning**: Automatically suggests the next version based on commit types
- 🧪 **Dry-run Mode**: Test changes without affecting your repository

## Quick Start

```yaml
name: Draft Release
on:
  push:
    branches:
      - main

permissions:
  contents: write

concurrency:
  # Serialize SAVR runs per workflow+ref so newer pushes supersede older draft runs.
  group: draft-release-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0

      - name: Create Release Draft
        uses: 21stdigital/savr-action@v2
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
          # Optional configuration:
          # tag-prefix: 'v'
          # dry-run: false
          # release-notes-template: |
          #   ## Release {{version}}
          #   {{#if features}}
          #   ### Features
          #   {{#each features}}
          #   - {{this.subject}}
          #   {{/each}}
          #   {{/if}}
```

> [!TIP]
> Keep `concurrency` enabled to reduce overlapping draft-release runs on the same ref.
> The example above matches the bundled workflow: newer pushes cancel older in-flight draft updates so the latest commit wins.
> Cleanup is still best-effort, so a successful release create/update does not fail just because deleting older SAVR-managed drafts hit a race or transient GitHub error.

After the workflow is in place, your release process becomes:

1. Merge or push Conventional Commit messages to `main`
2. Open the GitHub Releases page to review the up-to-date draft
3. Publish the release manually when your team is ready

### Choosing a version reference

`@v2` is a floating alias tag: it always points at the newest `v2.x.y` release, so patches and features reach you without a pull request. The trade-off is that the action code you run can change without anything in your repository changing — including under a pipeline that was green yesterday.

If your threat model does not allow that, pin the commit SHA instead and let Dependabot propose updates:

```yaml
- name: Create Release Draft
  uses: 21stdigital/savr-action@3a429c8eb16c876553465a5f793dfa740a87feca # v2.1.0
  with:
    github-token: ${{ secrets.GITHUB_TOKEN }}
```

> [!NOTE]
> Replace the SHA above with the commit of the release you want — copy it from that release on the [Releases page](https://github.com/21stdigital/savr-action/releases). Only major aliases exist (`v2`); there are no minor aliases such as `v2.1`, and older majors are reachable by exact tag only.

## Inputs

| Input                    | Description                                                                                                               | Required | Default          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------- |
| `github-token`           | GitHub token for API authentication. Use `GITHUB_TOKEN` with `contents: write` permission, or a PAT with `repo` scope.    | Yes      | -                |
| `tag-prefix`             | Prefix for version tags. Must be <= 20 chars and use only letters, numbers, `.`, `-`, `_`, `/`                            | No       | `v`              |
| `release-branch`         | The branch to monitor for new commits                                                                                     | No       | `main`           |
| `dry-run`                | Simulate the process without creating releases                                                                            | No       | `false`          |
| `release-notes-template` | Template for release notes formatting                                                                                     | No       | Default template |
| `scope-titles`           | Headings per scope for a custom template, one `scope: Title` per line. See [Grouping by scope](#grouping-by-scope)        | No       | -                |
| `initial-version`        | The initial version to start from                                                                                         | No       | `1.0.0`          |
| `bump-minor-pre-major`   | While the latest version is `0.x`, bump minor instead of major for breaking changes. See [Staying on 0.x](#staying-on-0x) | No       | `false`          |

`tag-prefix` validation is strict and fails the action when invalid:

- Maximum length: `20` characters
- Allowed characters: letters (`a-z`, `A-Z`), numbers (`0-9`), dot (`.`), hyphen (`-`), underscore (`_`), slash (`/`)

## Outputs

| Output        | Description                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------- |
| `version`     | The calculated version number (e.g., `1.2.3`)                                                |
| `tag`         | The full tag name including prefix (e.g., `v1.2.3`)                                          |
| `release-url` | The URL of the created/updated draft release                                                 |
| `release-id`  | The ID of the created/updated draft release                                                  |
| `skipped`     | Whether release creation was skipped (true when dry-run, no version bump, or no new commits) |
| `dry-run`     | Whether the action ran in dry-run mode                                                       |

> **Note:** `version`, `tag`, `release-url`, and `release-id` are set on all paths. On skip and dry-run paths, `release-url` and `release-id` will be empty strings. Use `skipped` and `dry-run` to distinguish outcomes:
>
> | Scenario              | `skipped` | `dry-run` |
> | --------------------- | --------- | --------- |
> | Release created       | `false`   | `false`   |
> | Dry-run               | `true`    | `true`    |
> | HEAD == tag / no bump | `true`    | `false`   |

## How It Works

- On every push, SAVR calculates the next semantic version based on commits since the last tag
- It creates or updates a single draft release with the generated release notes
- **Important:** SAVR keeps at most one SAVR-managed draft per `tag-prefix`: the one for the next version. Every other SAVR-managed draft with the same prefix is deleted. Manually created draft releases and drafts with another prefix are not affected, so several SAVR workflows with different prefixes can share a repository.
- When there is nothing to release (no new commits since the latest tag, or no bumping commits), SAVR deletes the SAVR-managed drafts with its prefix. A tag you push by hand, e.g. `v1.0.0` on top of a `v0.5.0` draft, therefore doesn't leave an outdated draft behind. That includes the draft for the exact version you tagged: pushing `v1.1.0` by hand deletes the `v1.1.0` draft on the next push. Create the tag by publishing the draft instead, which keeps any notes you edited. In dry-run mode SAVR only logs which drafts it would create, update or delete.
- If you change `tag-prefix`, SAVR no longer touches drafts with the old prefix. Delete them by hand.
- Cleanup is best-effort: if deleting an older SAVR-managed draft races with another workflow run or GitHub returns a transient error, the current release update still succeeds and the action logs a warning instead of failing.

## Version Bump Rules

The action follows these rules to determine version bumps:

- **Major** (`1.0.0`): Breaking changes (`feat!` or `BREAKING CHANGE` in footer)
- **Minor** (`0.1.0`): New features (`feat`)
- **Patch** (`0.0.1`): Bug fixes (`fix`)
- **None**: Other changes (no version bump)

### Staying on 0.x

Semver treats `0.y.z` as initial development, and many projects signal breaking changes there with a minor bump until their API is stable. By default SAVR bumps major for a breaking change, so `feat!` on `0.3.0` drafts `1.0.0`. Set `bump-minor-pre-major: true` to draft `0.4.0` instead; this follows release-please's option of the same name.

```yaml
- uses: 21stdigital/savr-action@v2
  with:
    github-token: ${{ secrets.GITHUB_TOKEN }}
    initial-version: 0.1.0 # first release when no version tags exist yet
    bump-minor-pre-major: true
```

- `feat` and `fix` still bump minor and patch.
- Breaking changes are still listed under "Breaking Changes" in the release notes.
- From `1.0.0` on, the input has no effect.
- Without existing version tags, SAVR starts at `initial-version` (default `1.0.0`), so set it to a `0.x` version too; SAVR warns if you don't.
- Moving to `1.0.0` is a deliberate step: edit the draft release, change its tag to `v1.0.0` (with your `tag-prefix`), and publish it.

## Release Notes

Release notes are automatically generated and include:

- Features
- Bug fixes
- Breaking changes

The default template (from `action.yml`) uses the built-in `groupByScope` Handlebars helper:

```yaml
release-notes-template: |
  {{#if features}}
  ### ✨ Features
  {{#each (groupByScope features)}}
  #### {{this.scope}}
  {{#each this.commits}}
  - {{this.subject}}
  {{/each}}

  {{/each}}
  {{/if}}

  {{#if fixes}}
  ### 🐛 Fixes
  {{#each (groupByScope fixes)}}
  #### {{this.scope}}
  {{#each this.commits}}
  - {{this.subject}}
  {{/each}}

  {{/each}}
  {{/if}}

  {{#if breaking}}
  ### 💥 Breaking Changes
  {{#each (groupByScope breaking)}}
  #### {{this.scope}}
  {{#each this.commits}}
  - {{this.subject}}
  {{/each}}

  {{/each}}
  {{/if}}
```

### Custom Templates

You can provide your own Handlebars template via the `release-notes-template` input. The following data is available:

| Variable   | Type             | Description                                                            |
| ---------- | ---------------- | ---------------------------------------------------------------------- |
| `version`  | `string`         | The new version string                                                 |
| `features` | `Commit[]`       | Feature commits (`feat` type)                                          |
| `fixes`    | `Commit[]`       | Fix commits (`fix` type)                                               |
| `breaking` | `Commit[]`       | Breaking change commits                                                |
| `scopes`   | `ScopeSection[]` | The same commits by scope, see [Grouping by scope](#grouping-by-scope) |

Each `Commit` object has:

| Property   | Type                  | Description                                 |
| ---------- | --------------------- | ------------------------------------------- |
| `subject`  | `string`              | The commit subject line                     |
| `scope`    | `string \| undefined` | The commit scope (e.g., `feat(scope): ...`) |
| `type`     | `string`              | The commit type (`feat`, `fix`, etc.)       |
| `message`  | `string`              | The full original commit message            |
| `breaking` | `boolean`             | Whether this is a breaking change           |

The `groupByScope` helper groups an array of commits by their scope, returning objects with `{ scope, commits }`. Scopes without a value are grouped under "General".

### Grouping by scope

`groupByScope` groups the commits of one type, so a scope with a feature and a fix gets two headings. To list each scope once, with a heading and an order of your choice, set `scope-titles` and loop over `scopes` in your template:

```yaml
scope-titles: |
  web: Website
  api: Public API
release-notes-template: |
  {{#each scopes}}
  ### {{{title}}}
  {{#each breaking}}
  - **Breaking:** {{{subject}}}
  {{/each}}
  {{#each features}}
  - {{{subject}}}
  {{/each}}
  {{#each fixes}}
  - Fixed: {{{subject}}}
  {{/each}}

  {{/each}}
```

Each entry of `scopes` has a `title` and its own `breaking`, `features` and `fixes`:

- The entries follow the order of `scope-titles`. Scopes without commits are left out.
- A commit with several scopes, such as `feat(web, api): ...`, is listed under each of them.
- A breaking change is listed only in `breaking`, not in `features` or `fixes` as well.
- Commits without a scope, or with one that `scope-titles` does not list, come last under "Other". Without `scope-titles`, that is every commit.

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

Develop on the Node version pinned in `.node-version` (the action runtime). fnm, nodenv and asdf pick it up automatically; with mise, run `mise trust` once to enable the bundled `mise.toml`. A newer Node such as 26 makes `pnpm install` fail on an unsupported engine.

## License

MIT
