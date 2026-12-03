/**
 * The names of the types of Scala that generated code writes with no
 * import. A generator reads a name from here, so that no generator
 * spells one itself.
 */
export const scalaTypes = {
  boolean: 'Boolean',
  double: 'Double',
  either: 'Either',
  float: 'Float',
  int: 'Int',
  list: 'List',
  long: 'Long',
  map: 'Map',
  string: 'String',
  /** The type of no value: what a method gives when it gives nothing. */
  unit: 'Unit',
}
