import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { nothing, Present } from '@skmtc/core/Nothing'
import { assertEquals } from '@std/assert'
import type { GenerateContextType } from '@skmtc/core/generate'
import { KtFunctionParameter, KtFunctionSignature } from './KtFunctionSignature.ts'
import { KtAnnotation } from './KtAnnotation.ts'

// Construction only stores `context`; annotations here carry no
// packageName, so nothing registers (test-only cast).
const context = {} as unknown as GenerateContextType
const destinationPath = normalizeWorkspacePath('@/test/Test.generated.kt')

Deno.test('parameter renders name and type', () => {
  const parameter = new KtFunctionParameter({ name: 'id', type: 'String', defaultValue: nothing })

  assertEquals(parameter.toString(), 'id: String')
})

Deno.test('parameter renders nullable types and inline annotations', () => {
  const nullable = new KtFunctionParameter({ name: 'verbose', type: 'Boolean', nullable: true, defaultValue: nothing })
  const annotated = new KtFunctionParameter({
    name: 'id',
    type: 'String',
    defaultValue: nothing,
    annotations: [new KtAnnotation({ context, destinationPath, name: 'PathVariable', target: nothing, packageName: nothing, args: ['"id"'] })]
  })

  assertEquals(nullable.toString(), 'verbose: Boolean?')
  assertEquals(annotated.toString(), '@PathVariable("id") id: String')
})

Deno.test('signature renders the abstract-method form with no parameters', () => {
  const signature = new KtFunctionSignature({
    name: 'listUsers',
    parameters: [],
    returnType: new Present('List<User>'),
    description: nothing,
    body: nothing
  })

  assertEquals(signature.toString(), '    fun listUsers(): List<User>')
})

Deno.test('signature omits the return type (implicit Unit)', () => {
  const signature = new KtFunctionSignature({
    name: 'deleteUsersId',
    parameters: [{ name: 'id', type: 'String', defaultValue: nothing }],
    returnType: nothing,
    description: nothing,
    body: nothing
  })

  assertEquals(signature.toString(), '    fun deleteUsersId(id: String)')
})

Deno.test('signature renders the worked Spring example', () => {
  const signature = new KtFunctionSignature({
    name: 'getUsersId',
    parameters: [
      { name: 'id', type: 'String', defaultValue: nothing, annotations: [new KtAnnotation({ context, destinationPath, name: 'PathVariable', target: nothing, packageName: nothing, args: ['"id"'] })] },
      {
        name: 'verbose',
        type: 'Boolean',
        nullable: true,
        defaultValue: nothing,
        annotations: [new KtAnnotation({ context, destinationPath, name: 'RequestParam', target: nothing, packageName: nothing, args: ['"verbose"'] })]
      }
    ],
    returnType: new Present('User'),
    annotations: [new KtAnnotation({ context, destinationPath, name: 'GetMapping', target: nothing, packageName: nothing, args: ['"/users/{id}"'] })],
    description: nothing,
    body: nothing
  })

  assertEquals(
    signature.toString(),
    '    @GetMapping("/users/{id}")\n' +
      '    fun getUsersId(@PathVariable("id") id: String, @RequestParam("verbose") verbose: Boolean?): User'
  )
})

Deno.test('signature renders an expression body, with and without a return type', () => {
  const delegating = new KtFunctionSignature({
    name: 'getUsersId',
    parameters: [{ name: 'id', type: 'String', defaultValue: nothing }],
    returnType: new Present('User'),
    body: new Present('service.getUsersId(id)'),
    description: nothing
  })
  const unitDelegating = new KtFunctionSignature({
    name: 'deleteUsersId',
    parameters: [{ name: 'id', type: 'String', defaultValue: nothing }],
    body: new Present('service.deleteUsersId(id)'),
    returnType: nothing,
    description: nothing
  })

  assertEquals(
    delegating.toString(),
    '    fun getUsersId(id: String): User = service.getUsersId(id)'
  )
  assertEquals(
    unitDelegating.toString(),
    '    fun deleteUsersId(id: String) = service.deleteUsersId(id)'
  )
})

Deno.test('signature renders multiple above-annotations one per line', () => {
  const signature = new KtFunctionSignature({
    name: 'postUsers',
    parameters: [
      { name: 'body', type: 'CreateUserBody', defaultValue: nothing, annotations: [new KtAnnotation({ context, destinationPath, name: 'RequestBody', target: nothing, packageName: nothing })] }
    ],
    returnType: new Present('User'),
    annotations: [
      new KtAnnotation({ context, destinationPath, name: 'PostMapping', target: nothing, packageName: nothing, args: ['"/users"'] }),
      new KtAnnotation({ context, destinationPath, name: 'Deprecated', target: nothing, packageName: nothing, args: ['"use v2"'] })
    ],
    description: nothing,
    body: nothing
  })

  assertEquals(
    signature.toString(),
    '    @PostMapping("/users")\n' +
      '    @Deprecated("use v2")\n' +
      '    fun postUsers(@RequestBody body: CreateUserBody): User'
  )
})

Deno.test('signature renders KDoc above annotations; parameters render defaults', () => {
  const signature = new KtFunctionSignature({
    name: 'getCreditNotes',
    parameters: [{ name: 'limit', type: 'Int', nullable: true, defaultValue: new Present('null') }],
    returnType: new Present('CreditNotePage'),
    description: new Present('List all Credit Notes.'),
    annotations: [new KtAnnotation({ context, destinationPath, name: 'GetMapping', target: nothing, packageName: nothing, args: ['"/credit-notes"'] })],
    body: nothing
  })

  assertEquals(
    signature.toString(),
    '    /** List all Credit Notes. */\n' +
      '    @GetMapping("/credit-notes")\n' +
      '    fun getCreditNotes(limit: Int? = null): CreditNotePage'
  )
})

Deno.test('signature renders modifiers before `fun`, in the order given', () => {
  const override = new KtFunctionSignature({
    name: 'getUsersId',
    modifiers: ['override'],
    parameters: [{ name: 'id', type: 'String', defaultValue: nothing }],
    returnType: new Present('User'),
    body: new Present('throw ResponseStatusException(HttpStatus.NOT_IMPLEMENTED, "getUsersId")'),
    description: nothing
  })
  const visibility = new KtFunctionSignature({
    name: 'helper',
    modifiers: ['private', 'open'],
    parameters: [],
    returnType: nothing,
    description: nothing,
    body: nothing
  })

  assertEquals(
    override.toString(),
    '    override fun getUsersId(id: String): User = throw ResponseStatusException(HttpStatus.NOT_IMPLEMENTED, "getUsersId")'
  )
  assertEquals(visibility.toString(), '    private open fun helper()')
})

Deno.test('an empty modifier list renders exactly like no modifiers', () => {
  const empty = new KtFunctionSignature({
    name: 'run',
    modifiers: [],
    parameters: [],
    returnType: nothing,
    description: nothing,
    body: nothing
  })

  assertEquals(empty.toString(), '    fun run()')
})
