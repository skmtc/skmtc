import { assertEquals } from '@std/assert'
import { ClonePins } from '@/lib/clone-pins.ts'

/** The pins of a published generator, one of each kind. */
const imports = {
  '@skmtc/core': 'jsr:@skmtc/core@0.63.4',
  '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.19.1',
  valibot: 'npm:valibot@1.5.0',
  '@skmtc/gen-typescript': 'jsr:@skmtc/gen-typescript@0.2.38',
  '@/': './src/',
  '@std/fmt/colors': 'jsr:@std/fmt@^1.0.0/colors',
  alias: 'npm:other@1.0.0',
  '@std/assert': 'jsr:@std/assert@^1.0.0'
}

/** Every name but the one that only the tests import. */
const isReferenced = (name: string) => name !== '@std/assert'

Deno.test('ClonePins - a package that the source imports goes to the root', () => {
  const { root } = new ClonePins({ imports, isReferenced })

  assertEquals(root, {
    '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.19.1',
    valibot: 'npm:valibot@1.5.0'
  })
})

Deno.test('ClonePins - every other pin is for the clone, each for its own reason', () => {
  const { own } = new ClonePins({ imports, isReferenced })

  assertEquals(own, {
    // The CLI chooses the core. The root has it, so the writer drops this one.
    '@skmtc/core': 'jsr:@skmtc/core@0.63.4',
    // A generator is in the stack only when the command adds it.
    '@skmtc/gen-typescript': 'jsr:@skmtc/gen-typescript@0.2.38',
    // A path is relative to the deno.json that has it.
    '@/': './src/',
    // Not a pin of a whole package.
    '@std/fmt/colors': 'jsr:@std/fmt@^1.0.0/colors',
    // In the root it would change what `alias` is for each other generator.
    alias: 'npm:other@1.0.0',
    // No specifier names it. It can be in use with none, so it is not lost.
    '@std/assert': 'jsr:@std/assert@^1.0.0'
  })
})

Deno.test('ClonePins - the record has what went to the root, and the core as its minor', () => {
  const { record } = new ClonePins({ imports, isReferenced })

  // An exact core in the record would stop each later clone on another patch.
  assertEquals(record, {
    '@skmtc/core': 'jsr:@skmtc/core@^0.63.4',
    '@skmtc/lang-typescript': 'jsr:@skmtc/lang-typescript@0.19.1',
    valibot: 'npm:valibot@1.5.0'
  })
})

Deno.test('ClonePins - the core is recorded when no specifier in the source names it', () => {
  // The record is of what the version needs, not of what its source spells out.
  const { record } = new ClonePins({ imports, isReferenced: name => name === 'valibot' })

  assertEquals(record, { '@skmtc/core': 'jsr:@skmtc/core@^0.63.4', valibot: 'npm:valibot@1.5.0' })
})

Deno.test('ClonePins - a core range stays as it is, and a version with no core has none', () => {
  const ranged = new ClonePins({ imports: { '@skmtc/core': 'jsr:@skmtc/core@^0.99.0' }, isReferenced })
  const none = new ClonePins({ imports: { valibot: 'npm:valibot@1.5.0' }, isReferenced })

  assertEquals(ranged.record, { '@skmtc/core': 'jsr:@skmtc/core@^0.99.0' })
  assertEquals(none.record, { valibot: 'npm:valibot@1.5.0' })
})
