/**
 * Which reply about a setting may be shown (#774).
 *
 * A settings store reads its values from the backend more than once (when the
 * page starts, and each time Settings opens), and the controls work while a
 * read is out. A reply that set off before the user's change holds the old
 * value: showing it would undo the change on screen until the save answers.
 * Each such store keeps one of these, and asks it before showing a reply.
 *
 * Reads can overtake each other too (#795): once a newer read's answer has
 * been shown, an older one's is out of date.
 */
export interface LatestChange {
  /**
   * Call as a read is sent. Ask the answer once, when there is a value to show:
   * it says whether that value is still current, and older reads no longer are.
   */
  read: () => () => boolean;
  /** Call as a change is sent. */
  change: () => {
    /** Whether no newer change has been made. */
    isLatest: () => boolean;
    /** Call once the change has answered or failed. */
    done: () => void;
  };
}

export function latestChange(): LatestChange {
  let changes = 0;
  let pending = 0;
  let reads = 0;
  let shown = 0;
  return {
    read: () => {
      const mine = ++reads;
      const sentAfter = changes;
      // Sent while a change is out, the backend may answer it first.
      const clean = pending === 0;
      return () => {
        if (!clean || changes !== sentAfter || mine < shown) return false;
        shown = mine;
        return true;
      };
    },
    change: () => {
      const mine = ++changes;
      pending += 1;
      let open = true;
      return {
        isLatest: () => changes === mine,
        done: () => {
          if (open) pending -= 1;
          open = false;
        },
      };
    },
  };
}
