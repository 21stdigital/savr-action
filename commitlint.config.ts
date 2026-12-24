import { RuleConfigSeverity, type UserConfig } from '@commitlint/types'

const config: UserConfig = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    // A warning, not an error: Dependabot puts the directory and group into its PR
    // titles, which pushes them past 100 characters, and a red title check
    // silently holds back auto-merge (#367 waited 18 days). Only the type and
    // format decide the next version, and those stay errors.
    'header-max-length': [RuleConfigSeverity.Warning, 'always', 100]
  }
}

export default config
