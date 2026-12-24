import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { SAVR_MARKER } from '../src/github.js'

interface Workflow {
  jobs: Record<
    string,
    { 'timeout-minutes'?: number | string | null; steps?: { name?: string; run?: string }[]; uses?: string }
  >
}

/** The fields the title check reads from GitHub's "List pull requests files" response. */
interface PullRequestFile {
  filename: string
  previous_filename?: string
}

const workflowsDir = fileURLToPath(new URL('../.github/workflows/', import.meta.url))

const readWorkflow = (file: string): string => readFileSync(`${workflowsDir}${file}`, 'utf8')

describe('workflows', () => {
  it('stale-draft-release.yml finds SAVR drafts by the same marker the action writes', () => {
    expect(readWorkflow('stale-draft-release.yml')).toContain(`SAVR_MARKER: '${SAVR_MARKER}'`)
  })

  // Without a limit a stuck runner holds its concurrency group for GitHub's
  // default of 6 hours and blocks the next run's required check (#356).
  // actionlint does not check this.
  it('every job sets timeout-minutes', () => {
    const jobs = readdirSync(workflowsDir)
      .filter(file => /\.ya?ml$/.test(file))
      .flatMap(file =>
        Object.entries((parse(readWorkflow(file)) as Workflow).jobs).map(([id, job]) => ({
          job,
          name: `${file}: ${id}`
        }))
      )
    expect(jobs).not.toHaveLength(0)

    const jobsWithoutTimeout = jobs
      // GitHub rejects timeout-minutes on a job that calls a reusable workflow;
      // the limit belongs in the called workflow.
      .filter(({ job }) => job.uses === undefined)
      .filter(({ job }) => job['timeout-minutes'] == null)
      .map(({ name }) => name)

    expect(jobsWithoutTimeout).toEqual([])
  })
})

// On main the PR title becomes the commit, and its type decides the next
// version (#355). These tests run the step's own script in bash; only `gh` is
// replaced, by a stub that applies the script's --jq filter to a file list with
// the `jq` on your PATH.
describe('validate-pr.yml title check for shipped files', () => {
  const stepName = 'Check that a feat or fix title changes shipped files'
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'savr-title-check-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  const validateTitle = (title: string, files: PullRequestFile[]): { output: string; status: number | null } => {
    const { jobs } = parse(readWorkflow('validate-pr.yml')) as Workflow
    const script = jobs.validate_pr_title.steps?.find(({ name }) => name === stepName)?.run
    if (script === undefined) throw new Error(`validate-pr.yml has no step "${stepName}"`)

    writeFileSync(join(dir, 'files.json'), JSON.stringify(files))
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env bash
while [ "$1" != '--jq' ]; do shift; done
exec jq -r "$2" "${join(dir, 'files.json')}"
`
    )
    chmodSync(join(dir, 'gh'), 0o755)

    // The flags GitHub runs a `shell: bash` step with.
    const { status, stdout } = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      encoding: 'utf8',
      env: {
        PATH: [dir, process.env.PATH].join(delimiter),
        GITHUB_REPOSITORY: 'owner/repo',
        PR_NUMBER: '1',
        PR_TITLE: title
      }
    })
    return { output: stdout, status }
  }

  it('fails a fix title when no shipped file changed and suggests other types', () => {
    const { output, status } = validateTitle('fix(deps): override a dev dependency', [
      { filename: 'pnpm-lock.yaml' },
      { filename: 'pnpm-workspace.yaml' }
    ])

    expect(status).toBe(1)
    expect(output).toContain('::error')
    expect(output).toContain('build, chore, ci, docs or test')
  })

  it.each([
    ['src/', 'src/main.ts'],
    ['dist/', 'dist/index.js'],
    ['action.yml', 'action.yml']
  ])('accepts a feat title when %s changed', (_, filename) => {
    expect(validateTitle('feat: add an input', [{ filename: 'README.md' }, { filename }]).status).toBe(0)
  })

  it.each(['docs: explain the inputs', 'ci: pin an action', 'build(deps-dev): bump vitest', 'feature: not a type'])(
    'leaves the title "%s" alone',
    title => {
      expect(validateTitle(title, [{ filename: 'README.md' }]).status).toBe(0)
    }
  )

  it.each(['feat: x', 'fix: x', 'feat!: x', 'fix!: x', 'feat(scope): x', 'fix(scope)!: x'])(
    'fails the title "%s" when only unshipped files changed',
    title => {
      const files = ['__tests__/src/main.test.ts', '.github/actions/setup-pnpm/action.yml', 'docs/dist/index.html']
      expect(
        validateTitle(
          title,
          files.map(filename => ({ filename }))
        ).status
      ).toBe(1)
    }
  )

  it('counts a file moved out of src/ as shipped', () => {
    const files = [{ filename: 'docs/old.ts', previous_filename: 'src/old.ts' }]
    expect(validateTitle('fix: drop a module', files).status).toBe(0)
  })
})
