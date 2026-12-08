import type { OasOperation } from '@skmtc/core'

/** The media types cf reads as binary output (`deriveOutputKind` in cf's `generator/plugin/operation.ts`). */
const BINARY: readonly string[] = [
  'application/octet-stream',
  'application/vnd.google.protobuf',
  'application/zip',
  'application/pdf',
  'application/vnd.tcpdump.pcap',
  'multipart/form-data',
]

/** Arguments for {@link isBinaryOutput}. */
type IsBinaryOutputArgs = {
  operation: OasOperation
}

/**
 * Whether the operation's success response is binary (spec R33a), as cf
 * decides it: one of its media types is in cf's list, or is an image or
 * audio type. Such a command gets `--text`.
 */
export const isBinaryOutput = ({ operation }: IsBinaryOutputArgs): boolean => {
  const content = operation.toSuccessResponse()?.resolve().content ?? {}

  return Object.keys(content).some((mediaType) => {
    const type = mediaType.split(';')[0].trim().toLowerCase()

    return BINARY.includes(type) || type.startsWith('image/') || type.startsWith('audio/')
  })
}
