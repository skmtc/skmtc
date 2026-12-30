# The reference SDK of the Scala generators

Read this page when you change the style of the output of
`@skmtc/gen-scala-circe` or `@skmtc/gen-scala-sttp`, or when you must
decide how a new part of the output looks.

The style of the Scala output follows a hand-written SDK:
`softwaremill/sttp-ai` (the OpenAI module), at commit
`94567952086ba1ed8b7778f001feb08a5ba653a9`, Apache-2.0. Its authors
wrote sttp, and it uses sttp client 4 with circe, as the generated code
does. The source is Scala 2 style, because the project cross-builds.
The generated code keeps its shapes and uses the Scala 3 form.

## Conventions that the generated code follows

1. Models are plain case classes. The file of a model has the name of
   its main type. Each is a `final case class`.
2. Types are `PascalCase` and fields are `camelCase`. No field has its
   wire name on it: the codec holds the name (`ship_to` is the field
   `shipTo`).
3. A reserved word is in backticks, and keeps its name: `` `type` ``.
4. A value that is optional and a value that can be `null` are both
   `Option[T]`. An optional field has the default `None`. Required
   fields need no default, and they come first.
5. A field with one possible value has that value as its default.
6. A map is `Map[String, V]`, and free-form JSON is `io.circe.Json`.
7. A string enum is a Scala 3 `enum` with the wire value on each case.
   Its codec finds the case by its value. The enum has a fixed set of
   cases: the decoder fails for an unknown value.
8. A union with a discriminator is a closed type with one case for each
   member. The codec reads the discriminator and then the member.
9. `number` is `Double`.
10. A comment is Scaladoc on the type, with one `@param` for each field.
    The description is on the next line, indented. A method has a
    summary line and then its `@param` lines.
11. Codecs are explicit, one for each type.
12. The client is one class that takes the base URI and the fixed
    headers in its constructor.
13. A method describes a request and does not send it. Its type is
    `Request[Either[Error, T]]`, and the caller sends it with a backend.
14. A path parameter is a plain argument. A query parameter or a header
    with `required: false` is an `Option[T]` with the default `None`. A
    required one is a plain argument. The client adds each part of the
    path to the URI, and joins no strings.
15. The request body is one argument, the body class.
16. One shared piece of code reads the response and maps a status that
    is not a success to an error. A method gives an error in the
    `Either`, and does not throw it.
17. The runtime is small and hand-written (`base-files/Client.scala`).
    The generated code is the part that the document changes.

## Where the generated code differs, and why

- An array is `List[T]`. The reference uses `Seq[T]`. One collection
  type is in use everywhere.
- Each codec is a `given` in the companion of its type. The reference
  has one file of codecs, with `implicit val`.
- The generator writes each codec field by field, and derives none. Such
  a codec holds a wire name that is not the field name with no
  `Configuration` import. It decides between `null` and an absent key
  itself. It also holds the keys of a map beside the declared fields.
- A date keeps no wire type. The reference keeps a date as Unix seconds
  in an `Int`, and has no `java.time`. The generated code reads
  `format: date-time` as `OffsetDateTime`, `date` as `LocalDate` and
  `uuid` as `UUID`.
- `integer` with `format: int32` is `Int`, and with no format it is
  `Long`. The reference uses `Int` for each integer. An `Int` fails to
  decode an id above 2,147,483,647.
- A union with a discriminator is an `enum` with one case that holds
  each member. The reference has a sealed trait that each member
  extends. A member can then be in two unions, and the generator needs
  no search of the document.
- The value of each case of such an `enum` comes from the `enum` of the
  discriminator property in the member. The reference takes it from
  `discriminator.mapping`. The encoder of the member then writes the
  value that the decoder reads. A member with no such `enum` makes the
  union `Json`, because core's `OasUnion.isDiscriminable()` does not
  read `mapping`.
- A union with no discriminator is `Json`. The reference has a sealed
  trait for each union.
- The name of a method comes from its HTTP method and its path
  (`getApiPetsPetId`). The reference has a verb and a noun (`listPets`).
- Query parameters are arguments of the method, as in the OpenAPI
  Generator `scala-sttp4` output. The reference has a parameter class
  for each operation.

## Not for a default generator

Retries, a second client that throws, streams, exception classes for
each status code, convenience overloads and pagination helpers.
