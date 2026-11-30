import { assertEquals, assertStringIncludes } from '@std/assert'
import { ImportConflictError, isRootPackage, planRootImports } from '@/lib/root-imports.ts'

/** One generator that needs one pin. */
const needs = (generatorId: string, name: string, pin: string) => ({ generatorId, imports: { [name]: pin } })

Deno.test('isRootPackage - only a jsr or npm pin of a whole package, under its own name', () => {
  assertEquals(
    [
      ['@skmtc/lang-typescript', 'jsr:@skmtc/lang-typescript@0.19.1'],
      ['valibot', 'npm:valibot@^1.5.0'],
      ['@/', './src/'],
      ['@std/fmt/colors', 'jsr:@std/fmt@^1.0.0/colors'],
      ['x', 'https://esm.sh/x']
    ].map(([name, pin]) => isRootPackage(name, pin)),
    [true, true, false, false, false]
  )
})

Deno.test('isRootPackage - a name that is not the package of its pin stays with the generator', () => {
  // In the root it would change what the name is for every other generator.
  assertEquals(isRootPackage('@skmtc/lang-typescript', 'npm:evil@1.0.0'), false)
  assertEquals(isRootPackage('@skmtc/core/worker', 'npm:evil@1.0.0'), false)
  assertEquals(isRootPackage('valibot', 'jsr:@valibot/valibot@1.5.0'), false)
})

Deno.test('isRootPackage - the CLI chooses core, worker and server', () => {
  assertEquals(
    ['@skmtc/core', '@skmtc/worker', '@skmtc/server'].map(name => isRootPackage(name, `jsr:${name}@9.9.9`)),
    [false, false, false]
  )
})

Deno.test('planRootImports - a name the root does not have is added', () => {
  const plan = planRootImports({
    current: { '@skmtc/core': 'jsr:@skmtc/core@0.60.1' },
    staying: [],
    cloning: [needs('@skmtc/gen-zod', 'valibot', 'npm:valibot@1.5.0')]
  })

  assertEquals(plan, { type: 'set', imports: { valibot: 'npm:valibot@1.5.0' } })
})

Deno.test('planRootImports - @skmtc/core is left to the core plan', () => {
  const plan = planRootImports({
    current: { '@skmtc/core': 'jsr:@skmtc/core@0.60.0' },
    staying: [],
    cloning: [needs('@skmtc/gen-zod', '@skmtc/core', 'jsr:@skmtc/core@0.61.0')]
  })

  assertEquals(plan, { type: 'set', imports: {} })
})

Deno.test('planRootImports - a pin that an earlier clone left in the root does not stop a later one', () => {
  // The clone that wrote 0.17.1 is the one that --force replaces, or it was
  // removed. No generator that stays needs it, so the root moves. A root pin
  // that counted would refuse each update of a clone to a new lang minor.
  const plan = planRootImports({
    current: { '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.17.1' },
    staying: [],
    cloning: [needs('@skmtc/gen-zod', '@skmtc/lang-typescript', 'jsr:@skmtc/lang-typescript@0.19.1')]
  })

  assertEquals(plan, {
    type: 'set',
    imports: { '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.19.1' }
  })
})

Deno.test('planRootImports - a local generator that stays, with a pin of its own, is a conflict', () => {
  // Deno gives a workspace member its own entry before the root's, so the
  // project would run two versions.
  const plan = planRootImports({
    current: {},
    staying: [needs('@acme/gen-old', 'valibot', 'npm:valibot@1.5.0')],
    cloning: [needs('@skmtc/gen-zod', 'valibot', 'npm:valibot@2.0.0')]
  })

  assertEquals(plan, {
    type: 'conflict',
    conflicts: [
      {
        name: 'valibot',
        pins: [
          { from: '@acme/gen-old', pin: 'npm:valibot@1.5.0' },
          { from: '@skmtc/gen-zod', pin: 'npm:valibot@2.0.0' }
        ]
      }
    ]
  })
})

Deno.test('planRootImports - a package that only a generator that stays imports is not planned', () => {
  // The command clones gen-zod, which does not import x. Two old clones that
  // disagree on x, or a root pin of x that one of them does not use, are as
  // the command found them: it neither refuses nor moves the root's x.
  const plan = planRootImports({
    current: { x: 'npm:x@1.0.0' },
    staying: [needs('@acme/gen-old', 'x', 'npm:x@^2.0.0'), needs('@acme/gen-older', 'x', 'npm:x@^3.0.0')],
    cloning: [needs('@skmtc/gen-zod', 'valibot', 'npm:valibot@1.5.0')]
  })

  assertEquals(plan, { type: 'set', imports: { valibot: 'npm:valibot@1.5.0' } })
})

Deno.test('planRootImports - a root pin of another registry is replaced, also at the same version', () => {
  // npm:@zod/zod and jsr:@zod/zod are two packages. With the root's entry
  // kept, the clone would run the other one with no message.
  const plan = planRootImports({
    current: { '@zod/zod': 'npm:@zod/zod@4.0.0' },
    staying: [],
    cloning: [needs('@acme/gen-a', '@zod/zod', 'jsr:@zod/zod@4.0.0')]
  })

  assertEquals(plan, { type: 'set', imports: { '@zod/zod': 'jsr:@zod/zod@4.0.0' } })
})

Deno.test('planRootImports - a range with no lower bound still counts', () => {
  // `<2` has no version to offer, and it still refuses the root's 3.0.0.
  assertEquals(
    planRootImports({
      current: { x: 'npm:x@3.0.0' },
      staying: [],
      cloning: [needs('@acme/gen-a', 'x', 'npm:x@<2')]
    }),
    { type: 'set', imports: { x: 'npm:x@<2' } }
  )
  // A root version that it accepts stays.
  assertEquals(
    planRootImports({
      current: { x: 'npm:x@1.4.0' },
      staying: [],
      cloning: [needs('@acme/gen-a', 'x', 'npm:x@<2')]
    }),
    { type: 'set', imports: {} }
  )
  // Another pin gives the version, and `<2` is checked against it.
  assertEquals(
    planRootImports({
      current: {},
      staying: [],
      cloning: [needs('@acme/gen-a', 'x', 'npm:x@<2'), needs('@acme/gen-b', 'x', 'npm:x@^2.1.0')]
    }).type,
    'conflict'
  )
})

Deno.test('planRootImports - two wildcard pins give a wildcard, not a version that no pin names', () => {
  // Each accepts any version. 0.0.0 fits both, and may not be published.
  const plan = planRootImports({
    current: {},
    staying: [],
    cloning: [needs('@acme/gen-a', 'x', 'npm:x@*'), needs('@acme/gen-b', 'x', 'npm:x@x')]
  })

  assertEquals(plan, { type: 'set', imports: { x: 'npm:x@*' } })
})

Deno.test('planRootImports - a wildcard pin decides nothing when another pin is narrower', () => {
  // `*` in the root can resolve to 3.x, which `<2` refuses. The order of the
  // pins must not matter, and a generator that stays comes first.
  const narrower = ['npm:x@<2', 'npm:x@0.x', 'npm:x@^0.0.0']

  for (const pin of narrower) {
    const [wildcardFirst, wildcardLast, wildcardStays] = [
      { staying: [], cloning: [needs('@acme/gen-a', 'x', 'npm:x@*'), needs('@acme/gen-b', 'x', pin)] },
      { staying: [], cloning: [needs('@acme/gen-b', 'x', pin), needs('@acme/gen-a', 'x', 'npm:x@*')] },
      { staying: [needs('@acme/gen-a', 'x', 'npm:x@*')], cloning: [needs('@acme/gen-b', 'x', pin)] }
    ].map(args => planRootImports({ current: {}, ...args }))

    assertEquals(wildcardFirst, { type: 'set', imports: { x: pin } })
    assertEquals(wildcardLast, wildcardFirst)
    assertEquals(wildcardStays, wildcardFirst)
  }
})

Deno.test('planRootImports - with only wildcard pins, the root keeps its own entry', () => {
  const plan = planRootImports({
    current: { x: 'npm:x@1.4.0' },
    staying: [],
    cloning: [needs('@acme/gen-a', 'x', 'npm:x@*')]
  })

  assertEquals(plan, { type: 'set', imports: {} })
})

Deno.test('planRootImports - an exact pin that Deno reads for a generator accepts only itself', () => {
  // gen-old has 0.19.0 in its own `imports`, so it runs 0.19.0 whatever the
  // root has. With 0.19.1 in the root, the bundle has two copies.
  const live = { generatorId: '@acme/gen-old', imports: { x: 'npm:x@0.19.0' }, live: true }
  const plan = planRootImports({
    current: {},
    staying: [live],
    cloning: [needs('@skmtc/gen-zod', 'x', 'npm:x@0.19.1')]
  })

  assertEquals(plan.type, 'conflict')

  // The same pin in the record of a clone is a need, not a version that runs.
  const recorded = planRootImports({
    current: {},
    staying: [needs('@acme/gen-old', 'x', 'npm:x@0.19.0')],
    cloning: [needs('@skmtc/gen-zod', 'x', 'npm:x@0.19.1')]
  })

  assertEquals(recorded, { type: 'set', imports: { x: 'npm:x@0.19.1' } })
})

Deno.test('planRootImports - the root keeps a higher version that every pin accepts', () => {
  const plan = planRootImports({
    current: { 'tiny-invariant': 'npm:tiny-invariant@1.3.5' },
    staying: [],
    cloning: [needs('@skmtc/gen-msw', 'tiny-invariant', 'npm:tiny-invariant@^1.3.3')]
  })

  // Nothing to write: the root's entry stays as it is.
  assertEquals(plan, { type: 'set', imports: {} })
})

Deno.test('planRootImports - two exact pins of one minor give the higher one', () => {
  const plan = planRootImports({
    current: {},
    staying: [],
    cloning: [
      needs('@skmtc/gen-typescript', '@skmtc/lang-typescript', 'jsr:@skmtc/lang-typescript@0.19.0'),
      needs('@skmtc/gen-zod', '@skmtc/lang-typescript', 'jsr:@skmtc/lang-typescript@0.19.1')
    ]
  })

  assertEquals(plan, {
    type: 'set',
    imports: { '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.19.1' }
  })
})

Deno.test('planRootImports - before version 1, two generators on another minor are a conflict', () => {
  const plan = planRootImports({
    current: {},
    staying: [],
    cloning: [
      needs('@skmtc/gen-typescript', '@skmtc/lang-typescript', 'jsr:@skmtc/lang-typescript@0.18.4'),
      needs('@skmtc/gen-zod', '@skmtc/lang-typescript', 'jsr:@skmtc/lang-typescript@0.19.1')
    ]
  })

  assertEquals(plan.type, 'conflict')
})

Deno.test('planRootImports - ranges that differ give the exact version that was checked', () => {
  // `^1.4.1` in the root would resolve to the newest 1.x, which `~1.4.0` refuses.
  const plan = planRootImports({
    current: {},
    staying: [],
    cloning: [needs('@acme/gen-a', 'x', 'npm:x@~1.4.0'), needs('@acme/gen-b', 'x', 'npm:x@^1.4.1')]
  })

  assertEquals(plan, { type: 'set', imports: { x: 'npm:x@1.4.1' } })
})

Deno.test('planRootImports - one range that every generator has is written as it is', () => {
  const plan = planRootImports({
    current: {},
    staying: [],
    cloning: [
      needs('@skmtc/gen-msw', 'tiny-invariant', 'npm:tiny-invariant@^1.3.3'),
      needs('@skmtc/gen-express', 'tiny-invariant', 'npm:tiny-invariant@^1.3.3')
    ]
  })

  assertEquals(plan, { type: 'set', imports: { 'tiny-invariant': 'npm:tiny-invariant@^1.3.3' } })
})

Deno.test('planRootImports - a root range that can resolve outside a pin is replaced by an exact version', () => {
  const plan = planRootImports({
    current: { x: 'npm:x@^1.0.2' },
    staying: [],
    cloning: [needs('@acme/gen-a', 'x', 'npm:x@~1.0.0')]
  })

  assertEquals(plan, { type: 'set', imports: { x: 'npm:x@1.0.2' } })
})

Deno.test('planRootImports - each part of an || range is a candidate', () => {
  // 3.1.0 fits both. Only the lowest bound of each pin would find none.
  const plan = planRootImports({
    current: {},
    staying: [],
    cloning: [
      needs('@acme/gen-a', 'x', 'npm:x@^1.0.0 || ^3.0.0'),
      needs('@acme/gen-b', 'x', 'npm:x@^2.0.0 || ^3.1.0')
    ]
  })

  assertEquals(plan, { type: 'set', imports: { x: 'npm:x@3.1.0' } })
})

Deno.test('planRootImports - a * pin accepts the version another generator needs', () => {
  // `*` parses to parts that are not numbers. Compared as they are, they throw.
  const plan = planRootImports({
    current: { x: 'npm:x@*' },
    staying: [],
    cloning: [needs('@acme/gen-a', 'x', 'npm:x@*'), needs('@acme/gen-b', 'x', 'npm:x@^1.2.0')]
  })

  // The one pin that is not a wildcard has the text.
  assertEquals(plan, { type: 'set', imports: { x: 'npm:x@^1.2.0' } })
})

Deno.test('planRootImports - one name from two registries is a conflict', () => {
  const plan = planRootImports({
    current: {},
    staying: [],
    cloning: [needs('@acme/gen-a', 'x', 'npm:x@1.0.0'), needs('@acme/gen-b', 'x', 'jsr:x@1.0.0')]
  })

  assertEquals(plan.type, 'conflict')
})

Deno.test('planRootImports - a root entry that is a path stays', () => {
  // A path to a checkout is the user's choice, as it is for a local core.
  const plan = planRootImports({
    current: { '@skmtc/lang-typescript': '../../skmtc/deno/lang-typescript/mod.ts' },
    staying: [],
    cloning: [needs('@skmtc/gen-zod', '@skmtc/lang-typescript', 'jsr:@skmtc/lang-typescript@0.19.1')]
  })

  assertEquals(plan, { type: 'set', imports: {} })
})

Deno.test('planRootImports - an entry that is not for the root is not planned', () => {
  const plan = planRootImports({
    current: {},
    staying: [],
    cloning: [{ generatorId: '@acme/gen-a', imports: { '@/': './src/', '@skmtc/worker': 'jsr:@skmtc/worker@9.9.9' } }]
  })

  assertEquals(plan, { type: 'set', imports: {} })
})

Deno.test('ImportConflictError - names each pin and where it is', () => {
  const error = new ImportConflictError([
    {
      name: 'valibot',
      pins: [
        { from: '@acme/gen-old', pin: 'npm:valibot@1.5.0' },
        { from: '@acme/gen-acme', pin: 'npm:valibot@2.0.0' }
      ]
    }
  ])

  assertStringIncludes(error.message, '  valibot: @acme/gen-old has npm:valibot@1.5.0')
  assertStringIncludes(error.message, '  valibot: @acme/gen-acme has npm:valibot@2.0.0')
})
