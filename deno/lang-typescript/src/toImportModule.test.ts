import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { assertEquals, assertThrows } from '@std/assert'
import { toImportModule, toRenderedModule } from '@/src/toImportModule.ts'

const flat = [
  { rootPath: 'packages/types', moduleName: '@company/types' },
  { rootPath: 'packages/client', moduleName: '@company/client' }
]

Deno.test('toImportModule: a target under no package is written as given', () => {
  // A bare specifier — the import is not an artifact at all.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('packages/client/src/api.ts'),
      module: 'zod',
      packages: flat
    }),
    'zod'
  )
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('packages/client/src/api.ts'),
      module: '@tanstack/react-query',
      packages: flat
    }),
    '@tanstack/react-query'
  )
  // A project without packages: the generator's workspace-root `@/` is what
  // the consumer's tsconfig maps to basePath, so it stays.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('@/api.ts'),
      module: '@/types/User.ts',
      packages: undefined
    }),
    '@/types/User.ts'
  )
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('src/index.ts'),
      module: 'src/utils.ts',
      packages: []
    }),
    'src/utils.ts'
  )
})

Deno.test('toImportModule: a target in the same package is @/ from the package root', () => {
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('packages/types/src/index.ts'),
      module: '@/packages/types/models/User.ts',
      packages: flat
    }),
    '@/models/User.ts'
  )
})

Deno.test("toImportModule: a target in another package is that package's moduleName", () => {
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('packages/client/src/api.ts'),
      module: '@/packages/types/models/User.ts',
      packages: flat
    }),
    '@company/types'
  )
})

Deno.test('toImportModule: a package without a moduleName cannot be imported from outside', () => {
  assertThrows(
    () =>
      toImportModule({
        destinationPath: normalizeWorkspacePath('apps/web/src/main.ts'),
        module: '@/packages/types/models/User.ts',
        packages: [{ rootPath: 'packages/types' }]
      }),
    Error,
    "Package root 'packages/types' has no moduleName, but '@/apps/web/src/main.ts' imports '@/packages/types/models/User.ts' from outside it. Set moduleName on that root in settings.packages."
  )
})

const nested = [
  { rootPath: 'packages/sdk/src/models', moduleName: '@company/sdk/models' },
  { rootPath: 'packages/sdk/src/client', moduleName: '@company/sdk/client' },
  { rootPath: 'packages/sdk/src', moduleName: '@company/sdk' },
  { rootPath: 'apps/api/src', moduleName: '@company/api' }
]

Deno.test('toImportModule: inside the package, every file shares one @ rooted at the outermost root', () => {
  // Across subpaths: client → models.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('packages/sdk/src/client/getUser.ts'),
      module: '@/packages/sdk/src/models/User.ts',
      packages: nested
    }),
    '@/models/User.ts'
  )
  // From a subpath up to the package root.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('packages/sdk/src/models/User.ts'),
      module: '@/packages/sdk/src/config.ts',
      packages: nested
    }),
    '@/config.ts'
  )
})

Deno.test('toImportModule: outside the package, a target is the innermost moduleName', () => {
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('apps/api/src/routes/users.ts'),
      module: '@/packages/sdk/src/models/User.ts',
      packages: nested
    }),
    '@company/sdk/models'
  )
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('apps/api/src/routes/users.ts'),
      module: '@/packages/sdk/src/config.ts',
      packages: nested
    }),
    '@company/sdk'
  )
})

Deno.test('toImportModule: a directory import of a root is that root — its barrel', () => {
  // Outside the package: the subpath's own name, and the package's.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('apps/api/src/routes/users.ts'),
      module: '@/packages/sdk/src/models',
      packages: nested
    }),
    '@company/sdk/models'
  )
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('apps/api/src/routes/users.ts'),
      module: '@/packages/sdk/src',
      packages: nested
    }),
    '@company/sdk'
  )
  // Inside the package: the subpath folder behind the package alias.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('packages/sdk/src/client/getUser.ts'),
      module: '@/packages/sdk/src/models',
      packages: nested
    }),
    '@/models'
  )
})

Deno.test('toImportModule: a package file cannot import a workspace-root path under no package', () => {
  assertThrows(
    () =>
      toImportModule({
        destinationPath: normalizeWorkspacePath('packages/sdk/src/client/getUser.ts'),
        module: '@/shared/util.ts',
        packages: nested
      }),
    Error,
    "'@/packages/sdk/src/client/getUser.ts' is in package root 'packages/sdk/src' but imports '@/shared/util.ts', which is under no package root"
  )
  // Outside every package, the workspace-root spelling is the consumer's own alias.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('apps/web/src/main.ts'),
      module: '@/shared/util.ts',
      packages: nested
    }),
    '@/shared/util.ts'
  )
  // A bare specifier is not a workspace path and always passes through.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('packages/sdk/src/client/getUser.ts'),
      module: 'zod',
      packages: nested
    }),
    'zod'
  )
})

Deno.test('toImportModule: a bare string is a specifier even when a root shares its first segment', () => {
  // `register` leaves a bare string as a specifier; render must not read the
  // same string as a path and re-key it through a package root.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('@/app/x.ts'),
      module: 'packages/types/models/User.ts',
      packages: flat
    }),
    'packages/types/models/User.ts'
  )
})

Deno.test('toImportModule: a subpath needs its own moduleName to be imported from outside', () => {
  assertThrows(
    () =>
      toImportModule({
        destinationPath: normalizeWorkspacePath('apps/api/src/routes/users.ts'),
        module: '@/packages/sdk/src/models/User.ts',
        packages: [
          { rootPath: 'packages/sdk/src', moduleName: '@company/sdk' },
          { rootPath: 'packages/sdk/src/models' }
        ]
      }),
    Error,
    "a nested root is a subpath export and needs its own name, like '@company/sdk/models'."
  )
})

Deno.test('toImportModule: the three path sources may spell the workspace root differently', () => {
  // rootPath as written in config (`./`), destinationPath as std-normalized
  // File.path (no prefix), module as the generator wrote it (`./` or `@/`).
  const packages = [
    { rootPath: './packages/sdk/src', moduleName: '@company/sdk' },
    {
      rootPath: './packages/sdk/src/models',
      moduleName: '@company/sdk/models'
    }
  ]

  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('packages/sdk/src/client/getUser.ts'),
      module: './packages/sdk/src/models/User.ts',
      packages
    }),
    '@/models/User.ts'
  )
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('apps/api/src/routes/users.ts'),
      module: '@/packages/sdk/src/models/User.ts',
      packages
    }),
    '@company/sdk/models'
  )
})

Deno.test('toImportModule: a moduleName that ends with /* names each file of the root', () => {
  const packages = [
    { rootPath: 'packages/models/src', moduleName: '@company/models/*' },
    { rootPath: 'apps/api/src', moduleName: '@company/api' }
  ]

  // Outside the package: the file's path below the root, without its last extension.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('apps/api/src/routes/users.ts'),
      module: '@/packages/models/src/user.generated.ts',
      packages
    }),
    '@company/models/user.generated'
  )
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('apps/api/src/routes/users.ts'),
      module: '@/packages/models/src/billing/invoice.ts',
      packages
    }),
    '@company/models/billing/invoice'
  )
  // Inside the package the alias is the same as for any other root.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('packages/models/src/account.generated.ts'),
      module: '@/packages/models/src/user.generated.ts',
      packages
    }),
    '@/user.generated.ts'
  )
})

Deno.test('toImportModule: a directory import of a /* root is the package name', () => {
  const packages = [
    {
      rootPath: 'packages/models/src',
      moduleName: '@company/models/*'
    }
  ]

  // The root folder is its barrel. It has no file to name, so no subpath.
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('apps/api/src/routes/users.ts'),
      module: '@/packages/models/src',
      packages
    }),
    '@company/models'
  )
  assertEquals(
    toImportModule({
      destinationPath: normalizeWorkspacePath('apps/api/src/routes/users.ts'),
      module: './packages/models/src/',
      packages
    }),
    '@company/models'
  )
})

Deno.test('toRenderedModule: with no imports setting, a file import is the alias', () => {
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('@/client/getUser.ts'),
      module: '@/models/User.ts',
      packages: undefined
    }),
    '@/models/User.ts'
  )
})

Deno.test('toRenderedModule: a relative import starts at the folder of the importing file', () => {
  const imports = { style: 'relative' as const }

  // A folder up, and into another.
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('@/client/runs/getRun.ts'),
      module: '@/client/types/run.ts',
      packages: undefined,
      imports
    }),
    '../types/run.ts'
  )
  // The same folder: `./`, which a bare name would not be.
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('@/client/getRun.ts'),
      module: '@/client/run.ts',
      packages: undefined,
      imports
    }),
    './run.ts'
  )
  // A folder below.
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('@/client/getRun.ts'),
      module: '@/client/types/run.ts',
      packages: undefined,
      imports
    }),
    './types/run.ts'
  )
  // No folder in common but the root.
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('@/a/b/c.ts'),
      module: '@/d.ts',
      packages: undefined,
      imports
    }),
    '../../d.ts'
  )
})

Deno.test('toRenderedModule: the extension setting replaces the last extension only', () => {
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('@/client/runs/getRun.ts'),
      module: '@/client/types/run.generated.ts',
      packages: undefined,
      imports: { style: 'relative', extension: '.js' }
    }),
    '../types/run.generated.js'
  )
  // An alias keeps its form and takes the extension.
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('@/client/getRun.ts'),
      module: '@/models/User.tsx',
      packages: undefined,
      imports: { extension: '' }
    }),
    '@/models/User'
  )
})

Deno.test('toRenderedModule: the imports setting leaves a module name as it is', () => {
  const imports = { style: 'relative' as const, extension: '.js' }

  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('@/a.ts'),
      module: 'zod/v4',
      packages: undefined,
      imports
    }),
    'zod/v4'
  )
  // A file of another package is imported by the name of that package.
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('packages/client/src/api.ts'),
      module: './packages/types/models/User.ts',
      packages: flat,
      imports
    }),
    '@company/types'
  )
})

Deno.test('toRenderedModule: a relative import in a package is the same as from the workspace root', () => {
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('./packages/client/src/calls/getUser.ts'),
      module: './packages/client/src/models/User.ts',
      packages: flat,
      imports: { style: 'relative', extension: '.js' }
    }),
    '../models/User.js'
  )
})

Deno.test('toRenderedModule: only a TypeScript extension is replaced', () => {
  const imports = { style: 'relative' as const, extension: '.js' }
  const from = '@/client/getRun.ts'

  const render = (module: string) =>
    toRenderedModule({ destinationPath: normalizeWorkspacePath(from), module, packages: undefined, imports })

  assertEquals(render('@/client/run.tsx'), './run.js')
  assertEquals(render('@/client/run.mts'), './run.js')
  // A file of another kind is not built to `.js`.
  assertEquals(render('@/client/pets.json'), './pets.json')
  assertEquals(render('@/client/pets.css'), './pets.css')
  // A dot in a name is not an extension.
  assertEquals(render('@/lib/api.client'), '../lib/api.client')
  // A folder.
  assertEquals(render('@/models'), '../models')
  assertEquals(render('@/client'), '.')
})

Deno.test('toRenderedModule: a moduleName that starts with @/ is still the name of another package', () => {
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('packages/client/src/api.ts'),
      module: './packages/types/models/User.ts',
      packages: [
        { rootPath: 'packages/types', moduleName: '@/sdk' },
        { rootPath: 'packages/client', moduleName: '@company/client' }
      ],
      imports: { style: 'relative', extension: '.js' }
    }),
    '@/sdk'
  )
})

Deno.test('toRenderedModule: a doubled slash in a path is one slash', () => {
  assertEquals(
    toRenderedModule({
      destinationPath: normalizeWorkspacePath('@/client//a.ts'),
      module: '@/client/b.ts',
      packages: undefined,
      imports: { style: 'relative' }
    }),
    './b.ts'
  )
})
