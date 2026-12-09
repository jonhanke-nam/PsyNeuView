/** Global setup: note the Python crash reports already there (#684; crashGuard.ts). */
import { begin } from "./crashGuard";

export default function globalSetup(): void {
  begin();
}
