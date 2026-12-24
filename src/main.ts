import { getBooleanInput, getInput, info, setOutput } from '@actions/core'
import { context, getOctokit } from '@actions/github'
import { valid } from 'semver'

import type { Commit } from './commits.js'
import { reconcileDraftReleases } from './drafts.js'
import { createReleaseStore, getAnnotatedTag, getCommits, getGitRef, getTags, type GitHubContext } from './github.js'
import { planRelease, type RepositoryState } from './plan.js'
import { parseScopeTitles } from './scopes.js'
import { sanitizeLogOutput } from './utils.js'
import { getLatestVersion } from './version.js'

const BRANCH_REF_PREFIX = 'refs/heads/'

const normalizeBranchRef = (branchRef: string): string =>
  branchRef.startsWith(BRANCH_REF_PREFIX) ? branchRef.slice(BRANCH_REF_PREFIX.length) : branchRef

const readCommits = async (githubContext: GitHubContext, head: string, sinceTag?: string): Promise<Commit[]> => {
  const commits = await getCommits(githubContext, head, sinceTag)
  info('Retrieved commits:')
  commits.forEach(commit => {
    // Sanitize commit message to prevent workflow command injection
    info(`- ${sanitizeLogOutput(commit.message)} (type: ${commit.type})`)
  })
  return commits
}

// The commit the latest Version Tag points at; annotated tags are dereferenced.
const readLatestTagCommitSha = async (githubContext: GitHubContext, tagName: string): Promise<string> => {
  const { object: tagRef } = await getGitRef(githubContext, `tags/${tagName}`)
  if (tagRef.type !== 'tag') {
    info(`Latest Version Tag SHA: ${tagRef.sha}`)
    return tagRef.sha
  }

  const { object: target } = await getAnnotatedTag(githubContext, tagRef.sha)
  if (target.type !== 'commit') {
    throw new Error(`Latest Version Tag ${tagName} does not reference a commit (found: ${target.type})`)
  }

  info(`Latest Version Tag ref SHA: ${tagRef.sha}`)
  info(`Latest Version Tag commit SHA: ${target.sha}`)
  return target.sha
}

const readRepositoryState = async (
  githubContext: GitHubContext,
  tagPrefix: string,
  releaseBranch: string
): Promise<RepositoryState> => {
  const latestTag = getLatestVersion(await getTags(githubContext), tagPrefix)
  const latestTagCommitSha = latestTag && (await readLatestTagCommitSha(githubContext, latestTag.name))

  const headSha = (await getGitRef(githubContext, `heads/${releaseBranch}`)).object.sha
  info(`Head SHA: ${headSha}`)

  if (headSha === latestTagCommitSha) {
    info('HEAD and the latest Version Tag point to the same commit - no changes to release')
    return { headSha, latestTag, commits: [] }
  }

  return { headSha, latestTag, commits: await readCommits(githubContext, headSha, latestTagCommitSha) }
}

export const run = async (): Promise<void> => {
  const token = getInput('github-token', { required: true })
  const tagPrefix = getInput('tag-prefix')
  const releaseBranchInput = getInput('release-branch')
  const releaseNotesTemplate = getInput('release-notes-template')
  const scopeTitles = parseScopeTitles(getInput('scope-titles'))
  const dryRun = getBooleanInput('dry-run')
  const bumpMinorPreMajor = getBooleanInput('bump-minor-pre-major')
  const initialVersionInput = getInput('initial-version')
  if (!valid(initialVersionInput)) {
    throw new Error(`Invalid initial version: "${initialVersionInput}". Must be a valid semver string (e.g., 1.0.0)`)
  }
  // semver accepts `v1.0.0`; kept as is, tag-prefix `v` would turn it into `vv1.0.0`.
  // Dropped for every prefix, as later versions never carry a `v` either.
  const initialVersion = initialVersionInput.replace(/^v/, '')

  if (tagPrefix.length > 20) {
    throw new Error(`tag-prefix must be at most 20 characters (got ${String(tagPrefix.length)})`)
  }

  if (!/^[a-zA-Z0-9._\-/]*$/.test(tagPrefix)) {
    throw new Error(
      `tag-prefix contains invalid characters: "${tagPrefix}". Only alphanumeric, dots, hyphens, underscores, and slashes are allowed`
    )
  }

  if (!releaseBranchInput.trim()) {
    throw new Error('release-branch must not be empty')
  }

  const releaseBranch = normalizeBranchRef(releaseBranchInput.trim())
  const triggerRef = context.ref.trim()

  if (!triggerRef.startsWith(BRANCH_REF_PREFIX)) {
    info(`Skipping release: workflow was triggered by non-branch ref "${triggerRef}"`)
    return
  }

  const triggerBranch = normalizeBranchRef(triggerRef)
  if (triggerBranch !== releaseBranch) {
    info(
      `Skipping release: configured release-branch "${releaseBranch}" does not match triggering branch "${triggerBranch}"`
    )
    return
  }

  const octokit = getOctokit(token)
  const { owner, repo } = context.repo

  if (!owner || !repo) {
    throw new Error('Unable to determine repository owner and name from context')
  }

  setOutput('dry-run', dryRun.toString())

  const githubContext = { owner, repo, octokit }
  const state = await readRepositoryState(githubContext, tagPrefix, releaseBranch)
  const { version, tagName, draft } = planRelease(state, {
    tagPrefix,
    initialVersion,
    bumpMinorPreMajor,
    releaseNotesTemplate,
    scopeTitles
  })

  if (dryRun && draft) {
    info(`Dry run - version: ${version}`)
    info('Release notes:')
    // Sanitize release notes to prevent workflow command injection
    info(sanitizeLogOutput(draft.notes))
  }

  const { release } = await reconcileDraftReleases(createReleaseStore(githubContext), { tagPrefix, draft, dryRun })

  setOutput('skipped', (!release).toString())
  setOutput('release-url', release?.url ?? '')
  setOutput('release-id', release?.id.toString() ?? '')
  setOutput('version', version)
  setOutput('tag', release?.tagName ?? tagName)
}
