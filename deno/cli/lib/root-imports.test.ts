import { assertEquals, assertStringIncludes } from '@std/assert'
import { ImportConflictError, isPackagePin, planRootImports } from '@/lib/root-imports.ts'

Deno.test('isPackagePin - only a jsr or npm pin of a whole package', () => {
  assertEquals(
    ['jsr:@skmtc/core@0.63.0', 'npm:valibot@^1.5.0', './src/', 'jsr:@std/fmt@^1.0.0/colors', 'https://esm.sh/x'].map(
      isPackagePin
    ),
    [true, true, false, false, false]
  )
})

Deno.test('planRootImports - a name the root does not have is added', () => {
  const plan = planRootImports({
    current: { '@skmtc/core': 'jsr:@skmtc/core@0.60.1' },
    adding: [{ generatorId: '@skmtc/gen-zod', imports: { valibot: 'npm:valibot@1.5.0' } }]
  })

  assertEquals(plan, { type: 'set', imports: { valibot: 'npm:valibot@1.5.0' } })
})

Deno.test('planRootImports - @skmtc/core is left to the core plan', () => {
  // Core is strict: an exact pin accepts only itself. planCorePin decides it.
  const plan = planRootImports({
    current: { '@skmtc/core': 'jsr:@skmtc/core@0.60.0' },
    adding: [{ generatorId: '@skmtc/gen-zod', imports: { '@skmtc/core': 'jsr:@skmtc/core@0.61.0' } }]
  })

  assertEquals(plan, { type: 'set', imports: {} })
})

Deno.test('planRootImports - the root moves to a higher patch of the same minor', () => {
  // Generators pin @skmtc/lang-* exactly, and the pins move with each release.
  // A clone a week later must not stop on the root's older patch.
  const plan = planRootImports({
    current: { '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.17.0' },
    adding: [
      {
        generatorId: '@skmtc/gen-zod',
        imports: { '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.17.1' }
      }
    ]
  })

  assertEquals(plan, {
    type: 'set',
    imports: { '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.17.1' }
  })
})

Deno.test('planRootImports - the root keeps a higher version that the clone accepts', () => {
  const plan = planRootImports({
    current: { 'tiny-invariant': 'npm:tiny-invariant@1.3.5' },
    adding: [{ generatorId: '@skmtc/gen-msw', imports: { 'tiny-invariant': 'npm:tiny-invariant@^1.3.3' } }]
  })

  // Nothing to write: the root's entry stays as it is.
  assertEquals(plan, { type: 'set', imports: {} })
})

Deno.test('planRootImports - before version 1, another minor is a conflict', () => {
  const plan = planRootImports({
    current: { '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.16.4' },
    adding: [
      {
        generatorId: '@skmtc/gen-zod',
        imports: { '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.17.1' }
      }
    ]
  })

  assertEquals(plan, {
    type: 'conflict',
    conflicts: [
      {
        name: '@skmtc/lang-typescript',
        pins: [
          { from: 'the project deno.json', pin: 'jsr:@skmtc/lang-typescript@0.16.4' },
          { from: '@skmtc/gen-zod', pin: 'jsr:@skmtc/lang-typescript@0.17.1' }
        ]
      }
    ]
  })
})

Deno.test('planRootImports - two clones in one command that disagree are a conflict', () => {
  const plan = planRootImports({
    current: {},
    adding: [
      { generatorId: '@skmtc/gen-zod', imports: { valibot: 'npm:valibot@1.5.0' } },
      { generatorId: '@acme/gen-acme', imports: { valibot: 'npm:valibot@2.0.0' } }
    ]
  })

  assertEquals(plan.type, 'conflict')
})

Deno.test('planRootImports - one name from two registries is a conflict', () => {
  const plan = planRootImports({
    current: { valibot: 'jsr:@valibot/valibot@1.5.0' },
    adding: [{ generatorId: '@skmtc/gen-zod', imports: { valibot: 'npm:valibot@1.5.0' } }]
  })

  assertEquals(plan.type, 'conflict')
})

Deno.test('planRootImports - a root entry that is a path stays', () => {
  // A path to a checkout is the user's choice, as it is for a local core.
  const plan = planRootImports({
    current: { '@skmtc/lang-typescript': '../../skmtc/deno/lang-typescript/mod.ts' },
    adding: [
      {
        generatorId: '@skmtc/gen-zod',
        imports: { '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.17.1' }
      }
    ]
  })

  assertEquals(plan, { type: 'set', imports: {} })
})

Deno.test('ImportConflictError - names each pin and where it is', () => {
  const error = new ImportConflictError([
    {
      name: 'valibot',
      pins: [
        { from: 'the project deno.json', pin: 'npm:valibot@1.5.0' },
        { from: '@acme/gen-acme', pin: 'npm:valibot@2.0.0' }
      ]
    }
  ])

  assertStringIncludes(error.message, '  valibot: the project deno.json has npm:valibot@1.5.0')
  assertStringIncludes(error.message, '  valibot: @acme/gen-acme has npm:valibot@2.0.0')
})
