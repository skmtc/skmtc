import { assertEquals } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import { lintHeadless } from '@/lib/lint-headless.ts'

// Cake Shop Main is the document with only what Skmtc supports
// (`deno/cake-shop/main`). So no rule of `spectral:oas` and no rule of
// `skmtc:edge-cases` has a result for it. A result here means that Main got
// something that is not plain, or that a rule has a false result.
const main = fromFileUrl(new URL('../../cake-shop/main', import.meta.url))

for (const version of ['3.0', '3.1', '3.2']) {
  Deno.test(
    `Cake Shop Main ${version} has no lint result, with spectral:oas and skmtc:edge-cases`,
    async () => {
      const cwd = await Deno.makeTempDir()
      const ruleset = join(cwd, 'ruleset.yaml')

      try {
        await Deno.writeTextFile(ruleset, 'extends: [spectral:oas, skmtc:edge-cases]\n')

        const run = await lintHeadless({
          documents: [join(main, `main.${version}.json`)],
          ruleset,
          cwd,
          encoding: 'utf8',
          stdinFilepath: undefined,
          failOnUnmatchedGlobs: false,
          ignoreUnknownFormat: false,
          verbose: false,
          readStdin: () => Promise.resolve(new Uint8Array()),
          note: () => {}
        })

        const results = run.documents.flatMap(({ results }) =>
          results.map(({ code, path }) => `${code} ${path.join('/')}`)
        )

        assertEquals(run.documents.length, 1)
        assertEquals(results, [])
      } finally {
        await Deno.remove(cwd, { recursive: true })
      }
    }
  )
}
