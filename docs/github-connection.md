# Connecting to GitHub (#639)

*Settings ▸ General ▸ GitHub ▸ Connect to GitHub* is one switch for
everything PsyNeuView sends to GitHub. It is **on by default**.

Why on: it is a connection, not an automatic behaviour. Each automatic thing
that uses GitHub already has its own switch, with its own default chosen for
consent: automatic PsyNeuLink updates (General ▸ PsyNeuLink version),
checking your checkouts for upstream changes (Developer, off by default), and
the Mac app's update checks (General ▸ Updates). The default PsyNeuLink,
*Latest development*, is installed from GitHub, so off by default would break
a new install. The switch is for people who don't want PsyNeuView talking to
GitHub at all.

With it off, no request from PsyNeuView reaches github.com,
api.github.com or GitHub Pages, and every feature that needs GitHub says, in
the same words: *"GitHub is turned off. To use it, turn on Settings ▸ General ▸
GitHub ▸ Connect to GitHub."* Turning it back on takes effect at once.

The backend keeps the setting in `~/.psyneuview.json` (`"github": {"enabled":
false}`); `GET`/`POST /api/settings/github`. Inside the Mac app, the page
also hands it to the app through the `pnvSettings` bridge (key
`githubConnection`), so the app knows it before the page loads.

## Every GitHub call, and what happens with the switch off

### Backend (`backend/app/services`)

| Where | What it sends | Off |
|---|---|---|
| `clone_manager.ensure_clone` | `git clone` / `git fetch` of a PsyNeuLink source (Settings ▸ PsyNeuLink version, Developer ▸ Switch to, the start-time automatic update) | No clone. A copy already on this computer is used as last downloaded, and the install log says so; a branch the copy doesn't have is refused with the message. |
| `clone_manager.clone_into` | `git clone` for *Another local checkout…* into an empty folder | Refused with the message. |
| `POST /api/settings/install` | starts either of the two above | Refused (409, `reason: github_off`) before a job starts when it would need GitHub. |
| `pnl_freshness.check` | GitHub compare API: how far behind its branch the installed PsyNeuLink is | Not asked; `status: unknown`, `github_off: true`, the message as `detail`. |
| `pnl_updates.run_at_start` | installs a ready automatic update from GitHub at start | Skipped ("GitHub is turned off"); the update stays ready. |
| `branch_lookup` | GitHub API: a repo's branches, for the Branch box | Refused (409, `reason: github_off`). |
| `github_files` | GitHub API: tree and file contents for *File ▸ Import ▸ From GitHub repo…* | Refused (409, `reason: github_off`). |
| `github_auth` | `GET api.github.com/user` to check a token | Not checked; no token is used. Turning the switch on looks it up again. |
| `checkout_updates.check` / `pull` | `git fetch` of a checkout's remote (Developer ▸ Keep your checkouts current) | A remote on GitHub isn't fetched; the checkout says so. A remote elsewhere is fetched as usual. |
| `running_from.fetch` | `git fetch` for Settings ▸ About ▸ Check now | A remote on GitHub isn't fetched; Check now says so. |

Not GitHub, and not affected: `pnl_releases` (PyPI), the assistant's model
providers, and every local `git` command (status, rev-parse, checkout).

### Frontend (`frontend/src`)

The page never contacts GitHub itself: every GitHub feature goes through the
backend calls above. What it shows with the switch off:

- File ▸ Import ▸ From GitHub repo…: a notice in place of the form.
- Settings ▸ General ▸ PsyNeuLink version and Developer ▸ Switch to: the
  notice above the choice; a switch that needs a download is refused with it.
- The PsyNeuLink update status, the checkouts' status and About ▸ Check now:
  the message where the result would be.

Links to GitHub pages (About, the course notebooks, the docs links in
walkthroughs) are ordinary links: they open in your browser only when you
click them, and are not requests from PsyNeuView.

### Mac app (`jonhanke-nam/PsyNeuView-MacApp`)

| What | Off |
|---|---|
| App update checks (Sparkle: the appcast on GitHub Pages, the download from GitHub releases), at launch and hourly | Not made; the log says why. *Check for updates automatically* keeps its own value and is shown as paused. |
| *Check for App Updates…* (App menu) | Says GitHub is turned off and offers to open Settings. |
| A PsyNeuView checkout's pull at launch and *Update checkout*, the branch list (`git fetch`) | Not fetched; the start-up checklist says why. |
| PsyNeuLink refresh after a pull (`git ls-remote`, `pip install git+https://github.com/…`) | Not made. |
| First-time setup (clone PsyNeuView or PsyNeuLink, GitHub sign-in) | Runs before the page has ever loaded, so the switch has no value yet; unchanged. |

Build scripts (`scripts/fetch-*.sh`, `release.sh`) run on a developer's
machine or CI, never in the app, and are not affected.
