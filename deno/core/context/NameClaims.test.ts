import { assertEquals } from '@std/assert'
import { NameClaims } from '@/context/NameClaims.ts'

Deno.test('NameClaims - the first claimant has the name, and each later one a counter from 2', () => {
  const claims = new NameClaims()

  assertEquals(claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'first' }), { name: 'Pet' })
  assertEquals(claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'second' }), {
    name: 'Pet2',
    heldBy: 'first'
  })
  assertEquals(claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'third' }), {
    name: 'Pet3',
    heldBy: 'first'
  })
})

Deno.test('NameClaims - a claimant gets the same name each time, and is told of the clash one time', () => {
  const claims = new NameClaims()

  claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'first' })
  claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'second' })

  assertEquals(claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'second' }), { name: 'Pet2' })
  assertEquals(claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'first' }), { name: 'Pet' })
})

Deno.test('NameClaims - a name with a counter that another claimant has is passed over', () => {
  const claims = new NameClaims()

  claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'first' })
  claims.claim({ scope: 'a.ts', name: 'Pet2', claimant: 'named Pet2' })

  // The trap: `Pet2` is the name of a model of its own.
  assertEquals(claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'second' }), {
    name: 'Pet3',
    heldBy: 'first'
  })
})

Deno.test('NameClaims - a name is claimed in its scope only, and a released scope has no names', () => {
  const claims = new NameClaims()

  claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'first' })

  assertEquals(claims.claim({ scope: 'b.ts', name: 'Pet', claimant: 'second' }), { name: 'Pet' })

  claims.release('a.ts')

  assertEquals(claims.claim({ scope: 'a.ts', name: 'Pet', claimant: 'third' }), { name: 'Pet' })
})

Deno.test('NameClaims - take gives a free name and no counter, so a counter passes over each name that was taken', () => {
  const claims = new NameClaims()
  const scope = 'a.ts'

  claims.take({ scope, name: 'Pet', claimant: 'Pet' })
  // `pet` asks for a name that `Pet` has: it takes nothing.
  claims.take({ scope, name: 'Pet', claimant: 'pet' })
  claims.take({ scope, name: 'Pet2', claimant: 'Pet2' })

  assertEquals(claims.claim({ scope, name: 'Pet', claimant: 'Pet' }), { name: 'Pet' })
  assertEquals(claims.claim({ scope, name: 'Pet', claimant: 'pet' }), { name: 'Pet3', heldBy: 'Pet' })
  assertEquals(claims.claim({ scope, name: 'Pet2', claimant: 'Pet2' }), { name: 'Pet2' })
})
