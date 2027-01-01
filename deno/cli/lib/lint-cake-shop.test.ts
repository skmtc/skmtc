import { assertEquals } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import { lintHeadless } from '@/lib/lint-headless.ts'

// Cake Shop Main is the document with only what Skmtc supports
// (`deno/cake-shop/main`). So no rule of `spectral:oas` has a result for it,
// and `skmtc:edge-cases` has only the results of `MAIN_RESULTS`. Another
// result means that Main got something that is not plain, or that a rule has
// a false result.
const main = fromFileUrl(new URL('../../cake-shop/main', import.meta.url))

// The schema `Cake` of Main is the body of `post /cakes` and of its response,
// and it has `readOnly` and `writeOnly` properties. Skmtc supports them
// (skmtc#807), and each result says what Skmtc does there.
const MAIN_RESULTS = [
  'skmtc-read-only-required-in-request components/schemas/Cake/properties/id',
  'skmtc-read-only-required-in-request components/schemas/Cake/properties/createdAt',
  'skmtc-write-only-in-response components/schemas/Cake/properties/recipeNotes',
  'skmtc-request-and-response-forms components/schemas/Cake'
]

for (const version of ['3.0', '3.1', '3.2']) {
  Deno.test(
    `Cake Shop Main ${version} has no lint result but those of its readOnly and writeOnly properties, with spectral:oas and skmtc:edge-cases`,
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
        assertEquals(results.sort(), [...MAIN_RESULTS].sort())
      } finally {
        await Deno.remove(cwd, { recursive: true })
      }
    }
  )
}

// Cake Shop Names is the valid document with the patterns that are hard to
// render (`deno/cake-shop/names`). Each pattern is valid and is no edge case, so
// no rule of `skmtc:edge-cases` has a result, and `spectral:oas` has only the
// results of `NAMES_RESULTS`. Another result means that a pattern is not valid,
// that a pattern is an edge case, or that a rule has a false result.
const names = fromFileUrl(new URL('../../cake-shop/names', import.meta.url))

// What `spectral:oas` says about Names. Each is a style warning for a pattern
// that is valid.
const NAMES_RESULTS = [
  // The pattern is an operation with no tag.
  'operation-tags paths//tags/none/get',
  // The pattern is an operation whose only response is `default`.
  'operation-success-response paths//responses/default/get/responses'
]

// Names is a list of components. No operation refers to a model pattern.
const UNUSED = 'oas3-unused-component'

for (const version of ['3.0', '3.1', '3.2']) {
  Deno.test(
    `Cake Shop Names ${version} has no lint result but those of its patterns, with spectral:oas and skmtc:edge-cases`,
    async () => {
      const cwd = await Deno.makeTempDir()
      const ruleset = join(cwd, 'ruleset.yaml')

      try {
        await Deno.writeTextFile(ruleset, 'extends: [spectral:oas, skmtc:edge-cases]\n')

        const run = await lintHeadless({
          documents: [join(names, `names.${version}.json`)],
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
          results
            .filter(({ code }) => code !== UNUSED)
            .map(({ code, path }) => `${code} ${path.join('/')}`)
        )

        assertEquals(run.documents.length, 1)
        assertEquals(results.sort(), [...NAMES_RESULTS].sort())
      } finally {
        await Deno.remove(cwd, { recursive: true })
      }
    }
  )
}

// Cake Shop Full is Main with one site for each edge case
// (`deno/cake-shop/full`). A site is the object with the tag
// `x-skmtc-edge-case`, and the tag has the id of a case of
// `deno/cake-shop/edge-cases.json`. So the results of `skmtc:edge-cases` for
// Full are in the sites, and each site has the result of its rule.
const cakeShop = fromFileUrl(new URL('../../cake-shop', import.meta.url))

type TaggedSite = { id: string; path: string[] }

type ListedCase = { id: string; rule: string | null }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const toTaggedSites = (value: unknown, path: string[] = []): TaggedSite[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => toTaggedSites(item, [...path, String(index)]))
  }

  if (!isRecord(value)) {
    return []
  }

  const tag = value['x-skmtc-edge-case']
  const below = Object.entries(value).flatMap(([key, child]) =>
    toTaggedSites(child, [...path, key])
  )

  return typeof tag === 'string' ? [{ id: tag, path }, ...below] : below
}

const isInSite = (site: TaggedSite, path: (string | number)[]) =>
  site.path.every((key, index) => String(path[index]) === key)

const isListedCase = (value: unknown): value is ListedCase =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  (value.rule === null || typeof value.rule === 'string')

for (const version of ['3.0', '3.1', '3.2']) {
  Deno.test(
    `Cake Shop Full ${version}: each result of skmtc:edge-cases is in a site, and each site has the result of its rule`,
    async () => {
      const cwd = await Deno.makeTempDir()
      const ruleset = join(cwd, 'ruleset.yaml')
      const file = join(cakeShop, 'full', `full.${version}.json`)

      try {
        await Deno.writeTextFile(ruleset, 'extends: [[spectral:oas, off], skmtc:edge-cases]\n')

        const run = await lintHeadless({
          documents: [file],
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

        const list: unknown = JSON.parse(await Deno.readTextFile(join(cakeShop, 'edge-cases.json')))
        const cases = Array.isArray(list) ? list.filter(isListedCase) : []
        const sites = toTaggedSites(JSON.parse(await Deno.readTextFile(file)))
        const results = run.documents.flatMap(({ results }) => results)

        const outside = results
          .filter(({ path }) => !sites.some(site => isInSite(site, path)))
          .map(({ code, path }) => `${code} ${path.join('/')}`)

        // The part of Full that is Main has the results of Main.
        assertEquals(outside.sort(), [...MAIN_RESULTS].sort())

        // A site can have the result of another rule too: the schema of one
        // case can have a second case in it, such as `nullable` in 3.1.
        const found = sites.map(site => {
          const rule = cases.find(({ id }) => id === site.id)?.rule ?? null
          const codes = results.filter(({ path }) => isInSite(site, path)).map(({ code }) => code)

          return { id: site.id, rule: rule !== null && codes.includes(rule) ? rule : null }
        })

        assertEquals(
          found,
          sites.map(({ id }) => ({
            id,
            rule: cases.find(edgeCase => edgeCase.id === id)?.rule ?? null
          }))
        )

        // A case with no rule has no result of the ruleset. `invalid-ref` is
        // from the resolver of the linter, not from a rule.
        const withNoRule = sites
          .filter(site => cases.find(({ id }) => id === site.id)?.rule === null)
          .flatMap(site =>
            results
              .filter(({ code }) => code.startsWith('skmtc-'))
              .filter(({ path }) => isInSite(site, path))
              .map(({ code }) => `${site.id}: ${code}`)
          )

        // The site of the case about a type beside a kept `$ref` has a kept
        // `$ref`, so it has the result of the rule for one, which is another
        // case. No other site with no rule has a result.
        assertEquals([...new Set(withNoRule)], [
          'type-beside-kept-ref-to-nullable: skmtc-allof-member-in-cycle'
        ])
      } finally {
        await Deno.remove(cwd, { recursive: true })
      }
    }
  )
}
