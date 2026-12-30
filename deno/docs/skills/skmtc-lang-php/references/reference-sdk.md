# The reference SDK of the PHP generators

Read this page when you change the style of the output of
`@skmtc/gen-php-dto` or `@skmtc/gen-php-guzzle`, or when you must decide
how a new part of the output looks.

The style of the generated code follows a hand-written SDK:
`openai-php/client`, at commit
`54e5df38bcfc35bcc603db16bfbf3f610517ee28` (2026-11-28, MIT,
<https://github.com/openai-php/client>). It needs PHP 8.2. The second
reference, for typed method signatures, is
`anthropics/anthropic-sdk-php` at commit `bdb40d1`.

## Conventions we follow

1. Each file starts with `declare(strict_types=1);` and has one class.
   The namespace follows the folder (PSR-4).
2. A model is a `final` class whose constructor promotes `public`
   properties. It has no setters and no getters.
3. Property names are camelCase. Wire names stay as they are in the
   JSON, and `from()` has each name. There is no reflection and no
   attribute map.
4. Model class names are PascalCase, and a nested type takes the name of
   its parent as a prefix: `CreateResponseChoice`.
5. A model has `public static function from(array $attributes): self`
   to decode. `from()` calls the constructor with named arguments.
6. Optional and nullable both become a nullable PHP type (`?T`). `from()`
   reads an optional key with `?? null`.
7. The encoded JSON leaves out a `null` value of an optional property.
8. An enum is a native backed enum, `enum Name: string` or
   `enum Name: int`, with PascalCase cases. `Enum::from($value)` decodes
   it.
9. The `from()` of its class decodes a nested object. A nullable one
   uses `isset(…) ? X::from(…) : null`. The reference has a truthiness
   test in one place, which turns an empty object into `null`. Do not
   copy that.
10. An array of objects has the type `array`, with the item type in a doc
    comment. `array_map` and a typed arrow function decode it.
11. A map has the type `array`, with `array<string, V>` in a doc comment.
12. A union with a discriminator is a native union of the member classes
    (`Cat|Dog`). A `match` on the discriminator decodes it, with a
    `default` arm that throws an `\UnexpectedValueException`. A union of
    scalars is a native union too (`string|int`).
13. Dates stay in the wire type: a date string is a `string`.
14. Doc comments are short. A method gets one sentence from the
    document.
15. The client is a `final` class that takes the transport in its
    constructor. It has one method for each resource, which returns a
    new resource object. A resource is a `final` class with one public
    method for each operation.
16. A client method has three steps: build the request, send it, decode
    the result. The return type is the model class.
17. Path parameters are the first arguments, in camelCase.
18. The runtime decodes JSON once
    (`json_decode($contents, true, flags: JSON_THROW_ON_ERROR)`), and
    the `from()` of the model turns the array into objects.
19. Errors are a small set of `final` exception classes. The status
    checks are in the runtime only.
20. A person writes the runtime, once. A generator writes the client,
    the resources, the models and the enums.

## Where we differ, and why

| The reference | Generated code | Why |
|---|---|---|
| `public readonly` on each property | `final readonly class` | The PHP 8.2 form. The reference came from PHP 8.1 |
| A private constructor | A public constructor, properties with no default first | A generated class is a request body too |
| `toArray()`, which calls `toArray()` and `->value` of each nested value | `jsonSerialize()` of `\JsonSerializable`, which gives an object (`\stdClass`) | `json_encode` then writes each nested class and each case of an enum by its own rule. An object with no value is `{}`, where an empty array is `[]` |
| A model gets no prose | A model gets the `description` of the document, above the class and above each property | The document has the text, and an editor shows it |
| A union with no discriminator is a native union, decoded with `match (true)` on `is_string`, `is_array` | `mixed`, when one member is not a scalar | The default generator does not write a test that tells two classes apart |
| An enum for each schema enum | An enum for each component that is an enum. An inline enum is a `string` or an `int` | An inline enum would get the name of its parent, and real documents often have a component with that name. The run then fails |
| A wrapper for the `GuzzleException` of a network failure | The `GuzzleException` itself, with a `@throws` line on each method | A caller of Guzzle knows that exception. A wrapper is one more class to write by hand |
| `array $parameters` for the query and the body | Typed parameters: the ones with no default first, then nullable ones with `= null` and a `@param` line for an array | The document has the types |
| One array for query and body | `query`, `headers` and `body` apart, with the wire name as the key | The document says where each one goes |
| A PSR-18 client and hand-made PSR-7 requests | A Guzzle client, in a hand-written transport | The library choice of `gen-php-guzzle` |
| A model with the name of the call (`RetrieveResponse`) | A model with the name of its component schema. An inline body or response has the name of its method (`CreateApiPetsBody`) | A component has a name already |
| Method names are verbs (`retrieve`) | The name comes from the method and the path (`getApiPetsPetId`) | The rule of every Skmtc operation generator |
| The raw value in the path | Each value goes through `rawurlencode`, in the transport | A value can hold a `/` |
| `array<int, Item>` | `list<Item>`, read with `array_values(array_map(…))` | The current form of PHPStan and Psalm for a JSON array |
| Classes for status 429 and 5xx | One `ApiException` with the status, the body and the response | Enough for a default. The reference also throws nothing for a 4xx body with no `error` key. Generated code throws for each status that is not 2xx |
| `ArrayAccess`, meta information and fakes on a model | None | A DTO is a plain class |
| A contract interface for each resource | None | It serves the test fake only |

## Not for a default generator

The default generators leave these out:

- streams, and the test fake layer;
- meta information from response headers, and a fluent factory;
- webhook signature checks, and multipart uploads;
- special exception classes for a status;
- pagination helpers, retries and telemetry.

A project that needs one of them changes the hand-written transport, or
clones the generator.
