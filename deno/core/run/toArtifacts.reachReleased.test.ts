/**
 * In a run with `onArtifact`, the reach lets go of its places once the file
 * plan and the schemas built on read are built. A run without `onArtifact`
 * keeps them. Both give the same files and issues.
 */
import { assertEquals, assertThrows } from '@std/assert'
import { BuiltOnRead } from '@/context/BuiltOnRead.ts'
import { Reach } from '@/parse/Reach.ts'
import { assertSameBothWays, run, toDocument } from '@/test/dumpRun.ts'
import type { RunArgs } from '@/test/dumpRun.ts'

const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (name: string) => ({
  '200': { description: 'ok', content: { 'application/json': { schema: schemaRef(name) } } }
})

const document = toDocument({
  openapi: '3.0.3',
  info: { title: 'Reach released', version: '1' },
  paths: {
    '/pets': { get: { responses: json('Pet') } },
    '/owners': { get: { responses: json('Owner') } }
  },
  components: {
    schemas: {
      Pet: { type: 'object', properties: { owner: schemaRef('Owner') } },
      Owner: { type: 'object', properties: { name: { type: 'string' } } }
    }
  }
})

/** Runs `document`, and gives what happened to the plan and the reach, in order, with each reach released. */
const runWatching = (onArtifact: RunArgs['onArtifact']) => {
  const planBuilt = BuiltOnRead.prototype.planBuilt
  const releasePlaces = Reach.prototype.releasePlaces
  const events: string[] = []
  const released: Reach[] = []

  BuiltOnRead.prototype.planBuilt = function (this: BuiltOnRead) {
    events.push('planBuilt')
    planBuilt.call(this)
  }

  Reach.prototype.releasePlaces = function (this: Reach) {
    events.push('releasePlaces')
    released.push(this)
    releasePlaces.call(this)
  }

  try {
    run({ document, onArtifact })
  } finally {
    BuiltOnRead.prototype.planBuilt = planBuilt
    Reach.prototype.releasePlaces = releasePlaces
  }

  return { events, released }
}

Deno.test('toArtifacts - a run with onArtifact releases the places of the reach once, after the plan is built', () => {
  const { events, released } = runWatching(() => {})

  assertEquals(events, ['planBuilt', 'releasePlaces'])
  assertThrows(() => released[0]?.namedByOperation({ path: '/pets', method: 'get' }), Error, 'released')
})

Deno.test('toArtifacts - a run without onArtifact keeps the places of the reach', () => {
  assertEquals(runWatching(undefined).events, [])
})

Deno.test('toArtifacts - a run gives the same files and issues with and without onArtifact once the reach lets go of its places', () => {
  assertSameBothWays({ document })
})
