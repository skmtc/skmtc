---
status: proposed
---

# Index replaces Container

Generators must put Definitions inside other Definitions, for example
methods in a class. Container gave one level of this, and its members
could not nest, take options or import. We replace Container with
Index. An Index is a Projection that holds Definitions and gives one way to
write and read them through their Identifiers and an Index path.

Each code File holds one Index as its content. Each language defines its
Indexes and their rules. We chose this structure because each language
we add after TypeScript needs nested output.

## Considered Options

- **Keep Container and let it nest.** We rejected this option. Container
  takes its identity from a group name, not from the path to its
  members. A second structure for the file level would also stay.
- **An Index as a Snippet.** We rejected this option. A Snippet has no
  identity. Thus the engine cannot find an Index, make one when there
  is none, and use it again. As a Projection, an Index has a name,
  an export path and a key. Each entry is a Projection that names its
  Index. A static Index has a fixed name. An example is one server
  object with a route for each operation.
- **A plain map from Identifier to Stringable.** We rejected this option.
  An entry without a generator key cannot show who owns it. The engine
  then cannot find two Definitions that claim one key.

## Consequences

- An Index below the file level belongs to the generator that created
  it. Other generators import only the Definitions at the file level.
  This is intentional. It is not a gap.
- A key that does not render is an entity type whose Identifier renders
  as an empty string. Core has no other kind of key.
- An Index is the one Projection that changes after the engine inserts
  it: its Definitions grow as entries arrive. Other Projections, entries
  included, do not change. The engine reads an Index only when it
  releases the file. It does this after the last subject that holds the
  file.
- An Index keeps no operation. It reads the operation of its first entry
  in its constructor. Thus the engine can release that operation after
  its step.
- An Index has no indentation in this version. A language that needs
  indentation, such as Python, indents the output of its children in
  its own Index.
