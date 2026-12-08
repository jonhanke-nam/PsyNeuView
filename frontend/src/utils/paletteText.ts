/**
 * Words the Components panel shows about a component (#622, #626).
 */
import type { PnlObjectDef } from "@/constants/pnlTypes";

/**
 * A row's name in full, for its tooltip, since the row may cut it short
 * (#622). A base row shows the class name with a "base" tag; any other row
 * shows its label, so the class name follows when it is different.
 */
export function rowFullName(item: Pick<PnlObjectDef, "type" | "label">, isDefault = false): string {
  if (isDefault) return `${item.type} (base)`;
  const label = item.label || item.type;
  return label === item.type ? label : `${label} (${item.type})`;
}
