import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { SAVR_MARKER } from '../src/github.js'

interface Workflow {
  jobs: Record<string, { 'timeout-minutes'?: number | string | null; uses?: string }>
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
