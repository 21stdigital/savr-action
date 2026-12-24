import { debug, info, warning } from '@actions/core'
import { inc, major, rcompare, valid } from 'semver'

export type VersionType = 'major' | 'minor' | 'patch'

export interface Tag {
  name: string
  version: string
}

export const incrementVersion = (version: string, type: VersionType): string => {
  debug(`Incrementing version ${version} by ${type}`)
  const result = inc(version, type)
  if (result == null) {
    throw new Error(`Failed to increment version "${version}" by "${type}"`)
  }
  info(`New version calculated: ${result}`)
  return result
}

export interface VersionBumpOptions {
  bumpMinorPreMajor: boolean
}

// Initial Development: semver's 0.y.z phase, where the major version is 0.
export const isInitialDevelopment = (version: string): boolean => major(version) === 0

// With no Version Tags yet, the first Draft Release is initial-version. A non-0.x
// start leaves Initial Development before it began, so bump-minor-pre-major can
// never apply; warn instead of silently ignoring the input.
export const checkInitialVersion = (initialVersion: string, options: VersionBumpOptions): void => {
  if (options.bumpMinorPreMajor && !isInitialDevelopment(initialVersion)) {
    warning(
      `bump-minor-pre-major has no effect: there are no version tags yet and initial-version "${initialVersion}" is not a 0.x version. Set initial-version to a 0.x version such as 0.1.0 to stay in Initial Development.`
    )
  }
}

export const resolveVersionBump = (
  bump: VersionType,
  currentVersion: string,
  options: VersionBumpOptions
): VersionType => {
  if (bump !== 'major' || !options.bumpMinorPreMajor) {
    return bump
  }

  if (!isInitialDevelopment(currentVersion)) {
    debug(`bump-minor-pre-major has no effect: ${currentVersion} is past Initial Development`)
    return bump
  }

  info(`Breaking changes in Initial Development (${currentVersion}) - minor version bump (bump-minor-pre-major)`)
  return 'minor'
}

// The one place that decides which tag names are Version Tags of a Tag Prefix.
// A `v` between prefix and version is allowed (`api-v1.2.0` under `api-`) and is
// not part of the version, unless the prefix itself ends in `v`: `vv1.2.0` is not
// a Version Tag of `v`.
export const parseVersionTag = (name: string, tagPrefix: string): Tag | undefined => {
  if (!name.startsWith(tagPrefix)) {
    return undefined
  }

  const rest = name.slice(tagPrefix.length)
  const version = tagPrefix.endsWith('v') ? rest : rest.replace(/^v/, '')
  // semver tolerates a leading `v` of its own, so valid() alone would let it back in.
  return !version.startsWith('v') && valid(version) != null ? { name, version } : undefined
}

export const formatVersionTag = (version: string, tagPrefix: string): string => `${tagPrefix}${version}`

export const getLatestVersion = (tags: Tag[], tagPrefix: string): Tag | undefined => {
  debug(`Finding latest version from ${String(tags.length)} tags with prefix "${tagPrefix}"`)

  const semverTags = tags
    .map(({ name }) => parseVersionTag(name, tagPrefix))
    .filter(tag => tag !== undefined)
    .sort((a, b) => rcompare(a.version, b.version))

  if (semverTags.length > 0) {
    info(`Latest version found: ${semverTags[0].version}`)
    return semverTags[0]
  }

  warning('No valid version tags found')
  return undefined
}
