import { assertEquals } from '@std/assert'
import { edgeCases } from '../edgeCases.ts'
import { isRecord } from '../merge.ts'
import { type SiteVersion, sites } from './sites.ts'
import { toFullDocuments } from './toFullDocuments.ts'
import { toTaggedSites } from './toTaggedSites.ts'

const VERSIONS: SiteVersion[] = ['3.0', '3.1', '3.2']

const read = async (folder: string, name: string): Promise<unknown> =>
  JSON.parse(await Deno.readTextFile(new URL(`../${folder}/${name}`, import.meta.url)))

// A change to a site or to Main with no build leaves Full behind.
Deno.test('the three documents of Full are built from Main and the sites', async () => {
  const stale = []

  for (const [name, text] of Object.entries(await toFullDocuments())) {
    const onDisk = await Deno.readTextFile(new URL(name, import.meta.url))

    if (onDisk !== text) {
      stale.push(name)
    }
  }

  assertEquals(stale, [], 'Run "deno task build-full" in deno/cake-shop.')
})

Deno.test('each case of the list has one site, and each site is a case of the list', () => {
  assertEquals(sites.map(({ id }) => id).sort(), edgeCases.map(({ id }) => id).sort())
})

Deno.test('a site has component schemas with an X, or a part of a document', () => {
  const wrong = sites
    .filter(({ schemas, document }) =>
      schemas === undefined
        ? document === undefined
        : !VERSIONS.every(version => 'X' in schemas(version))
    )
    .map(({ id }) => id)

  assertEquals(wrong, [])
})

for (const version of VERSIONS) {
  Deno.test(
    `Full ${version} has one tagged site for each case of its version, and no other`,
    async () => {
      const tagged = toTaggedSites(await read('full', `full.${version}.json`)).map(
        ({ id }) => id
      )
      const listed = edgeCases
        .filter(({ versions }) => versions.includes(version))
        .map(({ id }) => id)

      assertEquals(tagged.sort(), listed.sort())
    }
  )

  // Full is Main and more. A site must not change a part of Main: a
  // generator's output for Main is then a part of its output for Full. Full
  // has its own title and description, so that a catalog with the two
  // documents does not show one name twice.
  Deno.test(`Full ${version} has each part of Main ${version} as Main has it`, async () => {
    const main = await read('main', `main.${version}.json`)
    const full = await read('full', `full.${version}.json`)

    const toChanged = (from: unknown, to: unknown, path: string): string[] => {
      if (Array.isArray(from) && Array.isArray(to)) {
        return JSON.stringify(from) === JSON.stringify(to.slice(0, from.length)) ? [] : [path]
      }

      if (isRecord(from) && isRecord(to)) {
        return Object.entries(from).flatMap(([key, child]) =>
          toChanged(child, to[key], `${path}/${key}`)
        )
      }

      return JSON.stringify(from) === JSON.stringify(to) ? [] : [path]
    }

    assertEquals(toChanged(main, full, ''), ['/info/title', '/info/description'])
  })
}
