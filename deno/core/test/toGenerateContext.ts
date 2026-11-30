import { GenerateContext, OasDocument } from '@skmtc/core'
import * as log from 'jsr:@std/log@0.224/logger'
import { toStackOf } from '@/test/toStackOf.ts'

/**
 * A generate context over an empty document. `generatorIds` names the
 * model generators whose projections the test inserts: each one gets an entry
 * in the stack, because the entry reads its generator's enrichments.
 */
export const toGenerateContext = (generatorIds: readonly string[] = []) => {
  const context = new GenerateContext({
    document: { type: 'oas', value: new OasDocument() },
    settings: undefined,
    logger: new log.Logger('test', 'ERROR'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf(generatorIds)
  })

  return context
}
