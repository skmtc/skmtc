import { assertEquals, assertRejects, assertThrows } from '@std/assert'
import {
  fetchRegistryItem,
  RegistryItemError,
  toClonePath,
  toRegistryGenerator,
  toRegistryItemUrl
} from '@/lib/registry.ts'

const item = {
  $schema: 'https://ui.shadcn.com/schema/registry-item.json',
  name: 'gen-zod',
  type: 'registry:item',
  registryDependencies: ['@skmtc/gen-typescript@0.2.37'],
  dependencies: ['valibot@1.5.0'],
  meta: {
    skmtc: {
      id: '@skmtc/gen-zod',
      version: '0.6.10',
      imports: { '@skmtc/core': 'jsr:@skmtc/core@0.63.0', valibot: 'npm:valibot@1.5.0' }
    }
  },
  files: [
    { path: 'gen-zod/deno.json', type: 'registry:file', target: '~/gen-zod/deno.json', content: '{}' },
    { path: 'gen-zod/src/Zod.ts', type: 'registry:file', target: '~/gen-zod/src/Zod.ts', content: 'export {}\n' }
  ]
}

const asked = { url: 'https://registry.test/r/gen-zod@0.6.10.json', scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }

/** Runs `fn` with fetch answered by `respond`, and gives the URLs it was called with. */
const withFetch = async (respond: (url: string) => Response, fn: () => Promise<void>): Promise<string[]> => {
  const originalFetch = globalThis.fetch
  const urls: string[] = []

  globalThis.fetch = (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    urls.push(url)
    return Promise.resolve(respond(url))
  }

  try {
    await fn()
  } finally {
    globalThis.fetch = originalFetch
  }

  return urls
}

Deno.test('toRegistryItemUrl - names the item by package and version', () => {
  assertEquals(
    toRegistryItemUrl({ packageName: 'gen-zod', version: '0.6.10' }),
    'https://raw.githubusercontent.com/skmtc/skmtc-generators/registry/r/gen-zod@0.6.10.json'
  )
})

Deno.test('toClonePath - a file inside the generator folder', () => {
  assertEquals(toClonePath({ target: '~/gen-zod/src/Zod.ts', packageName: 'gen-zod' }), '/src/Zod.ts')
})

Deno.test('toClonePath - a target outside the generator folder has no path', () => {
  // A registry item is content from the network: it must not write a file
  // in the project root, in another generator, or above the project.
  const targets = [
    '~/deno.json',
    '~/gen-typescript/mod.ts',
    '~/gen-zod/../deno.json',
    '~/gen-zod/src/..\\..\\deno.json',
    '~/gen-zod//etc/passwd',
    '/etc/passwd',
    'gen-zod/mod.ts'
  ]

  assertEquals(
    targets.map(target => toClonePath({ target, packageName: 'gen-zod' })),
    targets.map(() => undefined)
  )
})

Deno.test('toRegistryGenerator - gives the files, the imports and the generators it needs', () => {
  assertEquals(toRegistryGenerator({ item, ...asked }), {
    moduleName: '@skmtc/gen-zod',
    version: '0.6.10',
    files: [
      { path: '/deno.json', content: '{}' },
      { path: '/src/Zod.ts', content: 'export {}\n' }
    ],
    imports: { '@skmtc/core': 'jsr:@skmtc/core@0.63.0', valibot: 'npm:valibot@1.5.0' },
    generators: ['@skmtc/gen-typescript@0.2.37']
  })
})

Deno.test('toRegistryGenerator - refuses an item for another generator or version', () => {
  assertThrows(
    () => toRegistryGenerator({ item, ...asked, version: '0.6.9' }),
    RegistryItemError,
    'it holds @skmtc/gen-zod@0.6.10, not @skmtc/gen-zod@0.6.9.'
  )
})

Deno.test('toRegistryGenerator - refuses an item with a file outside the generator folder', () => {
  const files = [...item.files, { target: '~/deno.json', content: '{}' }]

  assertThrows(
    () => toRegistryGenerator({ item: { ...item, files }, ...asked }),
    RegistryItemError,
    'the file ~/deno.json is outside ~/gen-zod/.'
  )
})

Deno.test('toRegistryGenerator - refuses JSON that is not a registry item', () => {
  assertThrows(() => toRegistryGenerator({ item: { message: 'Not Found' }, ...asked }), RegistryItemError)
})

Deno.test('fetchRegistryItem - reads the item of the version asked for', async () => {
  const urls = await withFetch(
    () => Response.json(item),
    async () => {
      const found = await fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' })
      assertEquals(found?.version, '0.6.10')
    }
  )

  assertEquals(urls.length, 1)
})

Deno.test('fetchRegistryItem - a version the registry lacks is null, for the caller to read from JSR', async () => {
  await withFetch(
    () => new Response('404: Not Found', { status: 404 }),
    async () => {
      assertEquals(await fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.2.7' }), null)
    }
  )
})

Deno.test('fetchRegistryItem - another scope is not asked for', async () => {
  const urls = await withFetch(
    () => Response.json(item),
    async () => {
      assertEquals(await fetchRegistryItem({ scopeName: '@acme', packageName: 'gen-zod', version: '0.6.10' }), null)
    }
  )

  assertEquals(urls, [])
})

Deno.test('fetchRegistryItem - a registry failure names the URL', async () => {
  await withFetch(
    () => new Response('down', { status: 503, statusText: 'Service Unavailable' }),
    async () => {
      await assertRejects(
        () => fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }),
        Error,
        'gen-zod@0.6.10.json: 503 Service Unavailable.'
      )
    }
  )
})
