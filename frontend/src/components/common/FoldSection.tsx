/**
 * A foldable section (#865): one header style and one fold for every section
 * of the Inspector's model view, and of any panel that wants the same.
 *
 *  - The header is the caret (DisclosureArrow: ▸ folded, ▾ open), the title,
 *    and an optional note after it, such as "none" or a count, so a folded
 *    section still says what is in it.
 *  - Click, Enter or Space toggles it; the header carries aria-expanded
 *    (DisclosureDetails).
 *  - It starts open unless `defaultOpen` says otherwise. Once the user opens
 *    or folds it, it stays that way for this model while the app is open.
 *  - `level="group"` is a smaller header, for a group inside a section.
 */
import type { CSSProperties, ReactNode } from "react";
import { DisclosureDetails } from "@/components/common/Disclosure";
import { useModelStore } from "@/stores/modelStore";
import { foldIsOpen, sectionKey, useSectionFolds } from "@/stores/sectionFoldsStore";

const defaultPx = (n: number) => n;

export function FoldSection({
  section,
  title,
  note,
  defaultOpen = true,
  level = "section",
  fontPx = defaultPx,
  testId,
  style,
  children,
}: {
  /** The name its fold is remembered under, and its header's test id (`fold-<section>`). */
  section: string;
  title: ReactNode;
  /** Said after the title, folded or not: "none", a count, a one-line summary. */
  note?: ReactNode;
  defaultOpen?: boolean;
  level?: "section" | "group";
  fontPx?: (n: number) => number;
  testId?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const s = fontPx;
  const model = useModelStore((st) => st.filePath);
  const key = sectionKey(model, section);
  const open = useSectionFolds((st) => foldIsOpen(st.open, model, section, defaultOpen));
  const group = level === "group";
  return (
    <div data-testid={testId} data-section={section} data-open={open ? "true" : "false"} style={{ marginTop: group ? 4 : 10, ...style }}>
      <DisclosureDetails
        open={open}
        onToggle={(now) => useSectionFolds.getState().setOpen(key, now)}
        summaryTestId={`fold-${section}`}
        summaryStyle={
          group
            ? { cursor: "pointer", padding: "1px 0" }
            : { borderBottom: "1px solid var(--pnv-border-faint)", paddingBottom: 3, marginBottom: 6, cursor: "pointer" }
        }
        summary={
          <span
            style={{
              fontSize: s(group ? 12 : 13),
              fontWeight: 600,
              color: group ? "var(--pnv-text-secondary)" : "var(--pnv-text-body)",
            }}
          >
            {title}
            {note != null && note !== "" && (
              <span data-testid={`fold-${section}-note`} style={{ fontWeight: 400, color: "var(--pnv-text-faint)", marginLeft: 6 }}>
                {note}
              </span>
            )}
          </span>
        }
      >
        {children}
      </DisclosureDetails>
    </div>
  );
}
