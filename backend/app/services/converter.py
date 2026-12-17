"""Convert free-form PsyNeuLink .py files to the standardized format.

Convert to Standard Format adds the header and the section headings to the
person's own file and keeps their code as it is, with the original beside it as
<filename>.original.py (#806). It used to write the model out again from the
objects it built, which lost whatever the writer didn't know.

Also provides star-import conversion: rewrites `from psyneulink import *`
to `import psyneulink as pnl` with all bare PNL class references prefixed.
"""

import io
import re
import shutil
import tokenize
from pathlib import Path

from app.services.assistant import review as assistant_review
from app.services.assistant.review import require_runnable
from app.services.clone_manager import artifact_path
from app.services import model_compare, model_sections
from app.services.file_writer import file_edit_lock, write_model_source


def is_standardized_format(source: str) -> bool:
    """Check if a source file is in the standardized PsyNeuLink format."""
    return model_sections.is_standard(source)


def detect_format_issues(source: str) -> list[str]:
    """Detect potential issues with a free-form file.

    Returns a list of issue descriptions, or empty list if the file
    looks like it's already in standardized format.
    """
    issues = []

    if not is_standardized_format(source):
        issues.append("Missing standardized format header")

    # Check for 'from psyneulink import *' (non-standard import)
    if re.search(r"from\s+psyneulink\s+import\s+\*", source):
        issues.append("Uses 'from psyneulink import *' instead of 'import psyneulink as pnl'")

    # Check for missing section banners
    if "# Mechanisms" not in source and "# ====" not in source:
        issues.append("Missing section banners (Mechanisms, Projections, Compositions)")

    return issues


# How long a running runner may leave the report unknown before it is asked again.
STALE_REPORT_SECONDS = 10


def _get_pnl_public_names() -> set[str]:
    """The classes and constants PsyNeuLink exports, to know which bare names
    in a star-import file need ``pnl.`` before them.

    The model runner says them when it starts (#816), so this waits for it: a
    guess would convert half a file. Empty when PsyNeuLink can't be loaded.
    """
    from app.services import runner_report, sandbox

    if runner_report.facts() is None:
        # A runner whose process has been stopped never says anything again
        # until it is started, so start it, rather than wait the whole
        # timeout for nothing (the rc4 batch's assistant-on run, #840).
        worker = sandbox._get_warm_worker()
        if worker is not None and not worker.is_alive():
            worker.restart()
        report = runner_report.wait(min(STALE_REPORT_SECONDS, sandbox.WORKER_READY_TIMEOUT))
        if report["status"] == "unknown" and worker is not None and worker.is_alive():
            # Running, and still nothing: what it said went somewhere else
            # (#840). Started again, it says it again.
            worker.restart()
    facts = runner_report.wait(sandbox.WORKER_READY_TIMEOUT)["facts"]
    return set(facts["public_names"]) if facts else set()


def convert_star_imports(source: str) -> tuple[str, bool]:
    """Convert `from psyneulink import *` to `import psyneulink as pnl`.

    Uses Python's tokenize module to safely walk the token stream,
    prefixing bare PNL class/constant names with `pnl.` while correctly
    skipping strings and comments.

    Returns (converted_source, was_converted). If the source doesn't
    use star imports, returns (source, False) unchanged.
    """
    # Check if conversion is needed
    star_import_pattern = re.compile(r"from\s+psyneulink\s+import\s+\*")
    if not star_import_pattern.search(source):
        return source, False

    pnl_names = _get_pnl_public_names()
    if not pnl_names:
        return source, False

    # Also collect names used in the source to avoid prefixing unused ones
    # (optimization, not strictly necessary)

    # Step 1: Replace the import line
    converted = star_import_pattern.sub("import psyneulink as pnl", source)

    # Step 2: Use tokenize to find bare PNL names and prefix them.
    # We rebuild the source from tokens, inserting "pnl." before matches.
    try:
        tokens = list(tokenize.generate_tokens(io.StringIO(converted).readline))
    except tokenize.TokenError:
        # If tokenization fails, fall back to regex (less safe but better than nothing)
        for name in sorted(pnl_names, key=len, reverse=True):
            # Only replace word-boundary matches not preceded by a dot
            converted = re.sub(
                rf"(?<!\.)(?<!\w)\b{re.escape(name)}\b(?!\s*=\s*(?!pnl\.))",
                f"pnl.{name}",
                converted,
            )
        return converted, True

    # Walk tokens and build replacement map: (row, col) → "pnl." prefix to insert
    insertions: list[tuple[int, int, str]] = []  # (line, col, name)

    for i, tok in enumerate(tokens):
        if tok.type != tokenize.NAME:
            continue
        if tok.string not in pnl_names:
            continue

        # Skip if already preceded by "pnl." (check previous token)
        if i > 0:
            prev = tokens[i - 1]
            if prev.type == tokenize.OP and prev.string == ".":
                continue

        # Skip if this is the left-hand side of an assignment at module scope
        # (e.g., `result = ...` where result happens to be a PNL name)
        # We allow this because it's the variable being assigned, not a PNL reference.
        # However, the name on the RHS should still be prefixed.
        # The check: if the NEXT non-whitespace token is `=` (but not `==`), skip.
        if i + 1 < len(tokens):
            nxt = tokens[i + 1]
            if nxt.type == tokenize.OP and nxt.string == "=" and (
                i + 2 >= len(tokens) or tokens[i + 2].string != "="
            ):
                continue

        # Skip if inside the import line itself (already handled)
        line_text = converted.split("\n")[tok.start[0] - 1] if tok.start[0] > 0 else ""
        if "import psyneulink" in line_text:
            continue

        insertions.append((tok.start[0], tok.start[1], tok.string))

    if not insertions:
        return converted, True  # Import was converted but no bare names found

    # Apply insertions in reverse order (so offsets don't shift)
    lines = converted.split("\n")
    for line_no, col, name in reversed(insertions):
        line_idx = line_no - 1
        line = lines[line_idx]
        lines[line_idx] = line[:col] + "pnl." + line[col:]

    return "\n".join(lines), True


def convert_to_standard_format(file_path: str, backup: bool = True) -> tuple[str, str]:
    """Put the model at ``file_path`` in the standard format, keeping the
    person's code as they wrote it: only the header, the section headings and,
    where missing, the ``pnl`` import are added (``model_sections``).

    Both are built and compared before anything is written (#806): a
    conversion that would change the model raises ``model_compare.NotTheSame``.

    Returns the new source code, and what was compared in words.
    """
    path = Path(file_path)
    # Assistant-written content runs only once reviewed (#179).
    require_runnable(file_path)
    if assistant_review.is_tracked(file_path):
        raise ValueError(
            "the AI assistant wrote this file, and changed code has to be reviewed before it may run, so the "
            "converted model can't be compared with this one. Nothing was changed."
        )
    original_source = _as_written(path)
    new_source = standard_source(original_source)
    compared = model_compare.require_same(file_path, new_source)
    # From the last look at the file to the write, no save from the app can
    # come in between and be written over: it waits, then finds the file
    # changed and is refused as out of date (#806). Another editor isn't
    # held by this; the check below is all there is for one.
    with file_edit_lock(file_path):
        if _as_written(path) != original_source:
            raise ValueError("the file changed while it was being converted. Nothing was changed; try again.")

        # Back up original (redirected out of tree for managed clones — #349)
        if backup:
            backup_path = artifact_path(path.with_suffix(".original.py"))
            shutil.copy2(path, backup_path)

        write_model_source(path, new_source, reason="convert", detail="convert to standard format")
    return new_source, compared


def converted_copy(source_path: str, source: str, target: str) -> tuple[str, str]:
    """``source``, the model at ``source_path``, in the standard format, for a
    new file at ``target`` (#806: Save a converted copy as…). Built where the
    copy goes and compared with the original before the caller writes it;
    nothing is written here, and the original is never changed.

    Returns the copy's text and what was compared in words.
    """
    require_runnable(source_path)
    if assistant_review.is_tracked(source_path):
        raise ValueError(
            "the AI assistant wrote this file, and changed code has to be reviewed before it may run, so the "
            "converted copy can't be compared with it. Nothing was saved."
        )
    new_source = standard_source(source)
    compared = model_compare.require_same(source_path, new_source, before_text=source, at=target)
    return new_source, compared


def _as_written(path: Path) -> str:
    """The file's text with its own line endings."""
    with path.open(encoding="utf-8", newline="") as f:
        return f.read()


def standard_source(source: str) -> str:
    """``source`` in the standard format. Runs nothing."""
    from app.services.settings_info import pnl_version

    source, _ = convert_star_imports(source)
    return model_sections.add_standard_format(source, version=pnl_version())
