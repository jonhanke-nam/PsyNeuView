/**
 * What a GitHub feature shows while Connect to GitHub is off (#639): the same
 * sentence everywhere, and a way to the switch. Inside Settings ▸ General,
 * where the switch is on screen, the way there is left out.
 */

import { openSettings } from "@/components/common/settings/sections";
import { GITHUB_OFF_MESSAGE, useGitHubEnabled } from "@/stores/githubStore";
import { Button } from "./Button";

export function GitHubOffNotice({
  testId = "github-off-notice",
  showSettingsLink = true,
  what,
  onOpenSettings,
}: {
  testId?: string;
  /** False where the switch itself is on screen. */
  showSettingsLink?: boolean;
  /** What can't be done, said first: "Open from GitHub isn't available." */
  what?: string;
  /** Called before Settings opens: a dialog showing the notice closes itself. */
  onOpenSettings?: () => void;
}) {
  return (
    <div
      data-testid={testId}
      role="status"
      style={{
        padding: "8px 10px",
        borderRadius: 4,
        border: "1px solid var(--pnv-warning-border)",
        background: "var(--pnv-warning-tint)",
        color: "var(--pnv-warning-text-on-tint)",
        fontSize: "var(--pnv-fs-12)",
        lineHeight: 1.4,
        marginBottom: 8,
      }}
    >
      {what ? `${what} ` : ""}
      {GITHUB_OFF_MESSAGE}
      {showSettingsLink && (
        <>
          {" "}
          <Button kind="link" data-testid={`${testId}-open-settings`} onClick={() => {
              onOpenSettings?.();
              openSettings("general");
            }}>
            Open Settings
          </Button>
        </>
      )}
    </div>
  );
}

/** The notice while GitHub is off, and nothing while it is on. */
export function GitHubOffNoticeIfOff(props: Parameters<typeof GitHubOffNotice>[0]) {
  const enabled = useGitHubEnabled();
  return enabled ? null : <GitHubOffNotice {...props} />;
}
