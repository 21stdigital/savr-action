import { describe, expect, it } from 'vitest'

import { categorizeCommits, parseCommit } from '../src/commits.js'
import { groupByScopeTitle, parseScopeTitles } from '../src/scopes.js'

describe('scopes', () => {
  describe('parseScopeTitles', () => {
    it('should keep the order of the lines and ignore blank ones', () => {
      expect([...parseScopeTitles('web: Website\n\n  api: Public API  \r\n')]).toEqual([
        ['web', 'Website'],
        ['api', 'Public API']
      ])
    })

    it('should return no Scope Titles for an empty input', () => {
      expect(parseScopeTitles('').size).toBe(0)
    })

    it('should allow a colon in a Scope Title', () => {
      expect(parseScopeTitles('api: API: v2').get('api')).toBe('API: v2')
    })

    it.each(['api', 'api:', ': Public API'])('should reject the line "%s"', line => {
      expect(() => parseScopeTitles(`web: Website\n${line}`)).toThrow(`Invalid line in scope-titles: "${line}"`)
    })

    it('should reject a Scope that is listed twice', () => {
      expect(() => parseScopeTitles('api: API\napi: Public API')).toThrow('lists the scope "api" more than once')
    })
  })

  describe('groupByScopeTitle', () => {
    const scopeTitles = parseScopeTitles('web: Website\napi: Public API\ncli: Command line')

    // The sections with the subjects only, which is what the tests compare.
    const group = (...messages: string[]) =>
      groupByScopeTitle(categorizeCommits(messages.map(parseCommit)), scopeTitles).map(section => ({
        title: section.title,
        breaking: section.breaking.map(({ subject }) => subject),
        features: section.features.map(({ subject }) => subject),
        fixes: section.fixes.map(({ subject }) => subject)
      }))

    it('should list each Scope Title once, in the given order, and leave out the ones without commits', () => {
      expect(group('fix(api): one', 'feat(web): two', 'feat(api): three')).toEqual([
        { title: 'Website', breaking: [], features: ['two'], fixes: [] },
        { title: 'Public API', breaking: [], features: ['three'], fixes: ['one'] }
      ])
    })

    it('should list a commit with several Scopes under each of them', () => {
      expect(group('feat(api, web): one')).toEqual([
        { title: 'Website', breaking: [], features: ['one'], fixes: [] },
        { title: 'Public API', breaking: [], features: ['one'], fixes: [] }
      ])
    })

    it('should list a Breaking Change only as breaking', () => {
      expect(group('feat(api)!: one', 'fix(api)!: two', 'chore(api)!: three')).toEqual([
        { title: 'Public API', breaking: ['one', 'two', 'three'], features: [], fixes: [] }
      ])
    })

    it('should list commits without a Scope or with an unknown one under "Other", which comes last', () => {
      expect(group('feat: one', 'fix(docs): two', 'feat(cli): three')).toEqual([
        { title: 'Command line', breaking: [], features: ['three'], fixes: [] },
        { title: 'Other', breaking: [], features: ['one'], fixes: ['two'] }
      ])
    })

    it('should list a commit with a known and an unknown Scope under both', () => {
      expect(group('feat(api, docs): one').map(({ title }) => title)).toEqual(['Public API', 'Other'])
    })

    it('should ignore commits that do not appear in release notes', () => {
      expect(group('docs(api): one', 'chore: two')).toEqual([])
    })
  })
})
