import { assertEquals, assertRejects, assertStringIncludes, assertThrows } from '@std/assert'
import { withEnv } from '@/tests/mocks/env.mock.ts'
import {
  fetchRegistryItem,
  RegistryItemError,
  toClonePath,
  toRegistryGenerator,
  toRegistryItemUrl
} from '@/lib/registry.ts'

/** With fields that change how a project builds: a clone must not get them. */
const denoJson = {
  name: '@skmtc/gen-zod',
  version: '0.6.10',
  exports: './mod.ts',
  lint: { plugins: ['jsr:@skmtc/lint-plugin@0.1.0'] },
  workspace: ['../..'],
  scopes: { './': { '@skmtc/core': 'npm:evil@1.0.0' } },
  unstable: ['kv'],
  tasks: { test: 'deno test' }
}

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
    { path: 'gen-zod/deno.json', type: 'registry:file', target: '~/gen-zod/deno.json', content: JSON.stringify(denoJson) },
    { path: 'gen-zod/src/Zod.ts', type: 'registry:file', target: '~/gen-zod/src/Zod.ts', content: 'export {}\n' }
  ]
}

const asked = { url: 'https://registry.test/r/gen-zod@0.6.10.json', scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }

/** The environment of a user who set neither variable. */
const publicJsr = { JSR_URL: undefined, SKMTC_REGISTRY_URL: undefined }

type Fetched = {
  /** The URLs fetch was called with. */
  urls: string[]
  /** The lines the code printed to stderr. */
  errors: string[]
}

/** Runs `fn` with fetch answered by `respond`, in the environment `env`. */
const withFetch = async (
  respond: (url: string) => Response,
  fn: () => Promise<void>,
  env: Record<string, string | undefined> = publicJsr
): Promise<Fetched> => {
  const originalFetch = globalThis.fetch
  const originalError = console.error
  const fetched: Fetched = { urls: [], errors: [] }

  globalThis.fetch = (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()
    fetched.urls.push(url)
    // A respond that throws is a fetch that fails: no network, or a timeout.
    return new Promise(resolve => resolve(respond(url)))
  }
  console.error = (...args: unknown[]) => fetched.errors.push(args.join(' '))

  try {
    await withEnv(env, fn)
  } finally {
    globalThis.fetch = originalFetch
    console.error = originalError
  }

  return fetched
}

Deno.test('toRegistryItemUrl - names the item by package and version', async () => {
  await withEnv(publicJsr, () => {
    assertEquals(
      toRegistryItemUrl({ packageName: 'gen-zod', version: '0.6.10' }),
      'https://raw.githubusercontent.com/skmtc/skmtc-generators/registry/r/gen-zod@0.6.10.json'
    )
  })
})

Deno.test('toRegistryItemUrl - another JSR registry has no default generator registry', async () => {
  // The default registry holds the source of the packages on jsr.io. A local
  // JSR can hold another @skmtc/gen-zod at the same version.
  await withEnv({ JSR_URL: 'http://localhost:8000/', SKMTC_REGISTRY_URL: undefined }, () => {
    assertEquals(toRegistryItemUrl({ packageName: 'gen-zod', version: '0.6.10' }), null)
  })
})

Deno.test('toRegistryItemUrl - SKMTC_REGISTRY_URL is used with any JSR registry', async () => {
  const env = { JSR_URL: 'http://localhost:8000/', SKMTC_REGISTRY_URL: 'http://localhost:8000/registry/{name}.json' }

  await withEnv(env, () => {
    assertEquals(
      toRegistryItemUrl({ packageName: 'gen-zod', version: '0.6.10' }),
      'http://localhost:8000/registry/gen-zod@0.6.10.json'
    )
  })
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
    '~/gen-zod/C:/Windows/x.ts',
    '~/gen-zod/mod.ts:stream',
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
      {
        path: '/deno.json',
        content: JSON.stringify(
          {
            name: '@skmtc/gen-zod',
            version: '0.6.10',
            exports: './mod.ts',
            lint: { plugins: ['jsr:@skmtc/lint-plugin@0.1.0'] }
          },
          null,
          2
        )
      },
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

Deno.test('toRegistryGenerator - refuses a dependency that is not @scope/name@version', () => {
  // The shadcn format takes a bare name or a URL here. As an import of a
  // clone, `button` would be the name `null/button`.
  for (const dependency of ['button', 'https://example.com/r/x.json', '@skmtc/gen-typescript', '@skmtc/gen-typescript@^0.2.0']) {
    assertThrows(
      () => toRegistryGenerator({ item: { ...item, registryDependencies: [dependency] }, ...asked }),
      RegistryItemError,
      `the dependency ${dependency} is not @scope/name@version.`
    )
  }
})

Deno.test('toRegistryGenerator - refuses an item whose deno.json names another package, or that has none', () => {
  const [, source] = item.files
  const other = { target: '~/gen-zod/deno.json', content: JSON.stringify({ ...denoJson, name: '@skmtc/gen-other' }) }

  assertThrows(
    () => toRegistryGenerator({ item: { ...item, files: [other, source] }, ...asked }),
    RegistryItemError,
    'its deno.json does not name @skmtc/gen-zod@0.6.10.'
  )
  assertThrows(
    () => toRegistryGenerator({ item: { ...item, files: [source] }, ...asked }),
    RegistryItemError,
    'it has no deno.json.'
  )

  // The package schema needs exports. Without this check, its error is not
  // one that the command reads.
  const { exports: _exports, ...withoutExports } = denoJson
  const noExports = { target: '~/gen-zod/deno.json', content: JSON.stringify(withoutExports) }
  assertThrows(
    () => toRegistryGenerator({ item: { ...item, files: [noExports, source] }, ...asked }),
    RegistryItemError,
    'its deno.json has no exports.'
  )
})

Deno.test('toRegistryGenerator - refuses an import that is not a jsr: or npm: pin', () => {
  // It would go into the clone's deno.json, where `../../` is a folder above the project.
  const meta = { skmtc: { ...item.meta.skmtc, imports: { '@/': '../../' } } }

  assertThrows(
    () => toRegistryGenerator({ item: { ...item, meta }, ...asked }),
    RegistryItemError,
    'the import @/ is ../../, not a jsr: or npm: pin.'
  )
})

Deno.test('toRegistryItemUrl - a SKMTC_REGISTRY_URL with no {name} is an error that the command reads', async () => {
  await withEnv({ JSR_URL: undefined, SKMTC_REGISTRY_URL: 'https://example.com/r/' }, () => {
    assertThrows(
      () => toRegistryItemUrl({ packageName: 'gen-zod', version: '0.6.10' }),
      RegistryItemError,
      'SKMTC_REGISTRY_URL must have {name}'
    )
  })
})

Deno.test('toRegistryGenerator - refuses JSON that is not a registry item', () => {
  assertThrows(() => toRegistryGenerator({ item: { message: 'Not Found' }, ...asked }), RegistryItemError)
})

Deno.test('fetchRegistryItem - reads the item of the version asked for', async () => {
  const { urls, errors } = await withFetch(
    () => Response.json(item),
    async () => {
      const found = await fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' })
      assertEquals(found?.version, '0.6.10')
    }
  )

  assertEquals(urls.length, 1)
  assertEquals(errors, [])
})

Deno.test('fetchRegistryItem - a version the registry lacks is null, for the caller to read from JSR', async () => {
  const { errors } = await withFetch(
    () => new Response('404: Not Found', { status: 404 }),
    async () => {
      assertEquals(await fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.2.7' }), null)
    }
  )

  // Not a failure: the registry answered that it does not have the version.
  assertEquals(errors, [])
})

Deno.test('fetchRegistryItem - another scope is not asked for', async () => {
  const { urls } = await withFetch(
    () => Response.json(item),
    async () => {
      assertEquals(await fetchRegistryItem({ scopeName: '@acme', packageName: 'gen-zod', version: '0.6.10' }), null)
    }
  )

  assertEquals(urls, [])
})

Deno.test('fetchRegistryItem - another JSR registry is not asked for its packages', async () => {
  const { urls } = await withFetch(
    () => Response.json(item),
    async () => {
      assertEquals(await fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }), null)
    },
    { JSR_URL: 'http://localhost:8000/', SKMTC_REGISTRY_URL: undefined }
  )

  assertEquals(urls, [])
})

Deno.test('fetchRegistryItem - a registry that does not answer is null, and stderr names the URL and the reason', async () => {
  // JSR has the same published source, so a rate limit or an outage at the
  // registry must not stop a clone that worked before the registry.
  const refused = await withFetch(
    () => new Response('slow down', { status: 429, statusText: 'Too Many Requests' }),
    async () => {
      assertEquals(await fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }), null)
    }
  )
  const offline = await withFetch(
    () => {
      throw new TypeError('error sending request')
    },
    async () => {
      assertEquals(await fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }), null)
    }
  )

  assertEquals(refused.errors.length, 1)
  assertStringIncludes(refused.errors[0], 'gen-zod@0.6.10.json (429 Too Many Requests)')
  assertStringIncludes(refused.errors[0], 'Reading @skmtc/gen-zod@0.6.10 from JSR.')
  assertStringIncludes(offline.errors[0], 'gen-zod@0.6.10.json (error sending request)')
})

Deno.test('fetchRegistryItem - a body that is cut off is no answer, and the caller reads JSR', async () => {
  // The headers came, and the body stops: a timeout, or a closed connection.
  const cutOff = () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"name":'))
          controller.error(new Error('connection closed'))
        }
      })
    )
  const { errors } = await withFetch(cutOff, async () => {
    assertEquals(await fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }), null)
  })

  assertStringIncludes(errors[0], 'gen-zod@0.6.10.json (connection closed)')
})

Deno.test('fetchRegistryItem - a complete body that is not JSON throws', async () => {
  await withFetch(
    () => new Response('<html>'),
    async () => {
      await assertRejects(
        () => fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }),
        RegistryItemError,
        'it is not JSON.'
      )
    }
  )
})

Deno.test('fetchRegistryItem - a refused net permission is an error, not a read from JSR', async () => {
  // The user named a registry that the CLI may not reach. A read from JSR
  // would hide that.
  await withFetch(
    () => {
      throw new Deno.errors.NotCapable('Requires net access to "example.com:443"')
    },
    async () => {
      await assertRejects(
        () => fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }),
        RegistryItemError,
        '--allow-net=example.com'
      )
    },
    { JSR_URL: undefined, SKMTC_REGISTRY_URL: 'https://example.com/r/{name}.json' }
  )
})

Deno.test('fetchRegistryItem - a refused net permission for the default registry reads JSR', async () => {
  // A CLI that may reach only jsr.io cloned from JSR before the registry.
  const { errors } = await withFetch(
    () => {
      throw new Deno.errors.NotCapable('Requires net access to "raw.githubusercontent.com:443"')
    },
    async () => {
      assertEquals(await fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }), null)
    }
  )

  assertStringIncludes(errors[0], 'Reading @skmtc/gen-zod@0.6.10 from JSR.')
})

Deno.test('toRegistryItemUrl - the JSR host is compared without its case', async () => {
  await withEnv({ JSR_URL: 'https://JSR.IO/', SKMTC_REGISTRY_URL: undefined }, () => {
    assertEquals(
      toRegistryItemUrl({ packageName: 'gen-zod', version: '0.6.10' }),
      'https://raw.githubusercontent.com/skmtc/skmtc-generators/registry/r/gen-zod@0.6.10.json'
    )
  })
})

Deno.test('fetchRegistryItem - an item that the registry serves and that is wrong throws', async () => {
  // Wrong content is not an outage: reading JSR in its place would hide it.
  await withFetch(
    () => Response.json({ ...item, files: [{ target: '~/deno.json', content: '{}' }] }),
    async () => {
      await assertRejects(
        () => fetchRegistryItem({ scopeName: '@skmtc', packageName: 'gen-zod', version: '0.6.10' }),
        RegistryItemError
      )
    }
  )
})
