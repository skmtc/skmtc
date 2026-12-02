import { assertEquals } from '@std/assert'
import { ErlangCase } from '@/src/ErlangCase.ts'
import { ErlangClause } from '@/src/ErlangClause.ts'
import { ErlangComment } from '@/src/ErlangComment.ts'
import { ErlangDoc } from '@/src/ErlangDoc.ts'
import { ErlangExport } from '@/src/ErlangFile.ts'
import { ErlangFun } from '@/src/ErlangFun.ts'
import { ErlangFunction } from '@/src/ErlangFunction.ts'
import { ErlangIndented } from '@/src/ErlangIndented.ts'
import { ErlangList } from '@/src/ErlangList.ts'
import { ErlangMapType } from '@/src/ErlangMapType.ts'

Deno.test('ErlangList leaves out an absent item and keeps a falsy value', () => {
  assertEquals(`${ErlangList.toArguments(['a', undefined, null, 0, ''])}`, 'a, 0, ')
  assertEquals(`${ErlangList.toUnion(['pending', 'shipped'])}`, 'pending | shipped')
  assertEquals(`${ErlangList.toSequence(['a', 'b'])}`, 'a,\nb')
  assertEquals(`${ErlangList.toClauses(['a', 'b'])}`, 'a;\nb')
  assertEquals(`${ErlangList.toLines(['a', 'b'])}`, 'a\nb')
  assertEquals(`${ErlangList.toParagraphs(['a', 'b'])}`, 'a\n\nb')
})

Deno.test('ErlangIndented puts four spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new ErlangIndented('a\n\nb')}`, '    a\n\n    b')
})

Deno.test('ErlangComment renders each line as a comment, and nothing for no text', () => {
  assertEquals(
    `${new ErlangComment('The id.\n\nIt never changes. ')}`,
    '%% The id.\n%%\n%% It never changes.\n'
  )
  assertEquals(`${new ErlangComment(undefined)}`, '')
  assertEquals(`${new ErlangComment('  ')}`, '')
})

Deno.test('ErlangDoc renders a doc attribute, and nothing for no text', () => {
  assertEquals(`${new ErlangDoc({ text: 'An "order".\nIt has items.' })}`, '-doc "An \\"order\\".\\nIt has items.".\n')
  assertEquals(`${new ErlangDoc({ text: 'Orders.', attribute: 'moduledoc' })}`, '-moduledoc "Orders.".\n')
  assertEquals(`${new ErlangDoc({ text: undefined })}`, '')
  assertEquals(`${new ErlangDoc({ text: ' ' })}`, '')
})

Deno.test('ErlangClause puts its body one level below its head', () => {
  assertEquals(
    `${new ErlangClause({ head: '<<"pending">>', body: 'pending' })}`,
    '<<"pending">> ->\n    pending'
  )
})

Deno.test('ErlangCase separates its clauses and leaves out an absent one', () => {
  const expression = new ErlangCase({
    subject: 'Json',
    clauses: [
      new ErlangClause({ head: '<<"pending">>', body: 'pending' }),
      undefined,
      new ErlangClause({ head: 'null', body: 'null' })
    ]
  })

  assertEquals(
    `${expression}`,
    `case Json of
    <<"pending">> ->
        pending;
    null ->
        null
end`
  )
})

Deno.test('ErlangFun nests to any depth', () => {
  const inner = new ErlangFun([new ErlangClause({ head: '(_, _, Map1)', body: 'Map1' })])

  const outer = new ErlangFun([
    new ErlangClause({ head: '(<<"gift">>, Value, Map)', body: `Map#{gift => ${inner}}` }),
    new ErlangClause({ head: '(_, _, Map)', body: 'Map' })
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
end`
  )
})

Deno.test('ErlangMapType puts one association on each line', () => {
  assertEquals(
    `${new ErlangMapType(['id := binary()', undefined, 'notes => binary()'])}`,
    '#{\n    id := binary(),\n    notes => binary()\n}'
  )
})

Deno.test('ErlangExport lists names with their arity', () => {
  assertEquals(
    `${new ErlangExport({ attribute: 'export', signatures: ['decode/1', 'encode/1'] })}`,
    '-export([decode/1, encode/1]).'
  )
  assertEquals(
    `${new ErlangExport({ attribute: 'export_type', signatures: ['t/0'] })}`,
    '-export_type([t/0]).'
  )
})

Deno.test('ErlangFunction renders its documentation, its spec and its clause', () => {
  const getPet = new ErlangFunction({
    name: 'get_pet',
    description: 'Find a pet.',
    parameters: [
      { name: 'Client', type: 'api_client:client()' },
      undefined,
      { name: 'PetId', type: 'integer()' }
    ],
    result: '{ok, pet_model:t()} | {error, api_client:error()}',
    expressions: ['Request = #{}', undefined, 'api_client:request(Client, Request)']
  })

  assertEquals(
    `${getPet}`,
    `-doc "Find a pet.".
-spec get_pet(api_client:client(), integer()) ->
    {ok, pet_model:t()} | {error, api_client:error()}.
get_pet(Client, PetId) ->
    Request = #{},
    api_client:request(Client, Request).`
  )
})

Deno.test('ErlangFunction with no description and no parameter', () => {
  const ping = new ErlangFunction({ name: 'ping', parameters: [], result: 'ok', expressions: ['ok'] })

  assertEquals(`${ping}`, '-spec ping() ->\n    ok.\nping() ->\n    ok.')
})
