import { describe, expect, it, vi } from 'vitest'

import { parseCommit } from '../src/commits.js'
import { type PlanOptions, planRelease } from '../src/plan.js'

vi.mock('@actions/core')

const options: PlanOptions = {
  tagPrefix: 'v',
  initialVersion: '1.0.0',
  bumpMinorPreMajor: false,
  releaseNotesTemplate: '{{version}}:{{#each features}} {{subject}}{{/each}}',
  scopeTitles: new Map()
}

const latestTag = { name: 'v1.2.0', version: '1.2.0' }

describe('planRelease', () => {
  it('plans no Draft Release when no commit since the latest Version Tag causes a Version Bump', () => {
    const plan = planRelease({ headSha: 'head-sha', latestTag, commits: [parseCommit('chore: tidy up')] }, options)

    expect(plan).toEqual({ version: '1.2.0', tagName: 'v1.2.0' })
  })

  it('plans no Draft Release when HEAD is the latest Version Tag', () => {
    const plan = planRelease({ headSha: 'head-sha', latestTag, commits: [] }, options)

    expect(plan).toEqual({ version: '1.2.0', tagName: 'v1.2.0' })
  })

  it('plans a Draft Release for the next version at HEAD', () => {
    const plan = planRelease(
      { headSha: 'head-sha', latestTag, commits: [parseCommit('fix: repair b'), parseCommit('feat: add a')] },
      options
    )

    expect(plan).toEqual({
      version: '1.3.0',
      tagName: 'v1.3.0',
      draft: { tagName: 'v1.3.0', name: '1.3.0', notes: '1.3.0: add a', targetCommitish: 'head-sha' }
    })
  })

  it('plans initial-version when there are no Version Tags, whatever the commits are', () => {
    const plan = planRelease({ headSha: 'head-sha', commits: [parseCommit('chore: tidy up')] }, options)

    expect(plan).toEqual({
      version: '1.0.0',
      tagName: 'v1.0.0',
      draft: { tagName: 'v1.0.0', name: '1.0.0', notes: '1.0.0:', targetCommitish: 'head-sha' }
    })
  })

  it.each([
    { bumpMinorPreMajor: true, version: '0.4.0' },
    { bumpMinorPreMajor: false, version: '1.0.0' }
  ])(
    'plans $version for a Breaking Change on 0.3.0 with bump-minor-pre-major $bumpMinorPreMajor',
    ({ bumpMinorPreMajor, version }) => {
      const plan = planRelease(
        {
          headSha: 'head-sha',
          latestTag: { name: 'v0.3.0', version: '0.3.0' },
          commits: [parseCommit('feat!: drop old API')]
        },
        { ...options, bumpMinorPreMajor }
      )

      expect(plan.version).toBe(version)
      expect(plan.draft?.tagName).toBe(`v${version}`)
    }
  )
})
