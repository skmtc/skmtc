/**
 * In a run with `onArtifact`, the parse context lets go of its ref checks
 * once the reach is built. A run without `onArtifact` keeps them, and both
 * report every issue the ref checks find.
 *
 * The first test holds the parse context, as the run's document source
 * does while a run goes on, and checks with a forced garbage collection
 * that it no longer holds a pass 1 ref.
 */
import { assert, assertEquals } from '@std/assert'
import { ParseContext } from '@/context/ParseContext.ts'
import { assertSameBothWays, run, toDocument, toIssues } from '@/test/dumpRun.ts'
import type { RunArgs } from '@/test/dumpRun.ts'
import { forceGc, nextJob } from '@/test/forceGc.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasRefData } from '@/oas/ref/ref-types.ts'

const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (name: string) => ({
  '200': { description: 'ok', content: { 'application/json': { schema: schemaRef(name) } } }
})

// `Pet.tag` is a ref that nothing in the run needs after the parse. `Owner`
// names a schema that does not exist, and `UsesOwner` names `Owner`. The
// body of `POST /pets` is a ref to a schema.
const document = toDocument({
  openapi: '3.0.3',
  info: { title: 'Ref checks', version: '1' },
  paths: {
    '/pets': {
      get: { responses: json('Pet') },
      post: { requestBody: schemaRef('Pet'), responses: json('Pet') }
    }
  },
  components: {
    schemas: {
      Pet: { type: 'object', properties: { tag: schemaRef('Tag') } },
      Tag: { type: 'string' },
      Owner: { type: 'object', properties: { ghost: schemaRef('Ghost') } },
      UsesOwner: { type: 'object', properties: { owner: schemaRef('Owner') } }
    }
  }
})

/**
 * Runs `document`, and gives the parse context of the run with a weak
 * reference to each pass 1 ref to `Tag` and to the consumer trail of each.
 * What the context holds is read after the run, once a garbage collection
 * has run.
 */
const runHoldingParseContext = async (onArtifact: RunArgs['onArtifact']) => {
  const registerOasRef = ParseContext.prototype.registerOasRef
  const watched: WeakRef<object>[] = []
  const contexts: ParseContext[] = []

  // A plain patch, not `stub`: a stub keeps the arguments of each call, so it would hold the refs.
  ParseContext.prototype.registerOasRef = function <T extends OasRefData['refType']>(
    this: ParseContext,
    consumer: StackTrail,
    ref: OasRef<T>
  ) {
    if (!contexts.includes(this)) {
      contexts.push(this)
    }

    // The ref is in `#refGroups`; its consumer trail is in `#refGroups` and `#refConsumers`.
    if (ref.$ref === '#/components/schemas/Tag') {
      watched.push(new WeakRef(ref), new WeakRef(consumer))
    }

    return registerOasRef.call<ParseContext, [StackTrail, OasRef<T>], void>(this, consumer, ref)
  }

  try {
    run({ document, onArtifact })
  } finally {
    ParseContext.prototype.registerOasRef = registerOasRef
  }

  await nextJob()
  forceGc()

  return { contexts, held: watched.filter(weak => weak.deref() !== undefined).length, watched }
}

Deno.test('toArtifacts - a run with onArtifact lets go of a pass 1 ref and its consumer trail once the reach is built', async () => {
  const { contexts, held, watched } = await runHoldingParseContext(() => {})

  // The parse context is held, so only what it let go of is collected.
  assertEquals(contexts.length, 1)
  assert(watched.length > 0)
  assertEquals(held, 0)
})

Deno.test('toArtifacts - a run without onArtifact reports every issue the ref checks find, as a run with it does', () => {
  assertSameBothWays({ document })

  const types = new Set(toIssues(run({ document })).map(({ type }) => type))

  assert(types.has('DANGLING_REF'), 'DANGLING_REF at Owner.ghost')
  assert(types.has('REF_TYPE_MISMATCH'), 'REF_TYPE_MISMATCH at the body of POST /pets')
  assert(types.has('INVALID_DEPENDENCY_REF'), 'INVALID_DEPENDENCY_REF at UsesOwner')
})
