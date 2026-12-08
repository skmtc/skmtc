import { ParseContext } from '@skmtc/core/ParseContext'
import { StackTrail } from '@skmtc/core/StackTrail'
import type { SkmtcParsedDocument } from '@skmtc/core/SkmtcDocument'
import type { SystemSettings } from '@skmtc/core/Settings'
import type { OpenAPIV3 } from 'openapi-types'
import * as log from '@std/log/logger'

/** How the document is parsed. */
type ToParsedDocumentOptions = {
  /** `skmtc.config.json` `settings.parse`, such as the `danglingRefs` the docs list. */
  system?: SystemSettings
}

/**
 * Parse a raw OpenAPI document through `ParseContext` into a resolved
 * `SkmtcParsedDocument` — for tests that need real, resolvable `$ref`s (the
 * empty-document `toGenerateContext` can't resolve one).
 *
 * `document` is typed as an `OpenAPIV3.Document`, so a malformed fixture is a
 * compile error. It is round-tripped through JSON only to reach the parse
 * input's `OpenAPIV3.Document<Record<string, never>>` type, which no object
 * literal satisfies — core's own bench parses raw docs the same way.
 */
export const toParsedDocument = (
  document: OpenAPIV3.Document,
  { system }: ToParsedDocumentOptions = {}
): SkmtcParsedDocument => {
  const parseContext = new ParseContext({
    input: { type: 'oas', value: JSON.parse(JSON.stringify(document)) },
    logger: new log.Logger('test', 'ERROR'),
    silent: true,
    system
  })

  return parseContext.parse(new StackTrail(['root']))
}
