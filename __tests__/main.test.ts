import { getBooleanInput, getInput, setOutput, warning } from '@actions/core'
import { getOctokit } from '@actions/github'
import type { Mock } from 'vitest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { categorizeCommits, determineVersionBump } from '../src/commits.js'
import { reconcileDraftReleases, type ReconcileOptions } from '../src/drafts.js'
import { createReleaseStore, getAnnotatedTag, getCommits, getGitRef, getTags } from '../src/github.js'
import { buildAndPublishRelease, run } from '../src/main.js'
import { compileReleaseNotes } from '../src/templates.js'
import type * as VersionModule from '../src/version.js'
import {
  checkInitialVersion,
  formatVersionTag,
  getLatestVersion,
  incrementVersion,
  resolveVersionBump
} from '../src/version.js'

const mockGithubContext = vi.hoisted(() => ({
  ref: 'refs/heads/main',
  repo: {
    owner: 'owner',
    repo: 'repo'
  }
}))

vi.mock('@actions/core')
vi.mock('@actions/github', () => ({
  context: mockGithubContext,
  getOctokit: vi.fn()
}))
vi.mock('../src/github.js')
vi.mock('../src/commits.js')
vi.mock('../src/drafts.js')
vi.mock('../src/version.js')
vi.mock('../src/templates.js')

describe('main', () => {
  interface GitRefData {
    object: {
      sha: string
      type?: string
    }
  }

  interface AnnotatedTagData {
    object: {
      sha: string
      type: string
    }
  }

  const releaseStore = { name: 'release store' } as never

  // The arguments run() passes when it writes the Draft Release for tagName.
  const draftCall = (tagName: string, name: string): [never, ReconcileOptions] => [
    releaseStore,
    {
      tagPrefix: 'v',
      draft: { tagName, name, notes: 'Release notes', targetCommitish: 'head-sha' },
      dryRun: false
    }
  ]

  const baseInputs = {
    'github-token': 'token',
    'tag-prefix': 'v',
    'release-branch': 'main',
    'release-notes-template': '',
    'scope-titles': '',
    'initial-version': '0.1.0'
  } as const

  const setInputs = (overrides: Record<string, string> = {}) => {
    const inputs: Record<string, string> = { ...baseInputs, ...overrides }
    ;(getInput as Mock).mockImplementation((name: string) => inputs[name])
  }

  const setupInitialReleaseFlow = () => {
    ;(getTags as Mock).mockResolvedValue([])
    mockOctokit.rest.git.getRef.mockResolvedValue({ data: { object: { sha: 'head-sha' } } })
    ;(getCommits as Mock).mockResolvedValue([
      { type: 'feat', subject: 'new feature', message: 'feat: new feature', breaking: false }
    ])
    ;(categorizeCommits as Mock).mockReturnValue({
      features: [{ type: 'feat', subject: 'new feature', message: 'feat: new feature', breaking: false }],
      fixes: [],
      breaking: []
    })
    ;(compileReleaseNotes as Mock).mockReturnValue('Release notes')
    ;(reconcileDraftReleases as Mock).mockResolvedValue({
      release: {
        url: 'https://github.com/owner/repo/releases/tag/v0.1.0',
        id: 123,
        tagName: 'v0.1.0'
      },
      superseded: []
    })
  }

  const mockOctokit = {
    rest: {
      git: {
        getRef: vi.fn(),
        getTag: vi.fn()
      }
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockGithubContext.ref = 'refs/heads/main'
    setInputs()
    ;(getBooleanInput as Mock).mockReturnValue(false)
    ;(getOctokit as Mock).mockReturnValue(mockOctokit)
    ;(getLatestVersion as Mock).mockReturnValue(undefined)
    ;(formatVersionTag as Mock).mockImplementation((version: string, tagPrefix: string) => `${tagPrefix}${version}`)
    ;(determineVersionBump as Mock).mockReturnValue(null)
    ;(createReleaseStore as Mock).mockReturnValue(releaseStore)
    ;(reconcileDraftReleases as Mock).mockResolvedValue({ superseded: [] })
    ;(getGitRef as Mock).mockImplementation(async (_context: unknown, ref: string): Promise<GitRefData> => {
      const response = (await mockOctokit.rest.git.getRef({
        owner: 'owner',
        repo: 'repo',
        ref
      })) as { data: GitRefData }
      return response.data
    })
    ;(getAnnotatedTag as Mock).mockImplementation(
      async (_context: unknown, tagSha: string): Promise<AnnotatedTagData> => {
        const response = (await mockOctokit.rest.git.getTag({
          owner: 'owner',
          repo: 'repo',
          tag_sha: tagSha
        })) as { data: AnnotatedTagData }
        return response.data
      }
    )
  })

  describe('run', () => {
    it('should create initial release when no tags exist', async () => {
      setupInitialReleaseFlow()

      await run()

      expect(getGitRef).toHaveBeenCalledWith({ owner: 'owner', repo: 'repo', octokit: mockOctokit }, 'heads/main')
      expect(mockOctokit.rest.git.getRef).toHaveBeenCalledWith({ owner: 'owner', repo: 'repo', ref: 'heads/main' })
      expect(getCommits).toHaveBeenCalledWith(
        { owner: 'owner', repo: 'repo', octokit: mockOctokit },
        'head-sha',
        undefined
      )
      expect(reconcileDraftReleases).toHaveBeenCalledWith(...draftCall('v0.1.0', '0.1.0'))
      expect(setOutput).toHaveBeenCalledWith('release-url', 'https://github.com/owner/repo/releases/tag/v0.1.0')
      expect(setOutput).toHaveBeenCalledWith('release-id', '123')
      expect(setOutput).toHaveBeenCalledWith('version', '0.1.0')
      expect(setOutput).toHaveBeenCalledWith('tag', 'v0.1.0')
      expect(setOutput).toHaveBeenCalledWith('skipped', 'false')
      expect(setOutput).toHaveBeenCalledWith('dry-run', 'false')
    })

    it('drops a leading v from initial-version so the Version Tag does not repeat it (#360)', async () => {
      setupInitialReleaseFlow()
      setInputs({ 'initial-version': 'v1.0.0' })

      await run()

      expect(reconcileDraftReleases).toHaveBeenCalledWith(...draftCall('v1.0.0', '1.0.0'))
      expect(setOutput).toHaveBeenCalledWith('version', '1.0.0')
    })

    it('should skip when release-branch does not match triggering branch', async () => {
      mockGithubContext.ref = 'refs/heads/develop'

      await run()

      expect(getTags).not.toHaveBeenCalled()
      expect(mockOctokit.rest.git.getRef).not.toHaveBeenCalled()
      expect(getCommits).not.toHaveBeenCalled()
      expect(reconcileDraftReleases).not.toHaveBeenCalled()
      expect(setOutput).not.toHaveBeenCalled()
    })

    it('should skip when workflow is triggered by non-branch ref', async () => {
      mockGithubContext.ref = 'refs/tags/v1.0.0'

      await run()

      expect(getTags).not.toHaveBeenCalled()
      expect(mockOctokit.rest.git.getRef).not.toHaveBeenCalled()
      expect(getCommits).not.toHaveBeenCalled()
      expect(reconcileDraftReleases).not.toHaveBeenCalled()
      expect(setOutput).not.toHaveBeenCalled()
    })

    it('should normalize branch refs before validation and ref lookup', async () => {
      setInputs({ 'release-branch': 'refs/heads/main' })
      setupInitialReleaseFlow()

      await run()

      expect(mockOctokit.rest.git.getRef).toHaveBeenCalledWith({ owner: 'owner', repo: 'repo', ref: 'heads/main' })
      expect(reconcileDraftReleases).toHaveBeenCalledTimes(1)
    })

    it('should support release branches with slashes', async () => {
      setInputs({ 'release-branch': 'release/1.0' })
      mockGithubContext.ref = 'refs/heads/release/1.0'
      setupInitialReleaseFlow()

      await run()

      expect(mockOctokit.rest.git.getRef).toHaveBeenCalledWith({
        owner: 'owner',
        repo: 'repo',
        ref: 'heads/release/1.0'
      })
      expect(reconcileDraftReleases).toHaveBeenCalledTimes(1)
    })

    it('should update release when tags exist', async () => {
      ;(getTags as Mock).mockResolvedValue([{ name: 'v1.0.0', version: '1.0.0' }])
      ;(getLatestVersion as Mock).mockReturnValue({ name: 'v1.0.0', version: '1.0.0' })
      mockOctokit.rest.git.getRef.mockImplementation(({ ref }: { ref: string }) => {
        if (ref === 'tags/v1.0.0') {
          return Promise.resolve({ data: { object: { sha: 'tag-sha' } } })
        }
        return Promise.resolve({ data: { object: { sha: 'head-sha' } } })
      })
      ;(getCommits as Mock).mockResolvedValue([
        { type: 'feat', subject: 'new feature', message: 'feat: new feature', breaking: false }
      ])
      ;(categorizeCommits as Mock).mockReturnValue({
        features: [{ type: 'feat', subject: 'new feature', message: 'feat: new feature', breaking: false }],
        fixes: [],
        breaking: []
      })
      ;(determineVersionBump as Mock).mockReturnValue('minor')
      ;(incrementVersion as Mock).mockReturnValue('1.1.0')
      ;(compileReleaseNotes as Mock).mockReturnValue('Release notes')
      ;(reconcileDraftReleases as Mock).mockResolvedValue({
        release: {
          url: 'https://github.com/owner/repo/releases/tag/v1.1.0',
          id: 123,
          tagName: 'v1.1.0'
        },
        superseded: []
      })

      await run()

      expect(getGitRef).toHaveBeenNthCalledWith(
        1,
        { owner: 'owner', repo: 'repo', octokit: mockOctokit },
        'tags/v1.0.0'
      )
      expect(getGitRef).toHaveBeenNthCalledWith(2, { owner: 'owner', repo: 'repo', octokit: mockOctokit }, 'heads/main')
      expect(mockOctokit.rest.git.getTag).not.toHaveBeenCalled()
      expect(reconcileDraftReleases).toHaveBeenCalledWith(...draftCall('v1.1.0', '1.1.0'))
      expect(setOutput).toHaveBeenCalledWith('release-url', 'https://github.com/owner/repo/releases/tag/v1.1.0')
      expect(setOutput).toHaveBeenCalledWith('release-id', '123')
      expect(setOutput).toHaveBeenCalledWith('version', '1.1.0')
      expect(setOutput).toHaveBeenCalledWith('tag', 'v1.1.0')
      expect(setOutput).toHaveBeenCalledWith('skipped', 'false')
      expect(setOutput).toHaveBeenCalledWith('dry-run', 'false')
    })

    it('should handle dry run mode with no existing tags', async () => {
      ;(getBooleanInput as Mock).mockReturnValue(true)
      ;(getTags as Mock).mockResolvedValue([])
      mockOctokit.rest.git.getRef.mockResolvedValue({ data: { object: { sha: 'head-sha' } } })
      ;(getCommits as Mock).mockResolvedValue([
        { type: 'feat', subject: 'new feature', message: 'feat: new feature', breaking: false }
      ])
      ;(categorizeCommits as Mock).mockReturnValue({
        features: [{ type: 'feat', subject: 'new feature', message: 'feat: new feature', breaking: false }],
        fixes: [],
        breaking: []
      })
      ;(compileReleaseNotes as Mock).mockReturnValue('Release notes')

      await run()

      expect(reconcileDraftReleases).toHaveBeenCalledWith(releaseStore, {
        ...draftCall('v0.1.0', '0.1.0')[1],
        dryRun: true
      })
      expect(setOutput).toHaveBeenCalledWith('skipped', 'true')
      expect(setOutput).toHaveBeenCalledWith('release-url', '')
      expect(setOutput).toHaveBeenCalledWith('release-id', '')
      expect(setOutput).toHaveBeenCalledWith('version', '0.1.0')
      expect(setOutput).toHaveBeenCalledWith('tag', 'v0.1.0')
      expect(setOutput).toHaveBeenCalledWith('dry-run', 'true')
    })

    it('should handle dry run mode with existing tags', async () => {
      ;(getBooleanInput as Mock).mockReturnValue(true)
      ;(getTags as Mock).mockResolvedValue([{ name: 'v1.0.0', version: '1.0.0' }])
      ;(getLatestVersion as Mock).mockReturnValue({ name: 'v1.0.0', version: '1.0.0' })
      mockOctokit.rest.git.getRef.mockImplementation(({ ref }: { ref: string }) => {
        if (ref === 'tags/v1.0.0') {
          return Promise.resolve({ data: { object: { sha: 'tag-sha' } } })
        }
        return Promise.resolve({ data: { object: { sha: 'head-sha' } } })
      })
      ;(getCommits as Mock).mockResolvedValue([
        { type: 'feat', subject: 'new feature', message: 'feat: new feature', breaking: false }
      ])
      ;(categorizeCommits as Mock).mockReturnValue({
        features: [{ type: 'feat', subject: 'new feature', message: 'feat: new feature', breaking: false }],
        fixes: [],
        breaking: []
      })
      ;(determineVersionBump as Mock).mockReturnValue('minor')
      ;(incrementVersion as Mock).mockReturnValue('1.1.0')
      ;(compileReleaseNotes as Mock).mockReturnValue('Release notes')

      await run()

      expect(reconcileDraftReleases).toHaveBeenCalledWith(releaseStore, {
        ...draftCall('v1.1.0', '1.1.0')[1],
        dryRun: true
      })
      expect(setOutput).toHaveBeenCalledWith('skipped', 'true')
      expect(setOutput).toHaveBeenCalledWith('release-url', '')
      expect(setOutput).toHaveBeenCalledWith('release-id', '')
      expect(setOutput).toHaveBeenCalledWith('version', '1.1.0')
      expect(setOutput).toHaveBeenCalledWith('tag', 'v1.1.0')
      expect(setOutput).toHaveBeenCalledWith('dry-run', 'true')
    })

    it('should skip release when HEAD and tag point to same commit', async () => {
      ;(getTags as Mock).mockResolvedValue([{ name: 'v1.0.0', version: '1.0.0' }])
      ;(getLatestVersion as Mock).mockReturnValue({ name: 'v1.0.0', version: '1.0.0' })
      // Mock both refs returning the same SHA
      mockOctokit.rest.git.getRef.mockResolvedValue({
        data: { object: { sha: 'same-sha-123' } }
      })

      await run()

      // Should not process commits or create release
      expect(getCommits).not.toHaveBeenCalled()
      expect(reconcileDraftReleases).toHaveBeenCalledWith(releaseStore, { tagPrefix: 'v', dryRun: false })
      expect(setOutput).toHaveBeenCalledWith('skipped', 'true')
      expect(setOutput).toHaveBeenCalledWith('release-url', '')
      expect(setOutput).toHaveBeenCalledWith('release-id', '')
      expect(setOutput).toHaveBeenCalledWith('version', '1.0.0')
      expect(setOutput).toHaveBeenCalledWith('tag', 'v1.0.0')
      expect(setOutput).toHaveBeenCalledWith('dry-run', 'false')
    })

    it('should dereference annotated tags to commit SHA for commit lookup', async () => {
      ;(getTags as Mock).mockResolvedValue([{ name: 'v1.0.0', version: '1.0.0' }])
      ;(getLatestVersion as Mock).mockReturnValue({ name: 'v1.0.0', version: '1.0.0' })
      mockOctokit.rest.git.getRef.mockImplementation(({ ref }: { ref: string }) => {
        if (ref === 'tags/v1.0.0') {
          return Promise.resolve({ data: { object: { sha: 'tag-object-sha', type: 'tag' } } })
        }
        return Promise.resolve({ data: { object: { sha: 'head-sha', type: 'commit' } } })
      })
      mockOctokit.rest.git.getTag.mockResolvedValue({
        data: {
          object: {
            sha: 'tag-commit-sha',
            type: 'commit'
          }
        }
      })
      ;(getCommits as Mock).mockResolvedValue([
        { type: 'feat', subject: 'new feature', message: 'feat: new feature', breaking: false }
      ])
      ;(categorizeCommits as Mock).mockReturnValue({
        features: [{ type: 'feat', subject: 'new feature', message: 'feat: new feature', breaking: false }],
        fixes: [],
        breaking: []
      })
      ;(determineVersionBump as Mock).mockReturnValue('minor')
      ;(incrementVersion as Mock).mockReturnValue('1.1.0')
      ;(compileReleaseNotes as Mock).mockReturnValue('Release notes')
      ;(reconcileDraftReleases as Mock).mockResolvedValue({
        release: {
          url: 'https://github.com/owner/repo/releases/tag/v1.1.0',
          id: 123,
          tagName: 'v1.1.0'
        },
        superseded: []
      })

      await run()

      expect(getGitRef).toHaveBeenNthCalledWith(
        1,
        { owner: 'owner', repo: 'repo', octokit: mockOctokit },
        'tags/v1.0.0'
      )
      expect(getGitRef).toHaveBeenNthCalledWith(2, { owner: 'owner', repo: 'repo', octokit: mockOctokit }, 'heads/main')
      expect(getAnnotatedTag).toHaveBeenCalledWith(
        { owner: 'owner', repo: 'repo', octokit: mockOctokit },
        'tag-object-sha'
      )
      expect(mockOctokit.rest.git.getTag).toHaveBeenCalledWith({
        owner: 'owner',
        repo: 'repo',
        tag_sha: 'tag-object-sha'
      })
      expect(getCommits).toHaveBeenCalledWith(
        { owner: 'owner', repo: 'repo', octokit: mockOctokit },
        'head-sha',
        'tag-commit-sha'
      )
      expect(reconcileDraftReleases).toHaveBeenCalledWith(...draftCall('v1.1.0', '1.1.0'))
    })

    it('should skip release when HEAD matches dereferenced annotated tag commit', async () => {
      ;(getTags as Mock).mockResolvedValue([{ name: 'v1.0.0', version: '1.0.0' }])
      ;(getLatestVersion as Mock).mockReturnValue({ name: 'v1.0.0', version: '1.0.0' })
      mockOctokit.rest.git.getRef.mockImplementation(({ ref }: { ref: string }) => {
        if (ref === 'tags/v1.0.0') {
          return Promise.resolve({ data: { object: { sha: 'tag-object-sha', type: 'tag' } } })
        }
        return Promise.resolve({ data: { object: { sha: 'tag-commit-sha', type: 'commit' } } })
      })
      mockOctokit.rest.git.getTag.mockResolvedValue({
        data: {
          object: {
            sha: 'tag-commit-sha',
            type: 'commit'
          }
        }
      })

      await run()

      expect(mockOctokit.rest.git.getTag).toHaveBeenCalledTimes(1)
      expect(getCommits).not.toHaveBeenCalled()
      expect(reconcileDraftReleases).toHaveBeenCalledWith(releaseStore, { tagPrefix: 'v', dryRun: false })
      expect(setOutput).toHaveBeenCalledWith('skipped', 'true')
      expect(setOutput).toHaveBeenCalledWith('release-url', '')
      expect(setOutput).toHaveBeenCalledWith('release-id', '')
      expect(setOutput).toHaveBeenCalledWith('version', '1.0.0')
      expect(setOutput).toHaveBeenCalledWith('tag', 'v1.0.0')
      expect(setOutput).toHaveBeenCalledWith('dry-run', 'false')
    })

    it('should skip release when no version bump is needed', async () => {
      ;(getTags as Mock).mockResolvedValue([{ name: 'v1.0.0', version: '1.0.0' }])
      ;(getLatestVersion as Mock).mockReturnValue({ name: 'v1.0.0', version: '1.0.0' })
      mockOctokit.rest.git.getRef.mockImplementation(({ ref }: { ref: string }) => {
        if (ref === 'tags/v1.0.0') {
          return Promise.resolve({ data: { object: { sha: 'tag-sha' } } })
        }
        return Promise.resolve({ data: { object: { sha: 'head-sha' } } })
      })
      ;(getCommits as Mock).mockResolvedValue([
        { type: 'chore', subject: 'deps update', message: 'chore: deps update', breaking: false }
      ])
      ;(categorizeCommits as Mock).mockReturnValue({
        features: [],
        fixes: [],
        breaking: []
      })
      ;(determineVersionBump as Mock).mockReturnValue(null)

      await run()

      expect(reconcileDraftReleases).toHaveBeenCalledWith(releaseStore, { tagPrefix: 'v', dryRun: false })
      expect(setOutput).toHaveBeenCalledWith('skipped', 'true')
      expect(setOutput).toHaveBeenCalledWith('release-url', '')
      expect(setOutput).toHaveBeenCalledWith('release-id', '')
      expect(setOutput).toHaveBeenCalledWith('version', '1.0.0')
      expect(setOutput).toHaveBeenCalledWith('tag', 'v1.0.0')
      expect(setOutput).toHaveBeenCalledWith('dry-run', 'false')
    })

    it('passes dry run on to the Superseded Draft cleanup when there is nothing to release', async () => {
      ;(getBooleanInput as Mock).mockImplementation((name: string) => name === 'dry-run')
      ;(getTags as Mock).mockResolvedValue([{ name: 'v1.0.0', version: '1.0.0' }])
      ;(getLatestVersion as Mock).mockReturnValue({ name: 'v1.0.0', version: '1.0.0' })
      mockOctokit.rest.git.getRef.mockResolvedValue({ data: { object: { sha: 'same-sha' } } })

      await run()

      expect(reconcileDraftReleases).toHaveBeenCalledWith(releaseStore, { tagPrefix: 'v', dryRun: true })
      expect(setOutput).toHaveBeenCalledWith('skipped', 'true')
    })

    describe('bump-minor-pre-major', () => {
      const breakingCommit = { type: 'feat', subject: 'drop old API', message: 'feat!: drop old API', breaking: true }

      // version.js is auto-mocked; the warning itself is unit-tested in version.test.ts,
      // so wire the real check in to prove run() routes the no-tags case through it.
      const useActualCheckInitialVersion = async () => {
        const actualVersion = await vi.importActual<typeof VersionModule>('../src/version.js')
        ;(checkInitialVersion as Mock).mockImplementation(actualVersion.checkInitialVersion)
      }

      const setBumpMinorPreMajor = (enabled: boolean) => {
        ;(getBooleanInput as Mock).mockImplementation((name: string) => name === 'bump-minor-pre-major' && enabled)
      }

      const setupBreakingChangeSince = async (version: string) => {
        const actualVersion = await vi.importActual<typeof VersionModule>('../src/version.js')
        ;(resolveVersionBump as Mock).mockImplementation(actualVersion.resolveVersionBump)
        ;(incrementVersion as Mock).mockImplementation(actualVersion.incrementVersion)

        const tagName = `v${version}`
        ;(getTags as Mock).mockResolvedValue([{ name: tagName, version }])
        ;(getLatestVersion as Mock).mockReturnValue({ name: tagName, version })
        mockOctokit.rest.git.getRef.mockImplementation(({ ref }: { ref: string }) =>
          Promise.resolve({ data: { object: { sha: ref === `tags/${tagName}` ? 'tag-sha' : 'head-sha' } } })
        )
        ;(getCommits as Mock).mockResolvedValue([breakingCommit])
        ;(categorizeCommits as Mock).mockReturnValue({ features: [], fixes: [], breaking: [breakingCommit] })
        ;(determineVersionBump as Mock).mockReturnValue('major')
        ;(compileReleaseNotes as Mock).mockReturnValue('Release notes')
        ;(reconcileDraftReleases as Mock).mockImplementation((_store: unknown, { draft }: ReconcileOptions) =>
          Promise.resolve({
            release: draft && {
              url: `https://github.com/owner/repo/releases/tag/${draft.tagName}`,
              id: 123,
              tagName: draft.tagName
            },
            superseded: []
          })
        )
      }

      it('should draft a minor release for a breaking change in Initial Development', async () => {
        setBumpMinorPreMajor(true)
        await setupBreakingChangeSince('0.3.0')

        await run()

        expect(reconcileDraftReleases).toHaveBeenCalledWith(...draftCall('v0.4.0', '0.4.0'))
      })

      it('should draft a major release for a breaking change in Initial Development when off', async () => {
        setBumpMinorPreMajor(false)
        await setupBreakingChangeSince('0.3.0')

        await run()

        expect(reconcileDraftReleases).toHaveBeenCalledWith(...draftCall('v1.0.0', '1.0.0'))
      })

      it('should warn when there are no tags and initial-version leaves Initial Development', async () => {
        setBumpMinorPreMajor(true)
        setInputs({ 'initial-version': '1.0.0' })
        setupInitialReleaseFlow()
        await useActualCheckInitialVersion()

        await run()

        expect(warning).toHaveBeenCalledWith(expect.stringContaining('initial-version'))
      })

      it('should not warn when there are no tags and initial-version is in Initial Development', async () => {
        setBumpMinorPreMajor(true)
        setInputs({ 'initial-version': '0.1.0' })
        setupInitialReleaseFlow()
        await useActualCheckInitialVersion()

        await run()

        expect(warning).not.toHaveBeenCalled()
      })
    })

    it('should throw for invalid initial-version', async () => {
      setInputs({ 'initial-version': 'not-valid' })

      await expect(run()).rejects.toThrow('Invalid initial version')
    })

    it('should throw when tag-prefix exceeds 20 characters', async () => {
      setInputs({ 'tag-prefix': 'a-very-long-prefix-that-exceeds' })

      await expect(run()).rejects.toThrow('tag-prefix must be at most 20 characters')
    })

    it('should throw when tag-prefix contains invalid characters', async () => {
      setInputs({ 'tag-prefix': 'v@#!' })

      await expect(run()).rejects.toThrow('tag-prefix contains invalid characters')
    })

    it('should throw when release-branch is empty', async () => {
      setInputs({ 'release-branch': '   ' })

      await expect(run()).rejects.toThrow('release-branch must not be empty')
    })
  })

  it('compiles the release notes with the Scope Titles from the input', async () => {
    setupInitialReleaseFlow()
    setInputs({ 'scope-titles': 'web: Website\napi: Public API' })

    await run()

    expect(compileReleaseNotes).toHaveBeenCalledWith(
      '',
      expect.objectContaining({ version: '0.1.0' }),
      new Map([
        ['web', 'Website'],
        ['api', 'Public API']
      ])
    )
  })

  it('fails on an invalid scope-titles input before it reads anything', async () => {
    setInputs({ 'scope-titles': 'api' })

    await expect(run()).rejects.toThrow('Invalid line in scope-titles: "api"')
    expect(getTags).not.toHaveBeenCalled()
  })

  describe('buildAndPublishRelease', () => {
    const categorizedCommits = { features: [], fixes: [], breaking: [] }
    const scopeTitles = new Map([['api', 'Public API']])

    it('compiles notes and writes the Draft Release, returning its outputs', async () => {
      ;(compileReleaseNotes as Mock).mockReturnValue('Release notes')
      ;(reconcileDraftReleases as Mock).mockResolvedValue({
        release: {
          url: 'https://github.com/owner/repo/releases/tag/v2.0.0',
          id: 42,
          tagName: 'v2.0.0'
        },
        superseded: []
      })

      const outputs = await buildAndPublishRelease(releaseStore, {
        version: '2.0.0',
        tagName: 'v2.0.0',
        releaseName: '2.0.0',
        categorizedCommits,
        releaseNotesTemplate: '',
        scopeTitles,
        tagPrefix: 'v',
        dryRun: false,
        targetCommitish: 'head-sha'
      })

      expect(compileReleaseNotes).toHaveBeenCalledWith('', { version: '2.0.0', ...categorizedCommits }, scopeTitles)
      expect(reconcileDraftReleases).toHaveBeenCalledWith(...draftCall('v2.0.0', '2.0.0'))
      expect(outputs).toEqual({
        skipped: false,
        releaseUrl: 'https://github.com/owner/repo/releases/tag/v2.0.0',
        releaseId: '42',
        version: '2.0.0',
        tag: 'v2.0.0'
      })
    })

    it('passes dry run on and returns skipped outputs in dry-run mode', async () => {
      ;(compileReleaseNotes as Mock).mockReturnValue('Release notes')

      const outputs = await buildAndPublishRelease(releaseStore, {
        version: '2.0.0',
        tagName: 'v2.0.0',
        releaseName: '2.0.0',
        categorizedCommits,
        releaseNotesTemplate: '',
        scopeTitles,
        tagPrefix: 'v',
        dryRun: true,
        targetCommitish: 'head-sha'
      })

      expect(reconcileDraftReleases).toHaveBeenCalledWith(releaseStore, {
        ...draftCall('v2.0.0', '2.0.0')[1],
        dryRun: true
      })
      expect(outputs).toEqual({
        skipped: true,
        version: '2.0.0',
        tag: 'v2.0.0'
      })
    })
  })
})
