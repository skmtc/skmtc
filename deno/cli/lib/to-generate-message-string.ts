import type { GenerationStats } from '@/lib/generationStats.ts'
import type { EnrichmentWarning } from '@skmtc/core/EnrichmentWarning'
import type { ParseIssue } from '@skmtc/core/ParseIssue'

const formatNumber = (value: number, locales: Intl.LocalesArgument = 'en-US'): string => {
  return value.toLocaleString(locales, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  })
}

type ToGenerateMessageStringArgs = {
  stats: GenerationStats
  parseIssues?: ParseIssue[]
  /**
   * Enrichment addressing / unknown-key warnings from the manifest.
   * Defaults to `[]` so existing callers need no change.
   */
  enrichmentWarnings?: EnrichmentWarning[]
  /**
   * Resolved basePath from skmtc.config.json — used to tell the caller where
   * the generated files actually landed. Friction-#14: agents and humans
   * both spent time hunting for misplaced output when the message
   * stopped at "Generated N files".
   */
  basePath?: string
}

/**
 * Renders the post-generation summary line, plus a per-issue breakdown
 * when parsing recorded any lossy / skipped mappings.
 *
 * `parseIssues` defaults to `[]`. Each `error` or `warning` issue is shown on its own line so
 * the user can see exactly which schema feature was dropped or
 * unmodellable; `debug` issues are left out.
 */
export const toGenerateMessageString = ({
  stats,
  parseIssues = [],
  enrichmentWarnings = [],
  basePath
}: ToGenerateMessageStringArgs): string => {
  const { files, tokens, totalTime, errors } = stats

  const destination = basePath ? ` under ${basePath}` : ''

  const tokenCount = tokens === undefined ? '' : `${formatNumber(tokens)} tokens, `

  const lines: string[] = [
    `Generated ${tokenCount}${formatNumber(files)} files${destination} in ${formatNumber(totalTime)}ms.`
  ]

  if (errors.length) {
    lines.push(` - ${formatNumber(errors.length)} errors detected - view runtime logs for details`)
  }

  // `debug` issues record what the parser assumed or dropped; they stay on
  // the manifest and in `--json`, not in this summary.
  const shownIssues = parseIssues.filter(issue => issue.level !== 'debug')

  if (shownIssues.length) {
    lines.push(`\nParse issues (${shownIssues.length}):`)
    for (const issue of shownIssues) {
      lines.push(
        ` - [${issue.protocol}/${issue.level}] ${issue.location}: ${issue.message} (${issue.type})`
      )
    }
  }

  // Only `warning`-level entries are actionable — `info` lines (enrichments
  // on deliberately skipped items) are a routine, legitimate state and would
  // read as noise on every run. They still ride `--json` and
  // `manifest.enrichmentWarnings` for tooling.
  const actionableWarnings = enrichmentWarnings.filter(warning => warning.level === 'warning')

  if (actionableWarnings.length) {
    lines.push(`\nEnrichment warnings (${actionableWarnings.length}):`)
    for (const warning of actionableWarnings) {
      lines.push(` - ${warning.message} (${warning.type})`)
    }
  }

  return lines.join('\n')
}
