// A project worker for `config-schema.test.ts`: the `toWorker` of core, with
// two generators that declare enrichments. It stands in for a project's
// `bundle.js`, so the test runs the real `DESCRIBE` pass in a real Worker.
import toWorker from '@skmtc/core/worker'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { toOasOperationEntry } from '@skmtc/core/toOasOperationEntry'
import * as v from 'valibot'

const formEnrichments = v.object({
  subject: v.optional(
    v.strictObject({
      title: v.optional(v.pipe(v.string(), v.description('The heading of the form.')))
    })
  ),
  generator: v.undefined(),
  stack: v.undefined()
})

const modelEnrichments = v.object({
  subject: v.optional(v.object({ name: v.optional(v.string()) })),
  generator: v.undefined(),
  stack: v.undefined()
})

const form = toOasOperationEntry({
  id: '@acme/gen-form',
  toEnrichmentSchema: () => formEnrichments,
  isSupported: ({ operation }) => operation.method === 'post',
  transform: () => {}
})

const model = toModelEntry({
  id: '@acme/gen-model',
  toEnrichmentSchema: () => modelEnrichments,
  transform: () => {}
})

// @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
export default toWorker(() => ({ [form.id]: form, [model.id]: model }))
