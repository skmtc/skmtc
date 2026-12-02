import { assertEquals } from '@std/assert'
import { FILE_SCOPE, NameClaims, type NameCandidate } from '@/context/NameClaims.ts'

type AskArgs = { scope: string; name: string; claimant: string }

/** A name in one scope, and that name with the counter. */
const toCandidate = ({ scope, name }: Omit<AskArgs, 'claimant'>) => (counter: number): NameCandidate => {
  const candidate = counter === 1 ? name : `${name}${counter}`

  return { name: candidate, slots: [{ scope, name: candidate }] }
}

/** The name a claimant gets, and the claimant that has the name it asked for. */
const claim = (claims: NameClaims, { scope, name, claimant }: AskArgs) => {
  const { candidate, clash } = claims.claim({ claimant, toCandidate: toCandidate({ scope, name }) })

  return clash === undefined ? { name: candidate.name } : { name: candidate.name, heldBy: clash.heldBy }
}

const take = (claims: NameClaims, { scope, name, claimant }: AskArgs) =>
  claims.take({ claimant, candidate: toCandidate({ scope, name })(1) })

Deno.test('NameClaims - the first claimant has the name, and each later one a counter from 2', () => {
  const claims = new NameClaims()

  assertEquals(claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'first' }), { name: 'Pet' })
  assertEquals(claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'second' }), {
    name: 'Pet2',
    heldBy: 'first'
  })
  assertEquals(claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'third' }), {
    name: 'Pet3',
    heldBy: 'first'
  })
})

Deno.test('NameClaims - a claimant gets the same name each time, and is told of the clash one time', () => {
  const claims = new NameClaims()

  claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'first' })
  claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'second' })

  assertEquals(claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'second' }), { name: 'Pet2' })
  assertEquals(claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'first' }), { name: 'Pet' })
})

Deno.test('NameClaims - a name with a counter that another claimant has is passed over', () => {
  const claims = new NameClaims()

  claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'first' })
  claim(claims, { scope: 'a.ts', name: 'Pet2', claimant: 'named Pet2' })

  // The trap: `Pet2` is the name of a model of its own.
  assertEquals(claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'second' }), {
    name: 'Pet3',
    heldBy: 'first'
  })
})

Deno.test('NameClaims - a name is claimed in its scope only, and a released scope has no names', () => {
  const claims = new NameClaims()

  claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'first' })

  assertEquals(claim(claims, { scope: 'b.ts', name: 'Pet', claimant: 'second' }), { name: 'Pet' })

  claims.release('a.ts')

  assertEquals(claim(claims, { scope: 'a.ts', name: 'Pet', claimant: 'third' }), { name: 'Pet' })
})

Deno.test('NameClaims - take gives a free name and no counter, so a counter passes over each name that was taken', () => {
  const claims = new NameClaims()
  const scope = 'a.ts'

  assertEquals(take(claims, { scope, name: 'Pet', claimant: 'Pet' }), true)
  // `pet` asks for a name that `Pet` has: it takes nothing.
  assertEquals(take(claims, { scope, name: 'Pet', claimant: 'pet' }), false)
  assertEquals(take(claims, { scope, name: 'Pet2', claimant: 'Pet2' }), true)
  // The claimant that has the name takes it again.
  assertEquals(take(claims, { scope, name: 'Pet', claimant: 'Pet' }), true)

  assertEquals(claim(claims, { scope, name: 'Pet', claimant: 'Pet' }), { name: 'Pet' })
  assertEquals(claim(claims, { scope, name: 'Pet', claimant: 'pet' }), { name: 'Pet3', heldBy: 'Pet' })
  assertEquals(claim(claims, { scope, name: 'Pet2', claimant: 'Pet2' }), { name: 'Pet2' })
})

Deno.test('NameClaims - a candidate is free only when each of its slots is: the name and the file', () => {
  const claims = new NameClaims()
  // The file of a name, compared with no case.
  const withFile = (name: string) => (counter: number): NameCandidate => {
    const candidate = counter === 1 ? name : `${name}${counter}`

    return {
      name: candidate,
      slots: [
        { scope: 'models', name: candidate },
        { scope: FILE_SCOPE, name: `models/${candidate.toLowerCase()}.java` }
      ]
    }
  }

  assertEquals(claims.claim({ claimant: 'SEGMENT', toCandidate: withFile('SEGMENT') }).counter, 1)

  // The names differ. The files are one file.
  const second = claims.claim({ claimant: 'Segment', toCandidate: withFile('Segment') })

  assertEquals(second.candidate.name, 'Segment2')
  assertEquals(second.clash, {
    slot: { scope: FILE_SCOPE, name: 'models/segment.java' },
    heldBy: 'SEGMENT'
  })
})
