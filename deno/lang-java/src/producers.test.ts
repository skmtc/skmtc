import { nothing, Present } from '@skmtc/core/Nothing'
import { List } from '@skmtc/core/List'
import { assertEquals } from '@std/assert'
import { JavaAnnotation, JavaAnnotations, JavaElementArray, JavaElementValue } from '@/src/JavaAnnotation.ts'
import { JavaBlock } from '@/src/JavaBlock.ts'
import { JavaChain } from '@/src/JavaChain.ts'
import { JavaClass } from '@/src/JavaClass.ts'
import { JavaCompactConstructor, JavaConstructor } from '@/src/JavaConstructor.ts'
import { JavaClause } from '@/src/JavaClause.ts'
import { JavaDoc, JavaDocParam, JavaDocText } from '@/src/JavaDoc.ts'
import { JavaEnum, JavaEnumConstant } from '@/src/JavaEnum.ts'
import { JavaField } from '@/src/JavaField.ts'
import { JavaIndented } from '@/src/JavaIndented.ts'
import { JavaMethod, JavaParameter } from '@/src/JavaMethod.ts'
import { JavaPathTemplate } from '@/src/JavaPathTemplate.ts'
import { JavaComponent, JavaRecord } from '@/src/JavaRecord.ts'
import { JavaSealedInterface } from '@/src/JavaSealedInterface.ts'
import { JavaAssignment, JavaNew, JavaReturn } from '@/src/JavaStatement.ts'
import { JavaStringLiteral } from '@/src/JavaStringLiteral.ts'
import { JavaMember } from '@/src/JavaTypeName.ts'

Deno.test('JavaIndented puts two spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new JavaIndented('a\n\nb')}`, '  a\n\n  b')
})

Deno.test('JavaBlock renders braces, and {} for no items', () => {
  assertEquals(`${new JavaBlock(['a;', 'b;'])}`, '{\n  a;\n\n  b;\n}')
  assertEquals(`${JavaBlock.toLines(['a;', 'b;'])}`, '{\n  a;\n  b;\n}')
  assertEquals(`${new JavaBlock([nothing, new List([])])}`, '{}')
})

Deno.test('JavaBlock reads its items when it renders, and each item of a list', () => {
  const methods: string[] = []
  const block = new JavaBlock(['field;', new List(methods, '\n\n')])

  methods.push('first();', 'second();')

  assertEquals(`${block}`, '{\n  field;\n\n  first();\n\n  second();\n}')
})

Deno.test('JavaDoc renders a doc comment, and nothing for no text', () => {
  assertEquals(`${new JavaDoc({ text: new Present('An order.'), returns: nothing })}`, '/**\n * An order.\n */\n')
  assertEquals(`${new JavaDoc({ text: new Present('One.\n\nTwo.'), returns: nothing })}`, '/**\n * One.\n *\n * Two.\n */\n')
  assertEquals(`${new JavaDoc({ text: nothing, returns: nothing })}`, '')
  assertEquals(`${new JavaDoc({ text: new Present('  '), returns: nothing })}`, '')
})

Deno.test('JavaDoc describes each component that has a description', () => {
  const doc = new JavaDoc({
    text: new Present('An order.'),
    params: [
      new JavaDocParam({ name: 'id', text: new Present('The id of the order.') }),
      new JavaDocParam({ name: 'notes', text: nothing }),
      nothing
    ],
    returns: nothing
  })

  assertEquals(`${doc}`, '/**\n * An order.\n *\n * @param id The id of the order.\n */\n')

  // A comment with parameters only has no blank line first.
  assertEquals(
    `${new JavaDoc({
      text: nothing,
      params: [new JavaDocParam({ name: 'id', text: new Present('The id.') })],
      returns: nothing
    })}`,
    '/**\n * @param id The id.\n */\n'
  )
})

Deno.test('JavaDoc starts each later paragraph with <p>, and says what a method returns', () => {
  const doc = new JavaDoc({
    text: new Present('Find a pet.'),
    paragraphs: [new Present('GET /pets/{petId}'), nothing, new Present('  ')],
    params: [new JavaDocParam({ name: 'petId', text: new Present('The id.') })],
    returns: new Present('The <pet>.')
  })

  assertEquals(
    `${doc}`,
    '/**\n * Find a pet.\n *\n * <p>GET /pets/{petId}\n *\n * @param petId The id.\n * @return The &lt;pet&gt;.\n */\n'
  )

  // A part with no text leaves no line.
  assertEquals(`${new JavaDoc({ text: nothing, returns: new Present('The pet.') })}`, '/**\n * @return The pet.\n */\n')
  assertEquals(`${new JavaDoc({ text: nothing, paragraphs: [new Present('Only.')], returns: nothing })}`, '/**\n * <p>Only.\n */\n')
})

Deno.test('JavaClause lists types after its keyword, and renders nothing for none', () => {
  assertEquals(`${new JavaClause({ keyword: 'throws', types: ['IOException', nothing, 'E'] })}`, ' throws IOException, E')
  assertEquals(`${new JavaClause({ keyword: 'implements', types: [] })}`, '')
})

Deno.test('JavaDocText keeps text from ending the comment or starting a tag', () => {
  assertEquals(`${new JavaDocText(new Present('ends */ here'))}`, 'ends *&#47; here')
  assertEquals(`${new JavaDocText(new Present('@deprecated <b>&</b>'))}`, '&#64;deprecated &lt;b&gt;&amp;&lt;/b&gt;')
  assertEquals(`${new JavaDocText(new Present('C:\\users'))}`, 'C:&#92;users')
  assertEquals(`${new JavaDocText(nothing)}`, '')
})

Deno.test('JavaAnnotation renders with and without arguments', () => {
  assertEquals(`${new JavaAnnotation({ name: 'JsonValue', arguments: nothing })}`, '@JsonValue')
  assertEquals(
    `${new JavaAnnotation({ name: 'JsonProperty', arguments: new Present(new JavaStringLiteral('id')) })}`,
    '@JsonProperty("id")'
  )
  assertEquals(
    `${new JavaAnnotation({
      name: 'JsonIgnoreProperties',
      arguments: new Present(new JavaElementValue({ name: 'ignoreUnknown', value: true }))
    })}`,
    '@JsonIgnoreProperties(ignoreUnknown = true)'
  )
  assertEquals(
    `${new JavaAnnotation({
      name: 'JsonInclude',
      arguments: new Present(new JavaMember({ owner: 'JsonInclude', name: 'Include.NON_NULL' }))
    })}`,
    '@JsonInclude(JsonInclude.Include.NON_NULL)'
  )
  // The trap: `0` and `false` are arguments, and not the absent argument.
  assertEquals(`${new JavaAnnotation({ name: 'Min', arguments: new Present(0) })}`, '@Min(0)')
})

Deno.test('JavaAnnotation takes several elements, and an element with several values', () => {
  assertEquals(
    `${new JavaAnnotation({
      name: 'JsonTypeInfo',
      arguments: new Present(
        new List([
          new JavaElementValue({ name: 'property', value: new JavaStringLiteral('kind') }),
          new JavaElementValue({ name: 'names', value: new JavaElementArray(['"a"', nothing, '"b"']) })
        ])
      )
    })}`,
    '@JsonTypeInfo(property = "kind", names = {"a", "b"})'
  )
})

Deno.test('JavaSealedInterface names each type that implements it', () => {
  assertEquals(
    `${new JavaSealedInterface({
      name: 'Pet',
      javadoc: new Present(new JavaDoc({ text: new Present('A pet.'), returns: nothing })),
      annotations: ['@A'],
      permits: ['Cat', nothing, 'Dog'],
      members: ['record Unknown() implements Pet {}']
    })}`,
    `/**
 * A pet.
 */
@A
public sealed interface Pet permits Cat, Dog {
  record Unknown() implements Pet {}
}`
  )
})

Deno.test('JavaAnnotations puts its separator after each annotation, and renders nothing for none', () => {
  assertEquals(`${JavaAnnotations.toLines(['@A', nothing, '@B'])}`, '@A\n@B\n')
  assertEquals(`${JavaAnnotations.toInline(['@A', '@B'])}`, '@A @B ')
  assertEquals(`${JavaAnnotations.toLines([])}`, '')
})

Deno.test('JavaRecord renders the whole declaration of a record', () => {
  const record = new JavaRecord({
    name: 'Order',
    javadoc: new Present(new JavaDoc({ text: new Present('An order.'), returns: nothing })),
    annotations: [new JavaAnnotation({ name: 'Valid', arguments: nothing })],
    components: [
      new JavaComponent({ name: 'id', type: 'String', annotations: ['@JsonProperty("id")'] }),
      new JavaComponent({ name: 'total', type: 'Long' })
    ]
  })

  assertEquals(
    `${record}`,
    `/**
 * An order.
 */
@Valid
public record Order(
  @JsonProperty("id") String id,
  Long total
) {}`
  )
})

Deno.test('JavaRecord renders () for no component, and its members in the body', () => {
  assertEquals(`${new JavaRecord({ name: 'Empty', javadoc: nothing, components: [] })}`, 'public record Empty() {}')

  const nestedTypes: string[] = []

  const record = new JavaRecord({
    name: 'Tags',
    javadoc: nothing,
    components: ['List<String> value'],
    members: [
      new JavaCompactConstructor({ name: 'Tags', annotations: ['@JsonCreator'] }),
      new List(nestedTypes, '\n\n')
    ]
  })

  // A nested type that arrives after the record is made is in its body.
  nestedTypes.push('public record TagsItem() {}')

  assertEquals(
    `${record}`,
    `public record Tags(
  List<String> value
) {
  @JsonCreator
  public Tags {}

  public record TagsItem() {}
}`
  )
})

Deno.test('JavaEnum renders the whole declaration of an enum', () => {
  const javaEnum = new JavaEnum({
    name: 'OrderStatus',
    javadoc: new Present(new JavaDoc({ text: new Present('The status.'), returns: nothing })),
    constants: [
      new JavaEnumConstant({ name: 'PENDING', annotations: ['@JsonProperty("pending")'] }),
      new JavaEnumConstant({ name: 'UNDEFINED' })
    ]
  })

  assertEquals(
    `${javaEnum}`,
    `/**
 * The status.
 */
public enum OrderStatus {
  @JsonProperty("pending") PENDING,
  UNDEFINED
}`
  )
})

Deno.test('JavaClass renders a field, a constructor and each method', () => {
  const methods: JavaMethod[] = []

  const javaClass = new JavaClass({
    name: 'PetsService',
    javadoc: new Present(new JavaDoc({ text: new Present('The pets.'), returns: nothing })),
    members: [
      new JavaField({ name: 'client', type: 'ApiClient' }),
      new JavaConstructor({
        name: 'PetsService',
        parameters: [new JavaParameter({ name: 'client', type: 'ApiClient' })],
        statements: [new JavaAssignment({ field: 'client', value: 'client' })]
      }),
      new List(methods, '\n\n')
    ]
  })

  // A method that arrives after the class is made is in its body.
  methods.push(
    new JavaMethod({
      name: 'store',
      javadoc: nothing,
      returnType: new Present('StoreService'),
      statements: [new JavaReturn(new JavaNew({ type: 'StoreService', arguments: ['client'] }))]
    })
  )

  assertEquals(
    `${javaClass}`,
    `/**
 * The pets.
 */
public final class PetsService {
  private final ApiClient client;

  public PetsService(ApiClient client) {
    this.client = client;
  }

  public StoreService store() {
    return new StoreService(client);
  }
}`
  )
})

Deno.test('JavaMethod renders its doc comment, its annotations and its head, and is void with no return type', () => {
  const method = new JavaMethod({
    name: 'deletePet',
    javadoc: new Present(new JavaDoc({ text: new Present('Deletes a pet.'), returns: nothing })),
    returnType: nothing,
    annotations: [new JavaAnnotation({ name: 'Deprecated', arguments: nothing }), nothing],
    parameters: [new JavaParameter({ name: 'petId', type: 'Long' }), nothing, 'String reason'],
    statements: ['first();', 'second();']
  })

  assertEquals(
    `${method}`,
    `/**
 * Deletes a pet.
 */
@Deprecated
public void deletePet(Long petId, String reason) {
  first();

  second();
}`
  )

  assertEquals(
    `${new JavaMethod({ name: 'ping', javadoc: nothing, returnType: nothing, statements: [] })}`,
    'public void ping() {}'
  )

  assertEquals(
    `${new JavaMethod({
      name: 'ping',
      javadoc: nothing,
      returnType: nothing,
      exceptions: ['IOException', 'InterruptedException'],
      statements: []
    })}`,
    'public void ping() throws IOException, InterruptedException {}'
  )
})

Deno.test('JavaRecord names the interfaces that it implements', () => {
  assertEquals(
    `${new JavaRecord({ name: 'Cat', javadoc: nothing, components: [], interfaces: ['Pet', nothing] })}`,
    'public record Cat() implements Pet {}'
  )
})

Deno.test('JavaChain puts each call on a line two levels deeper, and renders the receiver alone with no call', () => {
  assertEquals(
    `${new JavaChain({ receiver: 'request', calls: ['.a()', nothing, '.b()'] })}`,
    'request\n    .a()\n    .b()'
  )
  assertEquals(`${new JavaChain({ receiver: 'request', calls: [nothing] })}`, 'request')
})

Deno.test('JavaPathTemplate keeps each name of the path, and lists them', () => {
  const template = new JavaPathTemplate('/pets/{petId}/toys/{toy-id}')

  assertEquals(`${template}`, '"/pets/{petId}/toys/{toy-id}"')
  assertEquals(template.placeholders, ['petId', 'toy-id'])
  assertEquals(new JavaPathTemplate('/pets').placeholders, [])
})
