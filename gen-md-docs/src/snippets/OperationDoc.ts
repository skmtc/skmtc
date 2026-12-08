import { List, type OasOperationProjectionConstructorArgs } from '@skmtc/core'
import { OperationDocBase, type OperationDocOptions } from '../base.ts'
import type { EnrichmentSchema } from '../enrichments.ts'
import { Frontmatter } from './Frontmatter.ts'
import { Summary } from './Summary.ts'
import { PathMethod } from './PathMethod.ts'
import { Security } from './Security.ts'
import { OperationParameters } from './Parameters.ts'
import { toRequestBodySection, type Section, type UnresolvedSection } from './Section.ts'
import { Responses } from './Responses.ts'
import { ExternalDocs } from './ExternalDocs.ts'

/** One block of an {@link OperationDoc}. */
type OperationBlock =
  | Frontmatter
  | Summary
  | PathMethod
  | ExternalDocs
  | Security
  | OperationParameters
  | Section
  | UnresolvedSection
  | Responses

/**
 * A full operation as a Markdown document — the counterpart of the docs
 * viewer's `OperationContent`: the YAML frontmatter (which carries the tags),
 * then each part the operation has — summary, method and path, external docs,
 * security, parameters, request body and responses — separated by a blank
 * line.
 *
 * A `$ref` renders by name, and its type is inserted as a `TypeDefinition` in
 * this same document, which writes it once under "Referenced types": the
 * document is self-contained and lookup-free.
 */
export class OperationDoc extends OperationDocBase {
  blocks: List<OperationBlock>

  constructor(args: OasOperationProjectionConstructorArgs<EnrichmentSchema, OperationDocOptions>) {
    super(args)

    const { context, operation, settings } = args
    const destinationPath = settings.exportPath
    const document = context.document.type === 'oas' ? context.document.value : undefined

    this.blocks = new List<OperationBlock>(
      [
        new Frontmatter({ context, operation, servers: operation.toEffectiveServers().map(server => server.url) }),
        Summary.from({ context, summary: operation.summary, description: operation.description }),
        new PathMethod({ context, method: operation.method, path: operation.path }),
        ExternalDocs.from({ context, externalDocs: operation.externalDocs }),
        Security.from({
          context,
          security: operation.toEffectiveSecurity(),
          securitySchemes: document?.components.securitySchemes
        }),
        OperationParameters.from({ context, operation, destinationPath }),
        toRequestBodySection({ context, requestBody: operation.requestBody, destinationPath }),
        Responses.from({ context, responses: operation.responses, destinationPath })
      ],
      '\n\n'
    )
  }

  override toString(): string {
    return `${this.blocks}`
  }
}
