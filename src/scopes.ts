import type { CategorizedCommits, Commit } from './commits.js'

// Scope Titles by Scope, in the order the release notes list them.
export type ScopeTitles = ReadonlyMap<string, string>

export interface ScopeSection extends CategorizedCommits {
  title: string
}

// Heading for the commits that name no Scope, or one without a Scope Title.
const OTHER_TITLE = 'Other'

export const parseScopeTitles = (input: string): ScopeTitles => {
  const titles = new Map<string, string>()

  for (const line of input.split(/\r?\n/)) {
    if (!line.trim()) continue

    // Only the first colon separates, so that a Scope Title can contain one.
    const separator = line.indexOf(':')
    const scope = line.slice(0, Math.max(separator, 0)).trim()
    const title = line.slice(separator + 1).trim()

    if (!scope || !title) {
      throw new Error(`Invalid line in scope-titles: "${line.trim()}". Must be "scope: Title"`)
    }
    if (titles.has(scope)) {
      throw new Error(`scope-titles lists the scope "${scope}" more than once`)
    }
    titles.set(scope, title)
  }

  return titles
}

const getScopes = ({ scope }: Commit): string[] =>
  (scope ?? '')
    .split(',')
    .map(name => name.trim())
    .filter(Boolean)

// One section per Scope Title that has commits, then the rest under "Other".
// A commit with several Scopes is listed in the section of each. Within a
// section a Breaking Change is listed only as breaking.
export const groupByScopeTitle = (
  { features, fixes, breaking }: CategorizedCommits,
  scopeTitles: ScopeTitles
): ScopeSection[] => {
  const createSection = (title: string, isListed: (scopes: string[]) => boolean): ScopeSection => {
    const select = (commits: Commit[]) => commits.filter(commit => isListed(getScopes(commit)))

    return {
      title,
      features: select(features).filter(commit => !commit.breaking),
      fixes: select(fixes).filter(commit => !commit.breaking),
      breaking: select(breaking)
    }
  }

  return [
    ...Array.from(scopeTitles, ([scope, title]) => createSection(title, scopes => scopes.includes(scope))),
    createSection(OTHER_TITLE, scopes => scopes.length === 0 || scopes.some(scope => !scopeTitles.has(scope)))
  ].filter(section => section.features.length + section.fixes.length + section.breaking.length > 0)
}
