import {
  toOasOperationIndexBase,
  type OasOperationIndexBaseConfig
} from '@skmtc/core/toOasOperationIndexBase'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
import { MdSnippet } from './MdSnippet.ts'
import { MdIdentifier } from './MdIdentifier.ts'

/** What a contents page holds: sections (tag groups) and entries (operations). */
const acceptsContents = (identifier: IdentifierBase): boolean => {
  return identifier instanceof MdIdentifier && (identifier.type === 'section' || identifier.type === 'entry')
}

/**
 * The config minus `accepts`, which Markdown's to set. Distributes over the
 * placement union, which a plain `Omit` would flatten.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/**
 * The Markdown veneer over core's Index projection base: an Index for a
 * contents page or a group in one. The subclass renders `definitions`.
 */
export const toMdOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, IdentifierType>>
) => {
  return toOasOperationIndexBase(MdSnippet, { ...config, accepts: acceptsContents })
}
