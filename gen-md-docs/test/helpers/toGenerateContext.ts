import { GenerateContext } from '@skmtc/core/GenerateContext'
import { OasDocument } from '@skmtc/core/OasDocument'
import type { SkmtcParsedDocument } from '@skmtc/core/SkmtcDocument'
import * as log from '@std/log/logger'
import { mdTypesEntry } from '@skmtc/gen-md-types'
import { mdDocsEntry } from '../../src/mod.ts'

type ToGenerateContextArgs = {
  oasDocument?: SkmtcParsedDocument
}

/**
 * Build a real `GenerateContext` over an empty OpenAPI document, for unit
 * testing presentational snippets in isolation. Mirrors the per-package test
 * helper used across the generator workspace — a real context, no mock types
 * and no casts. Its stack has the two generators, because core reads the
 * enrichments of an inserted projection through its generator's entry.
 */
export const toGenerateContext = ({ oasDocument }: ToGenerateContextArgs = {}) =>
  new GenerateContext({
    document: oasDocument ?? { type: 'oas', value: new OasDocument() },
    settings: undefined,
    logger: new log.Logger('test', 'ERROR'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: () => ({
      // @ts-expect-error - factory-emitted transform is monomorphic over Acc
      '@skmtc/gen-md-docs': mdDocsEntry,
      // @ts-expect-error - factory-emitted transform is monomorphic over Acc
      '@skmtc/gen-md-types': mdTypesEntry
    })
  })
