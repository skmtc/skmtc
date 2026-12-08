import { isIndex } from '@skmtc/core/Index'
import type { OasSecurityScheme } from '@skmtc/core/OasSecurityScheme'
import { SnippetBase } from '@skmtc/core/SnippetBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { OasRef } from '@skmtc/core/OasRef'
import { List } from '@skmtc/lang-typescript'
import { Bullet } from './Bullet.ts'
import { Description, DescriptionClause, ExternalDocs, type ExternalDocsData, Heading, InlineCode, UnresolvedMarker, safeResolve } from '@skmtc/gen-md-types'
import { toSchemeDetail, type SchemeDetail } from './SecuritySchemes.ts'

export type ContentsEntry = {
  /** Every tag on the operation (for the JSON catalog). */
  tags: string[]
  /** The kebab folder of the primary tag, or '' when untagged (`toTagFolder`). */
  tagFolder: string
  /** The operation document's file name (a link from within the tag folder). */
  file: string
  /** The operation document's path relative to `docs/` (a link from the root, and the catalog). */
  link: string
  title: string
  method: string
  path: string
  operationId: string | undefined
}

export type Server = {
  url: string
  description: string | undefined
}

type SecuritySchemes = Record<string, OasSecurityScheme | OasRef<'securityScheme'>> | undefined

type TopHeaderArgs = {
  context: GenerateContextType
  title: string
  version: string | undefined
  description: string | undefined
  servers: Server[]
  externalDocs: ExternalDocsData | undefined
  securitySchemes: SecuritySchemes
}

/** One block of a {@link TopHeader}. */
type TopHeaderBlock = Heading | VersionNote | Description | ExternalDocs | ServersSection | AuthSection

/**
 * The head of the top-level contents page (`docs/index.md`): the API's
 * title, version and description, its servers and its authentication. The
 * `TopContents` Index writes the operations below it.
 */
export class TopHeader extends SnippetBase {
  blocks: List<TopHeaderBlock[], '\n\n', 'none'>

  constructor({ context, title, version, description, servers, externalDocs, securitySchemes }: TopHeaderArgs) {
    super({ context })

    const schemes = Object.entries(securitySchemes ?? {})

    this.blocks = new List<TopHeaderBlock[], '\n\n', 'none'>(
      [
        new Heading({ context, level: 1, text: title }),
        version !== undefined ? new VersionNote({ context, version }) : undefined,
        description ? new Description({ context, description }) : undefined,
        externalDocs !== undefined ? new ExternalDocs({ context, externalDocs }) : undefined,
        servers.length > 0 ? new ServersSection({ context, servers }) : undefined,
        schemes.length > 0 ? new AuthSection({ context, schemes }) : undefined
      ],
      { separator: '\n\n' }
    )
  }

  override toString(): string {
    return `${this.blocks}`
  }
}

type TagHeaderArgs = {
  context: GenerateContextType
  tag: string
  description: string | undefined
  externalDocs: ExternalDocsData | undefined
}

/**
 * The head of a per-tag contents page (`docs/<tag>/index.md`): the tag and
 * its description. The `TagContents` Index writes the operations below it.
 */
export class TagHeader extends SnippetBase {
  blocks: List<(Heading | Description | ExternalDocs)[], '\n\n', 'none'>

  constructor({ context, tag, description, externalDocs }: TagHeaderArgs) {
    super({ context })

    this.blocks = new List<(Heading | Description | ExternalDocs)[], '\n\n', 'none'>(
      [
        new Heading({ context, level: 1, text: tag }),
        description ? new Description({ context, description }) : undefined,
        externalDocs !== undefined ? new ExternalDocs({ context, externalDocs }) : undefined
      ],
      { separator: '\n\n' }
    )
  }

  override toString(): string {
    return `${this.blocks}`
  }
}

type CatalogArgs = {
  context: GenerateContextType
  title: string
  servers: Server[]
}

/**
 * The machine catalog (`docs/index.json`) — the servers and one structured
 * record per operation for programmatic and retrieval (RAG) use.
 */
export class Catalog extends SnippetBase {
  title: string
  servers: Server[]
  entries: ContentsEntry[]

  constructor({ context, title, servers }: CatalogArgs) {
    super({ context })

    this.title = title
    this.servers = servers
    this.entries = []
  }

  add(entry: ContentsEntry): void {
    this.entries.push(entry)
  }

  override toString(): string {
    const operations = this.entries.map(entry => ({
      operationId: entry.operationId,
      method: entry.method,
      path: entry.path,
      tags: entry.tags,
      summary: entry.title,
      file: entry.link
    }))

    return JSON.stringify(
      { title: this.title, servers: this.servers.map(server => server.url), operations },
      null,
      2
    )
  }
}

type VersionNoteArgs = {
  context: GenerateContextType
  version: string
}

/** The API's version, as a note: `> Version 1.0.0.`. */
export class VersionNote extends SnippetBase {
  version: string

  constructor({ context, version }: VersionNoteArgs) {
    super({ context })

    this.version = version
  }

  override toString(): string {
    return `> Version ${this.version}.`
  }
}

type OperationCountArgs = {
  context: GenerateContextType
  /** The definitions of an Index: the same array the Index grows, so the count follows it. */
  definitions: readonly DefinitionBase[]
}

/**
 * How many operations a contents page lists: `1 operation`, `3 operations`.
 * An entry counts once; a group in the page counts its entries.
 */
export class OperationCount extends SnippetBase {
  definitions: readonly DefinitionBase[]

  constructor({ context, definitions }: OperationCountArgs) {
    super({ context })

    this.definitions = definitions
  }

  override toString(): string {
    const count = this.definitions.reduce(
      (sum, { value }) => sum + (isIndex(value) ? (value.findDefinitions()?.length ?? 0) : 1),
      0
    )

    return count === 1 ? '1 operation' : `${count} operations`
  }
}

type ReferenceNoteArgs = {
  context: GenerateContextType
  count: OperationCount
}

/** How many operations the reference covers: `> Reference for 3 operations, grouped by tag.`. */
export class ReferenceNote extends SnippetBase {
  count: OperationCount

  constructor({ context, count }: ReferenceNoteArgs) {
    super({ context })

    this.count = count
  }

  override toString(): string {
    return `> Reference for ${this.count}, grouped by tag.`
  }
}

type OperationLinkArgs = {
  context: GenerateContextType
  entry: ContentsEntry
  /** Where the link points: the file within a tag folder, or the path from the docs root. */
  href: string
}

/** One operation's line in an index: ``- [Get pet](pets-id-GET.md) — `GET` `/pets/{id}` ``. */
export class OperationLink extends SnippetBase {
  title: string
  href: string
  method: InlineCode
  path: InlineCode

  constructor({ context, entry, href }: OperationLinkArgs) {
    super({ context })

    this.title = entry.title
    this.href = href
    this.method = new InlineCode({ context, value: entry.method })
    this.path = new InlineCode({ context, value: entry.path })
  }

  override toString(): string {
    return `- [${this.title}](${this.href}) — ${this.method} ${this.path}`
  }
}

type ServersSectionArgs = {
  context: GenerateContextType
  /** The servers: at least one. */
  servers: Server[]
}

/** `## Servers`: each server's URL, with its description when it has one. */
class ServersSection extends SnippetBase {
  heading: Heading
  servers: List<Bullet<List<(InlineCode | DescriptionClause)[], ' ', 'none'>>[], '\n', 'none'>

  constructor({ context, servers }: ServersSectionArgs) {
    super({ context })

    this.heading = new Heading({ context, level: 2, text: 'Servers' })
    this.servers = new List(
      servers.map(
        server =>
          new Bullet({
            context,
            item: new List<(InlineCode | DescriptionClause)[], ' ', 'none'>(
              [
                new InlineCode({ context, value: server.url }),
                server.description
                  ? new DescriptionClause({ context, description: server.description })
                  : undefined
              ],
              { separator: ' ' }
            )
          })
      ),
      { separator: '\n' }
    )
  }

  override toString(): string {
    return `${this.heading}\n\n${this.servers}`
  }
}

type AuthSectionArgs = {
  context: GenerateContextType
  /** The document's security schemes: at least one. */
  schemes: [string, OasSecurityScheme | OasRef<'securityScheme'>][]
}

/** `## Authentication`: each security scheme the document declares, as the index describes it. */
class AuthSection extends SnippetBase {
  heading: Heading
  schemes: List<Bullet<AuthScheme | UnresolvedAuthScheme>[], '\n', 'none'>

  constructor({ context, schemes }: AuthSectionArgs) {
    super({ context })

    this.heading = new Heading({ context, level: 2, text: 'Authentication' })
    this.schemes = new List(
      schemes.map(([name, entry]) => {
        const scheme = safeResolve(entry)

        return new Bullet({
          context,
          item:
            scheme !== undefined
              ? new AuthScheme({ context, name, scheme })
              : new UnresolvedAuthScheme({ context, name })
        })
      }),
      { separator: '\n' }
    )
  }

  override toString(): string {
    return `${this.heading}\n\n${this.schemes}`
  }
}

type AuthSchemeArgs = {
  context: GenerateContextType
  name: string
  scheme: OasSecurityScheme
}

/** One security scheme in the index: ``\`oauth\` — OAuth2 — client credentials (token `…`) — Our login``. */
class AuthScheme extends SnippetBase {
  parts: List<(InlineCode | SchemeDetail | string)[], ' — ', 'none'>

  constructor({ context, name, scheme }: AuthSchemeArgs) {
    super({ context })

    this.parts = new List<(InlineCode | SchemeDetail | string)[], ' — ', 'none'>(
      [
        new InlineCode({ context, value: name }),
        toSchemeDetail({ context, scheme }),
        scheme.description === '' ? undefined : scheme.description
      ],
      { separator: ' — ' }
    )
  }

  override toString(): string {
    return `${this.parts}`
  }
}

type UnresolvedAuthSchemeArgs = {
  context: GenerateContextType
  name: string
}

/** A security scheme whose `$ref` names nothing: its name and the unresolved marker. */
class UnresolvedAuthScheme extends SnippetBase {
  name: InlineCode
  marker: UnresolvedMarker

  constructor({ context, name }: UnresolvedAuthSchemeArgs) {
    super({ context })

    this.name = new InlineCode({ context, value: name })
    this.marker = new UnresolvedMarker({ context })
  }

  override toString(): string {
    return `${this.name} ${this.marker}`
  }
}
