/**
 * Plain words for ports (#544).
 *
 * - `portPosition(i)`: "first port", "second port", …, instead of "port 0".
 * - `namedSinglePort(ports)`: the name a model gave a node's one input port
 *   (`COLOR`), so the Run tab can name the field by its port as well as its
 *   node. Null for PsyNeuLink's default names (`InputPort-0`), and for a node
 *   with several ports, whose fields are already named by port.
 */

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** "first port" for index 0, "second port" for 1, …; "port 11" past the tenth. */
export function portPosition(index: number): string {
  return index >= 0 && index < ORDINALS.length ? `${ORDINALS[index]} port` : `port ${index + 1}`;
}

/** True for a name PsyNeuLink makes up for a port the model didn't name. */
export function isDefaultPortName(name: string | null | undefined): boolean {
  return !name || /^(InputPort|OutputPort)-\d+$/.test(name);
}

/** The model's own name for a node's one input port, or null. */
export function namedSinglePort(
  ports: { name?: string | null }[] | null | undefined,
  nodeName?: string,
): string | null {
  if (!ports || ports.length !== 1) return null;
  const name = ports[0]?.name;
  if (isDefaultPortName(name) || name === nodeName) return null;
  return name ?? null;
}
