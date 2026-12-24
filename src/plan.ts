import { info } from '@actions/core'

import { categorizeCommits, type Commit, determineVersionBump } from './commits.js'
import type { DraftContent } from './drafts.js'
import type { ScopeTitles } from './scopes.js'
import { compileReleaseNotes } from './templates.js'
import { checkInitialVersion, formatVersionTag, incrementVersion, resolveVersionBump, type Tag } from './version.js'

// What a run reads from the repository before it decides anything.
export interface RepositoryState {
  headSha: string
  // Absent when there are no Version Tags yet.
  latestTag?: Tag
  // The commits since latestTag, or every commit without one.
  commits: Commit[]
}

export interface PlanOptions {
  tagPrefix: string
  initialVersion: string
  bumpMinorPreMajor: boolean
  releaseNotesTemplate: string
  scopeTitles: ScopeTitles
}

export interface ReleasePlan {
  version: string
  tagName: string
  // Absent when there is nothing to release; version and tagName are then the latest ones.
  draft?: DraftContent
}

// Decides what the next release is. Apart from logging it has no effects: run()
// supplies the repository state and hands the plan to Draft Release reconciliation.
export const planRelease = (
  { headSha, latestTag, commits }: RepositoryState,
  { tagPrefix, initialVersion, bumpMinorPreMajor, releaseNotesTemplate, scopeTitles }: PlanOptions
): ReleasePlan => {
  const categorizedCommits = categorizeCommits(commits)

  const planDraft = (version: string): ReleasePlan => {
    const tagName = formatVersionTag(version, tagPrefix)
    const notes = compileReleaseNotes(releaseNotesTemplate, { version, ...categorizedCommits }, scopeTitles)
    return { version, tagName, draft: { tagName, name: version, notes, targetCommitish: headSha } }
  }

  if (!latestTag) {
    info(`No Version Tags found. Starting from version ${initialVersion}`)
    checkInitialVersion(initialVersion, { bumpMinorPreMajor })
    return planDraft(initialVersion)
  }

  const versionBump = determineVersionBump(categorizedCommits)
  if (!versionBump) {
    info('No version bump needed - skipping release creation')
    return { version: latestTag.version, tagName: latestTag.name }
  }

  return planDraft(
    incrementVersion(latestTag.version, resolveVersionBump(versionBump, latestTag.version, { bumpMinorPreMajor }))
  )
}
