import invariant from 'tiny-invariant'
import type { ContextParameter, Scope } from './enrichments.ts'

/** Arguments for {@link ScopeHelp}. */
type ScopeHelpArgs = {
  scopes: Scope[]
  contextParameters: Record<string, ContextParameter>
}

/**
 * The help line of a command with a scope parameter (spec R8a), as cf's
 * "Runs against your account. Pass --zone to run against a zone instead.
 * CLOUDFLARE_ZONE_ID is ignored.":
 *
 * `Runs against accounts: --account, else CLOUDFLARE_ACCOUNT_ID. Give --zone
 * to run against zones instead. CLOUDFLARE_ZONE_ID is not read.`
 */
export class ScopeHelp {
  text: string

  constructor({ scopes, contextParameters }: ScopeHelpArgs) {
    const [first, ...others] = scopes.map(({ value, context }) => {
      const parameter = contextParameters[context]

      invariant(parameter !== undefined, `no context parameter '${context}'`)

      return { value, option: `--${parameter.option}`, env: parameter.env }
    })

    invariant(first !== undefined, 'a scope parameter has no scopes')

    const sentences = [`Runs against ${first.value}: ${first.option}, else ${first.env}.`]

    if (others.length > 0) {
      const envs = others.map(({ env }) => env)

      sentences.push(
        `Give ${others.map(({ option }) => option).join(' or ')} to run against ${
          others.map(({ value }) => value).join(' or ')
        } instead.`,
        `${envs.join(' and ')} ${envs.length === 1 ? 'is' : 'are'} not read.`,
      )
    }

    this.text = sentences.join(' ')
  }
}
