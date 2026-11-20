import { toText } from './text.ts'
import { type GenerateContextType, toGeneratorEnrichment } from '@skmtc/core'
import invariant from 'tiny-invariant'
import denoJson from '../deno.json' with { type: 'json' }
import { CliWords } from './CliWords.ts'
import { OpenApiDocument } from './OpenApiDocument.ts'
import {
  type AuthOverride,
  type ContextParameter,
  generatorEnrichmentSchema,
  type GroupHelp,
  type ScopeParameter,
} from './enrichments.ts'

/** Arguments for {@link ProgramDocument} and {@link ProgramSettings}. */
type ProgramSettingsArgs = {
  context: GenerateContextType
}

/**
 * What the document says about the program: its `info`, the names of its
 * security schemes, and its root extensions.
 */
class ProgramDocument {
  /** `info.title`. */
  name: string
  /** `info.version`. */
  version: string
  /** `info.description`, `''` when there is none. */
  description: string
  /** The names under `components.securitySchemes`. */
  schemes: string[]
  /** The document root's extensions, for `x-forge-commands` and `x-forge-group-info`. */
  extensionFields: Record<string, unknown> | undefined

  constructor({ context }: ProgramSettingsArgs) {
    const document = new OpenApiDocument({ context }).value

    this.name = document.info.title
    this.version = document.info.version
    this.description = toText(document.info.description)
    this.schemes = Object.keys(document.components.securitySchemes)
    this.extensionFields = document.extensionFields
  }
}

/**
 * The program-wide settings: the generator enrichment (spec §4), with
 * defaults from the document's `info`. Read by the program and by each
 * command, which names the program in its help.
 */
export class ProgramSettings {
  /** The program name on the command line (spec R25). */
  bin: string
  /** `<PREFIX>` of every environment variable (spec R27): `envPrefix`, else `info.title` in upper snake case. */
  envPrefix: string
  version: string
  /** The `description` setting, else the document's `info.description`. `''` when there is none. */
  description: string
  /** By wire name. */
  contextParameters: Record<string, ContextParameter>
  /** By the wire name of the path parameter that takes the scope's value (spec R8a). */
  scopeParameters: Record<string, ScopeParameter>
  /** By dotted group path. */
  groups: Record<string, GroupHelp> | undefined
  /** Environment variable names by scheme name, where the defaults do not fit (spec R28). */
  auth: Record<string, AuthOverride>
  /** When set, replaces the `security` of the document and of every operation (spec R28). */
  security: string[][] | undefined
  /** The document root's extensions, for `x-forge-commands` and `x-forge-group-info`. */
  extensionFields: Record<string, unknown> | undefined

  constructor({ context }: ProgramSettingsArgs) {
    const enrichment = toGeneratorEnrichment(context, denoJson.name, generatorEnrichmentSchema) ?? {}
    const document = new ProgramDocument({ context })

    this.auth = enrichment.auth ?? {}
    this.security = enrichment.security

    // A scheme name the document does not have would send no credentials, with no sign of why.
    const unknown = [...Object.keys(this.auth), ...(this.security ?? []).flat()]
      .filter((name) => !document.schemes.includes(name))

    invariant(
      unknown.length === 0,
      `auth and security name scheme(s) ${
        JSON.stringify([...new Set(unknown)])
      } that are not in components.securitySchemes ${JSON.stringify(document.schemes)}`,
    )

    this.bin = new CliWords({ text: enrichment.bin ?? document.name }).kebab
    this.envPrefix = enrichment.envPrefix ?? new CliWords({ text: document.name }).constant
    this.version = document.version
    // A document's `info.description` is often written for a docs site, so the consumer can replace it.
    this.description = enrichment.description ?? document.description
    this.contextParameters = enrichment.contextParameters ?? {}
    this.scopeParameters = enrichment.scopeParameters ?? {}

    const contexts = Object.values(this.scopeParameters).flatMap(({ scopes }) => scopes.map(({ context }) => context))
    const missing = contexts.filter((wire) => this.contextParameters[wire] === undefined)

    // A scope whose context parameter is not set would send no id, with no sign of why.
    invariant(
      missing.length === 0,
      `scopeParameters name context parameter(s) ${
        JSON.stringify([...new Set(missing)])
      } that are not in contextParameters`,
    )

    this.groups = enrichment.groups
    this.extensionFields = document.extensionFields
  }

  /** The scope parameters of a path: those whose two parameters are both in it (spec R8a). */
  scopesOf(placeholders: string[]): [string, ScopeParameter][] {
    return Object.entries(this.scopeParameters)
      .filter(([wire, { id }]) => placeholders.includes(wire) && placeholders.includes(id))
  }

  /**
   * The parameters of a path that the program fills, so that the command has
   * no positional or option for them: the context parameters (spec R8), and
   * the scope parameters with their ids (spec R8a).
   */
  filledIn(placeholders: string[]): Set<string> {
    return new Set([
      ...Object.keys(this.contextParameters),
      ...this.scopesOf(placeholders).flatMap(([wire, { id }]) => [wire, id]),
    ])
  }
}
