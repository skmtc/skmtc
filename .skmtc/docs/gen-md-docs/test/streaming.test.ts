/**
 * A run with `onArtifact` gives each file as soon as it is complete. The
 * contents pages are Indexes, so the file plan knows which operations hold
 * each one, and they must come out byte for byte as in a run to the end.
 */
import { assertEquals } from '@std/assert'
import { runKitchenSink } from './helpers/kitchenSink.ts'

Deno.test('streaming - a run file by file gives the same files as a run to the end', () => {
  const streamed: Record<string, string> = {}

  runKitchenSink((path, content) => {
    streamed[path] = content
  })

  const { artifacts } = runKitchenSink()

  assertEquals(Object.keys(streamed).toSorted(), Object.keys(artifacts).toSorted())

  for (const [path, content] of Object.entries(artifacts)) {
    assertEquals(streamed[path], content, path)
  }
})
