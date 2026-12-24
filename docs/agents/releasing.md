# Releasing

SAVR keeps this repo's Draft Release current; publishing it is the maintainer's decision. Publish only when asked to. The examples use `v2.2.0` for the Draft Release's tag name.

## 1. Check what would ship

```sh
gh release view v2.2.0 --json isDraft,tagName,targetCommitish,body
git fetch origin && git diff --stat <targetCommitish> origin/main -- dist src action.yml
```

Publishing creates the Version Tag at `targetCommitish`. That commit may trail `main`, because Dependabot auto-merges start no push runs (#333). An empty diff means consumers get the same code either way. If it is not empty, the next human merge to `main` updates the draft.

## 2. Check the notes for consumers on the alias tag

Publishing moves `v2`, so everyone on `@v2` gets the release at once. The notes list only commit subjects. If a change alters what SAVR writes or deletes for existing consumers, add a short note above the generated sections.

## 3. Edit the notes last

Every SAVR run on `main` regenerates the notes and drops manual edits, so edit after the last merge and publish soon after.

```sh
gh release view v2.2.0 --json body --jq .body > notes.md
gh release edit v2.2.0 --notes-file notes.md
```

- Use `gh release edit`: it resends the tag name. A raw `gh api -X PATCH` without `tag_name` makes GitHub strip the tag from the draft, and a release published like that gets the wrong tag and leaves `v2` behind.
- Keep the `<!-- savr-managed-release -->` line. SAVR recognises its own drafts by it.

## 4. Publish

In the GitHub Releases UI, or:

```sh
gh release edit v2.2.0 --draft=false --latest
```

Done when the `Publish Major Alias Tag` run has succeeded and both tags show the same commit:

```sh
git ls-remote --tags origin v2 v2.2.0
```
