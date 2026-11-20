import { List, nothing, SnippetBase, type GenerateContextType, type Nothing } from '@skmtc/core'
import { InlineCode } from './InlineCode.ts'

type MediaTypesArgs = {
  context: GenerateContextType
  /** The media types to list: at least one. */
  mediaTypes: string[]
}

/**
 * The media types a body, response or parameter offers, so an agent knows what
 * to send or accept: ``Content types: `application/json`, `application/xml` ``.
 */
export class MediaTypes extends SnippetBase {
  label: 'Content type' | 'Content types'
  mediaTypes: List<InlineCode>

  constructor({ context, mediaTypes }: MediaTypesArgs) {
    super({ context })

    this.label = mediaTypes.length === 1 ? 'Content type' : 'Content types'
    this.mediaTypes = new List(mediaTypes.map(mediaType => new InlineCode({ context, value: mediaType })))
  }

  /** `nothing` when there are no media types to list. */
  static from({ context, mediaTypes }: MediaTypesArgs): MediaTypes | Nothing {
    return mediaTypes.length === 0 ? nothing : new MediaTypes({ context, mediaTypes })
  }

  override toString(): string {
    return `${this.label}: ${this.mediaTypes}`
  }
}
