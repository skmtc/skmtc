import { assertEquals } from '@std/assert/equals'
// Pinned to the version `isDeepEqual` replaced.
// @deno-types="npm:@types/lodash-es@4.17.12/isEqual.d.ts"
import lodashIsEqual from 'npm:lodash-es@4.17.21/isEqual.js'
import { OasInteger } from '@/oas/integer/Integer.ts'
import { OasString } from '@/oas/string/String.ts'
import { isDeepEqual } from '@/helpers/isDeepEqual.ts'
import { Present } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'

type Case = [label: string, left: unknown, right: unknown, expected: boolean]

/** Each case holds in both directions, and `lodash-es` `isEqual` gives the same answer. */
const testCases = (kind: string, cases: Case[]): void => {
  Deno.test(`isDeepEqual - ${kind}`, async t => {
    for (const [label, left, right, expected] of cases) {
      await t.step(label, () => {
        assertEquals([isDeepEqual(left, right), isDeepEqual(right, left)], [expected, expected])
        assertEquals([lodashIsEqual(left, right), lodashIsEqual(right, left)], [expected, expected])
      })
    }
  })
}

testCases('plain objects', [
  ['two empty objects', {}, {}, true],
  ['the same keys and values', { a: 1, b: 'x' }, { a: 1, b: 'x' }, true],
  ['the same keys in another order', { a: 1, b: 2 }, { b: 2, a: 1 }, true],
  ['nested keys in another order', { a: { b: 1, c: 2 } }, { a: { c: 2, b: 1 } }, true],
  ['another value', { a: 1 }, { a: 2 }, false],
  ['another key', { a: 1 }, { b: 1 }, false],
  ['one more key', { a: 1 }, { a: 1, b: 2 }, false],
  [
    'no prototype against an object literal',
    Object.assign(Object.create(null), { a: 1 }),
    { a: 1 },
    true
  ],
  [
    'an own `constructor` key with equal values',
    { constructor: { a: 1 } },
    { constructor: { a: 1 } },
    true
  ],
  [
    'an own `constructor` key with other values',
    { constructor: { a: 1 } },
    { constructor: { a: 2 } },
    false
  ],
  ['an own `constructor` key against a missing one', { constructor: 1 }, {}, false],
  ['an empty object against null', {}, null, false],
  ['an empty object against undefined', {}, undefined, false]
])

testCases('undefined against a missing key', [
  ['an undefined value against a missing key', { a: undefined }, {}, false],
  ['an undefined value on both sides', { a: undefined }, { a: undefined }, true],
  ['undefined under two different keys', { a: 1, b: undefined }, { a: 1, c: undefined }, false],
  ['nested', { a: { b: undefined } }, { a: {} }, false],
  ['an undefined value against null', { a: undefined }, { a: null }, false]
])

const sparse = new Array<number | undefined>(2)
sparse[1] = 2

testCases('arrays', [
  ['two empty arrays', [], [], true],
  ['the same items', [1, 'x', null], [1, 'x', null], true],
  ['the items in another order', [1, 2], [2, 1], false],
  ['another length', [1], [1, 2], false],
  ['another length, the extra item undefined', [1], [1, undefined], false],
  ['a hole against undefined', sparse, [undefined, 2], true],
  ['a hole against a value', sparse, [1, 2], false],
  ['a property that is not an index', Object.assign([1], { a: 1 }), [1], true],
  ['an array against an object with the same keys', [1], { 0: 1 }, false],
  ['an empty array against an empty object', [], {}, false],
  ['arrays of objects', [{ a: 1 }, { b: 2 }], [{ a: 1 }, { b: 2 }], true],
  ['arrays of objects with another value', [{ a: 1 }], [{ a: 2 }], false]
])

testCases('nested values', [
  ['equal at depth', { a: [{ b: { c: [1, 2] } }] }, { a: [{ b: { c: [1, 2] } }] }, true],
  ['another value at depth', { a: [{ b: { c: [1, 2] } }] }, { a: [{ b: { c: [1, 3] } }] }, false],
  ['another type at depth', { a: [{ b: 1 }] }, { a: [{ b: '1' }] }, false],
  ['one object in two places against two copies', toShared(), [{ a: 1 }, { a: 1 }], true],
  ['shared objects in other places on each side', toSharedAt(0, 1, 0), toSharedAt(0, 1, 1), true]
])

testCases('NaN', [
  ['NaN against NaN', NaN, NaN, true],
  ['nested NaN', { a: [NaN] }, { a: [NaN] }, true],
  ['NaN against a number', NaN, 0, false],
  ['NaN against undefined', NaN, undefined, false],
  ['NaN against a string', NaN, 'NaN', false],
  ['NaN against an object', NaN, {}, false]
])

const symbol = Symbol('a')

testCases('primitives', [
  ['equal strings', 'a', 'a', true],
  ['different strings', 'a', 'b', false],
  ['equal numbers', 1, 1, true],
  ['zero against negative zero', 0, -0, true],
  ['equal big integers', 1n, 1n, true],
  ['null against null', null, null, true],
  ['undefined against undefined', undefined, undefined, true],
  ['the same symbol', symbol, symbol, true],
  ['two symbols', Symbol('a'), Symbol('a'), false]
])

testCases('primitives of different types', [
  ['a number against a string', 1, '1', false],
  ['zero against false', 0, false, false],
  ['one against true', 1, true, false],
  ['an empty string against false', '', false, false],
  ['an empty string against zero', '', 0, false],
  ['null against undefined', null, undefined, false],
  ['null against zero', null, 0, false],
  ['a number against a big integer', 1, 1n, false],
  ['a string against an array of it', 'a', ['a'], false]
])

const transform = () => 1

testCases('functions', [
  ['the same function', { transform }, { transform }, true],
  ['two functions with one body', { transform: () => 1 }, { transform: () => 1 }, false],
  ['a function against an object', transform, {}, false]
])

class Named {
  #hidden: number
  constructor(
    public name: string,
    hidden = 0
  ) {
    this.#hidden = hidden
  }
  get hidden(): number {
    return this.#hidden
  }
}

class Renamed {
  constructor(public name: string) {}
}

testCases('class instances', [
  ['one class with equal fields', new Named('a'), new Named('a'), true],
  ['one class with another field', new Named('a'), new Named('b'), false],
  ['one class that differs only in a private field', new Named('a', 1), new Named('a', 2), true],
  ['two classes with equal fields', new Named('a'), new Renamed('a'), false],
  ['an instance against an object literal', new Renamed('a'), { name: 'a' }, false],
  ['equal schemas', new OasString({ ...fillers.OasString, title: new Present('a') }), new OasString({ ...fillers.OasString, title: new Present('a') }), true],
  [
    'schemas with another keyword',
    new OasString({ ...fillers.OasString, minLength: new Present(1) }),
    new OasString({ ...fillers.OasString, minLength: new Present(2) }),
    false
  ],
  ['schemas of two types', new OasString({ ...fillers.OasString, title: new Present('a') }), new OasInteger({ ...fillers.OasInteger, title: new Present('a') }), false],
  [
    'records of schemas, one under a `constructor` name',
    { constructor: new OasString(fillers.OasString) },
    { constructor: new OasString(fillers.OasString) },
    true
  ]
])

testCases('symbol and non-enumerable keys', [
  ['equal symbol keys', { [symbol]: 1 }, { [symbol]: 1 }, true],
  ['another value under a symbol key', { [symbol]: 1 }, { [symbol]: 2 }, false],
  ['a symbol key against a missing one', { [symbol]: 1 }, {}, false],
  ['a non-enumerable key', Object.defineProperty({}, 'a', { value: 1 }), {}, true]
])

testCases('dates and regular expressions', [
  ['equal dates', new Date('2026-01-01'), new Date('2026-01-01'), true],
  ['different dates', new Date('2026-01-01'), new Date('2026-01-02'), false],
  ['two invalid dates', new Date('x'), new Date('y'), true],
  ['a date against its time', new Date(0), 0, false],
  ['a date against an empty object', new Date(0), {}, false],
  ['equal regular expressions', /a/g, /a/g, true],
  ['other flags', /a/g, /a/i, false],
  ['another pattern', /a/, /b/, false]
])

testCases('maps and sets', [
  ['equal sets in another order', new Set([1, 2]), new Set([2, 1]), true],
  ['sets of equal objects', new Set([{ a: 1 }]), new Set([{ a: 1 }]), true],
  ['different sets', new Set([1]), new Set([2]), false],
  ['sets of two sizes', new Set([1]), new Set([1, 2]), false],
  [
    'one item matched only once',
    new Set([{ a: 1 }, { a: 1 }]),
    new Set([{ a: 1 }, { a: 2 }]),
    false
  ],
  [
    'equal maps in another order',
    new Map([
      ['a', 1],
      ['b', 2]
    ]),
    new Map([
      ['b', 2],
      ['a', 1]
    ]),
    true
  ],
  ['maps with another value', new Map([['a', 1]]), new Map([['a', 2]]), false],
  ['maps with another key', new Map([['a', 1]]), new Map([['b', 1]]), false],
  ['a set against an array', new Set([1]), [1], false],
  ['an empty map against an empty set', new Map(), new Set(), false],
  ['two weak maps', new WeakMap(), new WeakMap(), false]
])

testCases('typed arrays', [
  ['equal bytes', new Uint8Array([1, 2]), new Uint8Array([1, 2]), true],
  ['another byte', new Uint8Array([1, 2]), new Uint8Array([1, 3]), false],
  ['another length', new Uint8Array([1]), new Uint8Array([1, 0]), false],
  ['two element types', new Uint8Array([1]), new Int8Array([1]), false],
  ['equal floats with NaN', new Float64Array([NaN, 0]), new Float64Array([NaN, -0]), true],
  ['a typed array against an array', new Uint8Array([1]), [1], false]
])

testCases('boxed primitives', [
  ['equal numbers', new Number(1), new Number(1), true],
  ['different numbers', new Number(1), new Number(2), false],
  ['equal booleans', new Boolean(false), new Boolean(false), true],
  ['different booleans', new Boolean(false), new Boolean(true), false],
  ['equal strings', new String('a'), new String('a'), true],
  ['different strings', new String('a'), new String('b'), false],
  ['two boxes of one big integer', Object(1n), Object(1n), false],
  ['a regular expression against a string of it', /a/, new String('/a/'), false]
])

testCases('errors', [
  ['one name and message', new TypeError('a'), new TypeError('a'), true],
  ['another message', new Error('a'), new Error('b'), false],
  ['another name', new TypeError('a'), new RangeError('a'), false]
])

/** `lodash-es` `isEqual` reads inside these, and no caller compares them. */
Deno.test('isDeepEqual - kinds equal to themselves only, unlike lodash', () => {
  const pairs: [unknown, unknown][] = [
    [new ArrayBuffer(1), new ArrayBuffer(1)],
    [new DataView(new ArrayBuffer(1)), new DataView(new ArrayBuffer(1))],
    [Object(symbol), Object(symbol)],
    [new Number(1), 1]
  ]

  for (const [left, right] of pairs) {
    assertEquals([isDeepEqual(left, left), isDeepEqual(left, right)], [true, false])
    assertEquals(lodashIsEqual(left, right), true)
  }
})

testCases('cycles', [
  ['two equal cyclic objects', toCycle(1), toCycle(1), true],
  ['two cyclic objects with another value', toCycle(1), toCycle(2), false],
  ['two equal cyclic arrays', toCyclicArray(), toCyclicArray(), true],
  ['a cycle against a finite copy', toCycle(1), { value: 1, self: { value: 1 } }, false],
  ['cycles of two lengths', toCycle(1), toLongCycle(1), false]
])

function toShared(): unknown[] {
  const shared = { a: 1 }
  return [shared, shared]
}

/** An array of two equal objects, taken at the indices in `order`. */
function toSharedAt(...order: (0 | 1)[]): unknown[] {
  const shared = [{ a: 1 }, { a: 1 }]
  return order.map(index => shared[index])
}

type Cycle = { value: number; self?: Cycle }

function toCycle(value: number): Cycle {
  const cycle: Cycle = { value }
  cycle.self = cycle
  return cycle
}

function toLongCycle(value: number): Cycle {
  const first: Cycle = { value }
  first.self = { value, self: first }
  return first
}

function toCyclicArray(): unknown[] {
  const array: unknown[] = [1]
  array.push(array)
  return array
}
