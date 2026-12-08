/**
 * M4: a command that needs confirmation asks with its sentence before it
 * sends, and has `-f, --force` (spec R21, R22).
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { forgeDocument } from './settingsFixtures.ts'
import { run } from './run.ts'
import { toDocumentObject } from './support.ts'

const ok = { '200': { description: 'OK' } }
const accountId = { name: 'account_id', in: 'path', required: true, schema: { type: 'string' } }

const safety = run({
  document: toDocumentObject({
    ...forgeDocument,
    paths: {
      ...forgeDocument.paths,
      '/accounts/{account_id}/d1/bookmarks': {
        delete: {
          'x-forge-group-name': 'd1',
          'x-forge-method-name': 'clear',
          summary: 'Clear the bookmarks',
          parameters: [accountId],
          responses: ok,
        },
        post: {
          'x-forge-group-name': 'd1',
          'x-forge-method-name': 'reset',
          'x-forge-require-confirmation': '',
          summary: 'Reset the bookmarks',
          parameters: [accountId],
          responses: ok,
        },
      },
    },
  }, 'safety'),
})

const force = `.option('-f, --force', 'Skip the confirmation question.')`

Deno.test('the command asks with the confirmation sentence after --dry-run and before it sends, and gets --force', () => {
  const remove = safety.artifacts['src/cli/d1/delete.generated.ts']

  assertStringIncludes(remove, force)
  assertStringIncludes(
    remove,
    "await confirmRequest({sentence: 'This deletes the database.', requestLine: `${request.printable.method} ${request.printable.url}`, force: options.force === true})",
  )
  // --dry-run prints and exits before the question.
  assertEquals(remove.indexOf('printDryRun(') < remove.indexOf('confirmRequest('), true)
  assertEquals(remove.indexOf('confirmRequest(') < remove.indexOf('sendRequest(request)'), true)
})

Deno.test('DELETE with no sentence, and an empty sentence, still ask (spec R21)', () => {
  // The trap: '' is falsy, but Forge treats an empty sentence as "ask".
  for (const path of ['src/cli/d1/clear.generated.ts', 'src/cli/d1/reset.generated.ts']) {
    assertStringIncludes(safety.artifacts[path], force, path)
    assertStringIncludes(safety.artifacts[path], `await confirmRequest({sentence: '',`, path)
  }
})

Deno.test('a command that does not ask has no --force and no question', () => {
  const list = safety.artifacts['src/cli/d1/list.generated.ts']

  assertEquals(list.includes('--force'), false)
  assertEquals(list.includes('confirmRequest'), false)
})
