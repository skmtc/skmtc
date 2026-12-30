import { nothing, Present } from '@skmtc/core/Nothing'
import { assertEquals } from '@std/assert'
import { ErlangCase } from '@/src/ErlangCase.ts'
import { ErlangClause } from '@/src/ErlangClause.ts'
import { ErlangComment } from '@/src/ErlangComment.ts'
import { ErlangDoc } from '@/src/ErlangDoc.ts'
import { ErlangExport } from '@/src/ErlangExport.ts'
import { ErlangAssociation, ErlangExactAssociation } from '@/src/ErlangAssociation.ts'
import { ErlangCall, ErlangRemoteCall } from '@/src/ErlangCall.ts'
import { ErlangFunRef, ErlangRemoteFunRef } from '@/src/ErlangFunRef.ts'
import { ErlangLocalType } from '@/src/ErlangLocalType.ts'
import { ErlangMap, ErlangMapUpdate } from '@/src/ErlangMap.ts'
import { ErlangRemoteType } from '@/src/ErlangRemoteType.ts'
import { ErlangTuple } from '@/src/ErlangTuple.ts'
import { ErlangFun } from '@/src/ErlangFun.ts'
import { ErlangFunction, ErlangParameter } from '@/src/ErlangFunction.ts'
import { ErlangIndented } from '@/src/ErlangIndented.ts'
import { createFunction } from '@/src/createIdentifier.ts'

Deno.test('ErlangIndented puts four spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new ErlangIndented('a\n\nb')}`, '    a\n\n    b')
})

Deno.test('ErlangComment renders each line as a comment, and nothing for no text', () => {
  assertEquals(
    `${new ErlangComment(new Present('The id.\n\nIt never changes. '))}`,
    '%% The id.\n%%\n%% It never changes.\n',
  )
  assertEquals(`${new ErlangComment(nothing)}`, '')
  assertEquals(`${new ErlangComment(new Present('  '))}`, '')
})

Deno.test('ErlangComment keeps the indent of a line, so a nested list stays nested', () => {
  assertEquals(
    `${new ErlangComment(new Present('Steps:\n- one\n  - sub\n   \nend'))}`,
    '%% Steps:\n%% - one\n%%   - sub\n%%\n%% end\n',
  )
})

Deno.test('ErlangDoc renders a doc attribute, and nothing for no text', () => {
  assertEquals(
    `${new ErlangDoc({ text: new Present('An "order".\nIt has items.') })}`,
    '-doc "An \\"order\\".\\nIt has items.".\n',
  )
  assertEquals(
    `${new ErlangDoc({ text: new Present('Orders.'), attribute: 'moduledoc' })}`,
    '-moduledoc "Orders.".\n',
  )
  assertEquals(`${new ErlangDoc({ text: nothing })}`, '')
  assertEquals(`${new ErlangDoc({ text: new Present(' ') })}`, '')
})

Deno.test('ErlangClause puts its body one level below its head', () => {
  assertEquals(
    `${new ErlangClause({ head: '<<"pending">>', body: 'pending' })}`,
    '<<"pending">> ->\n    pending',
  )
})

Deno.test('ErlangCase separates its clauses and leaves out an absent one', () => {
  const expression = new ErlangCase({
    subject: 'Json',
    clauses: [
      new ErlangClause({ head: '<<"pending">>', body: 'pending' }),
      nothing,
      new ErlangClause({ head: 'null', body: 'null' }),
    ],
  })

  assertEquals(
    `${expression}`,
    `case Json of
    <<"pending">> ->
        pending;
    null ->
        null
end`,
  )
})

Deno.test('ErlangFun nests to any depth', () => {
  const inner = new ErlangFun([new ErlangClause({ head: '(_, _, Map1)', body: 'Map1' })])

  const outer = new ErlangFun([
    new ErlangClause({ head: '(<<"gift">>, Value, Map)', body: `Map#{gift => ${inner}}` }),
    new ErlangClause({ head: '(_, _, Map)', body: 'Map' }),
  ])

  assertEquals(
    `${outer}`,
    `fun
    (<<"gift">>, Value, Map) ->
        Map#{gift => fun
            (_, _, Map1) ->
                Map1
        end};
    (_, _, Map) ->
        Map
end`,
  )
})

Deno.test('ErlangMap puts one association on each line, in a type and in an expression', () => {
  const binary = new ErlangLocalType('binary')

  assertEquals(
    `${new ErlangMap([
      new ErlangExactAssociation({ key: 'id', value: binary }),
      nothing,
      new ErlangAssociation({ key: 'notes', value: binary }),
    ])}`,
    '#{\n    id := binary(),\n    notes => binary()\n}',
  )
  assertEquals(
    `${new ErlangMap([new ErlangAssociation({ key: 'method', value: 'get' })])}`,
    '#{\n    method => get\n}',
  )
  assertEquals(`${new ErlangMap([nothing])}`, '#{}')
})

Deno.test('ErlangMapUpdate gives a map one more key', () => {
  const association = new ErlangAssociation({ key: 'id', value: 'Value' })

  assertEquals(`${new ErlangMapUpdate({ map: 'Map', association })}`, 'Map#{id => Value}')
})

Deno.test('a type and a function of another module are read through its name', () => {
  assertEquals(`${new ErlangLocalType('t')}`, 't()')
  assertEquals(`${new ErlangRemoteType({ module: 'pet_model', name: 't' })}`, 'pet_model:t()')
  assertEquals(
    `${new ErlangRemoteType({ module: 'api_client', name: 'error', parameters: ['binary()'] })}`,
    'api_client:error(binary())',
  )
  assertEquals(
    `${new ErlangCall({ function: 'from_json', arguments: ['Json'] })}`,
    'from_json(Json)',
  )
  assertEquals(
    `${new ErlangRemoteCall({
      module: 'api_client',
      function: 'request',
      arguments: ['Client', nothing, 'Request'],
    })}`,
    'api_client:request(Client, Request)',
  )
  assertEquals(`${new ErlangFunRef({ name: 'from_json', arity: 1 })}`, 'fun from_json/1')
  assertEquals(
    `${new ErlangRemoteFunRef({ module: 'pet_model', name: 'from_json', arity: 1 })}`,
    'fun pet_model:from_json/1',
  )
})

Deno.test('ErlangTuple leaves out an absent item', () => {
  assertEquals(`${new ErlangTuple(['ok', nothing, new ErlangLocalType('t')])}`, '{ok, t()}')
})

Deno.test('ErlangFunction renders its documentation, its spec and its clause', () => {
  const getPet = new ErlangFunction({
    name: 'get_pet',
    description: new Present('Find a pet.'),
    parameters: [
      new ErlangParameter({ name: 'Client', type: 'api_client:client()' }),
      new ErlangParameter({ name: 'PetId', type: 'integer()' }),
    ],
    result: '{ok, pet_model:t()} | {error, api_client:error()}',
    expressions: ['Request = #{}', nothing, 'api_client:request(Client, Request)'],
  })

  assertEquals(
    `${getPet}`,
    `-doc "Find a pet.".
-spec get_pet(Client, PetId) ->
    {ok, pet_model:t()} | {error, api_client:error()}
when
    Client :: api_client:client(),
    PetId :: integer().
get_pet(Client, PetId) ->
    Request = #{},
    api_client:request(Client, Request).`,
  )

  // The identifier has the number of the parameters that are there.
  assertEquals(getPet.identifier.declarationKey(), 'function get_pet/2')
  assertEquals(getPet.identifier.exported, true)
})

Deno.test('ErlangFunction with no description, which the module does not export', () => {
  const read = new ErlangFunction({
    name: 'read',
    description: nothing,
    parameters: [new ErlangParameter({ name: 'Json', type: 'binary()' })],
    result: 't()',
    expressions: ['Json'],
    exported: false,
  })

  assertEquals(
    `${read}`,
    '-spec read(Json) ->\n    t()\nwhen\n    Json :: binary().\nread(Json) ->\n    Json.',
  )
  assertEquals(read.identifier.exported, false)
})

Deno.test('ErlangExport lists the exported names, and is nothing until the file declares one', () => {
  const attribute = new ErlangExport({ attribute: 'export' })

  assertEquals(attribute.isNothing(), true)

  // The trap: a file whose functions are all private still has the attribute.
  attribute.add(createFunction('helper', { arity: 1, exported: false }))

  assertEquals(attribute.isNothing(), false)
  assertEquals(`${attribute}`, '-export([]).')

  attribute.add(createFunction('decode', { arity: 1 }))

  assertEquals(`${attribute}`, '-export([decode/1]).')

  attribute.add(createFunction('encode', { arity: 1 }))

  assertEquals(`${attribute}`, '-export([\n    decode/1,\n    encode/1\n]).')
})
