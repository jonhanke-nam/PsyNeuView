/**
 * Global teardown: a Python crash report that appeared during the run fails
 * it, naming the test running then (#684; crashGuard.ts).
 */
import { end } from "./crashGuard";

export default function globalTeardown(): void {
  const text = end();
  if (text) {
    console.error(`\n${text}\n`);
    throw new Error(text);
  }
}
