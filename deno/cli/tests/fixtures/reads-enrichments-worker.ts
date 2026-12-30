// A project worker for `config-schema.test.ts`: its one generator reads a
// required setting in `isSupported`, which a generator must not do. A pass
// that does not send the enrichments of the config then fails.
import toWorker from '@skmtc/core/worker'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import * as v from 'valibot'

const formEnrichments = v.object({
  subject: v.undefined(),
  generator: v.object({ methods: v.array(v.string()) }),
  stack: v.undefined()
})

const form = toOasOperationEntry({
  id: '@acme/gen-form',
  toEnrichmentSchema: () => formEnrichments,
  isSupported: ({ context, operation }): boolean =>
    form
      .toEnrichments?.({ context, operation, variant: 'main' })
      .generator.methods.includes(operation.method) ?? false,
  transform: () => {}
})

// @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
export default toWorker(() => ({ [form.id]: form }))
