import { assertStrictEquals } from '@std/assert/strict-equals'
// Pinned to the version `getPath` replaced.
// @deno-types="npm:@types/lodash-es@4.17.12/get.d.ts"
import lodashGet from 'npm:lodash-es@4.17.21/get.js'
import { getPath } from '@/helpers/getPath.ts'

type Case = [label: string, value: unknown, path: [string, ...string[]], expected: unknown]

/** Each case also holds for `lodash-es` `get`. */
const testCases = (kind: string, cases: Case[]): void => {
  Deno.test(`getPath - ${kind}`, async t => {
    for (const [label, value, path, expected] of cases) {
      await t.step(label, () => {
        assertStrictEquals(getPath(value, path), expected)
        assertStrictEquals(lodashGet(value, path), expected)
      })
    }
  })
}

const main = { name: 'main' }
const generator = { casing: 'camel' }
const stack = { title: 'Stack' }
const operation = { main }
const methods = { get: operation }

const settings = {
  enrichments: {
    '@scope/gen-operation': {
      '/v1.0/users/{id}': methods,
      '/files/a[0]': methods,
      _generator: generator
    },
    '@scope/gen-model': {
      User: operation,
      '#/components/schemas/User/properties/a~1b': operation
    },
    '@scope/gen-webhook': { 'user.created': { post: operation } },
    _stack: stack
  }
}

testCases('the paths GenerateContext passes', [
  ['the enrichments', settings, ['enrichments'], settings.enrichments],
  ['the stack', settings, ['enrichments', '_stack'], stack],
  ['a generator', settings, ['enrichments', '@scope/gen-operation', '_generator'], generator],
  [
    'an OpenAPI operation, with dots and braces in its path',
    settings,
    ['enrichments', '@scope/gen-operation', '/v1.0/users/{id}', 'get', 'main'],
    main
  ],
  [
    'an operation path with brackets',
    settings,
    ['enrichments', '@scope/gen-operation', '/files/a[0]', 'get', 'main'],
    main
  ],
  ['a model', settings, ['enrichments', '@scope/gen-model', 'User', 'main'], main],
  [
    'a deep model target',
    settings,
    ['enrichments', '@scope/gen-model', '#/components/schemas/User/properties/a~1b', 'main'],
    main
  ],
  [
    'a webhook',
    settings,
    ['enrichments', '@scope/gen-webhook', 'user.created', 'post', 'main'],
    main
  ],
  ['a block of variants', settings, ['enrichments', '@scope/gen-model', 'User'], operation]
])

testCases('a missing step', [
  ['no settings', undefined, ['enrichments', '_stack'], undefined],
  ['null settings', null, ['enrichments', '_stack'], undefined],
  ['an inherited name after a missing step', undefined, ['enrichments', 'constructor'], undefined],
  ['settings with no enrichments', {}, ['enrichments', '_stack'], undefined],
  ['no generator', settings, ['enrichments', '@scope/gen-none', 'User', 'main'], undefined],
  ['no subject', settings, ['enrichments', '@scope/gen-model', 'None', 'main'], undefined],
  ['no variant', settings, ['enrichments', '@scope/gen-model', 'User', 'other'], undefined],
  [
    'a dotted key is one key, not two steps',
    { enrichments: { user: { created: main } } },
    ['enrichments', 'user.created'],
    undefined
  ]
])

testCases('values that are not objects', [
  ['a null at the end', { enrichments: null }, ['enrichments'], null],
  ['a step from null', { enrichments: null }, ['enrichments', '_stack'], undefined],
  ['false at the end', { enrichments: { _stack: false } }, ['enrichments', '_stack'], false],
  ['zero at the end', { enrichments: { _stack: 0 } }, ['enrichments', '_stack'], 0],
  ['an empty string at the end', { enrichments: { _stack: '' } }, ['enrichments', '_stack'], ''],
  ['a step from a number', { enrichments: 1 }, ['enrichments', '_stack'], undefined],
  ['a step from a string reads its property', { enrichments: 'abc' }, ['enrichments', 'length'], 3],
  ['an array index', { enrichments: [main] }, ['enrichments', '0'], main]
])

testCases('names no object has', [
  ['a name no object has', { enrichments: {} }, ['enrichments', 'users'], undefined]
])

// `lodash-es` `get` reads inherited properties too, so these cases leave it out.
Deno.test('getPath - inherited properties are not read', async t => {
  const ownProto = JSON.parse('{"enrichments":{"__proto__":{"main":"own"}}}')

  const cases: Case[] = [
    ['constructor of an object', { enrichments: {} }, ['enrichments', 'constructor'], undefined],
    ['toString of an object', { enrichments: {} }, ['enrichments', 'toString'], undefined],
    ['__proto__ of an object', { enrichments: {} }, ['enrichments', '__proto__'], undefined],
    ['a step past an inherited name', { enrichments: {} }, ['enrichments', 'constructor', 'name'], undefined],
    ['an own constructor', { enrichments: { constructor: main } }, ['enrichments', 'constructor'], main],
    ['an own __proto__', ownProto, ['enrichments', '__proto__', 'main'], 'own']
  ]

  for (const [label, value, path, expected] of cases) {
    await t.step(label, () => {
      assertStrictEquals(getPath(value, path), expected)
    })
  }
})
