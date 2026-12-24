import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const workspacePath = fileURLToPath(new URL('../pnpm-workspace.yaml', import.meta.url))

describe('pnpm-workspace.yaml', () => {
  // An excluded version skips the release-age check everywhere, including CI's
  // frozen install. pnpm writes these entries itself when minimumReleaseAgeStrict
  // is off or a prompt is confirmed, so they can reach a commit unnoticed (#353).
  it('exempts no package from minimumReleaseAge', () => {
    const settings = parse(readFileSync(workspacePath, 'utf8')) as Record<string, unknown>

    expect(settings).toHaveProperty('minimumReleaseAge')
    expect(settings).not.toHaveProperty('minimumReleaseAgeExclude')
  })
})
