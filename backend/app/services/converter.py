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
    if uses_star_import(source):
        issues.append("Uses 'from psyneulink import *' instead of 'import psyneulink as pnl'")

    # Check for missing section banners
    if "# Mechanisms" not in source and "# ====" not in source:
        issues.append("Missing section banners (Mechanisms, Projections, Compositions)")

    return issues


def _get_pnl_public_names() -> set[str]:
    """Get the set of public names exported by psyneulink.

    This is used to know which bare names in a star-import file
    need to be prefixed with `pnl.`.
    """
    try:
        import psyneulink as pnl
        return {
            name for name in dir(pnl)
            if not name.startswith("_")
            and (isinstance(getattr(pnl, name), type) or name.isupper())
        }
    except ImportError:
        # Fallback: common PNL names if psyneulink isn't importable here
        return {
            "Composition", "AutodiffComposition",
            "TransferMechanism", "ProcessingMechanism", "IntegratorMechanism",
            "RecurrentTransferMechanism", "DDM", "LCAMechanism",
            "ObjectiveMechanism", "ComparatorMechanism",
            "ControlMechanism", "LearningMechanism",
            "MappingProjection", "ControlProjection", "LearningProjection",
            "AutoAssociativeProjection",
            "Linear", "Logistic", "ReLU", "SoftMax", "Exponential",
            "DriftDiffusionIntegrator", "SimpleIntegrator",
            "NodeRole", "TimeScale", "Context",
            "EveryNCalls", "AfterNCalls", "AtPass", "Always",
            "BeforeNode", "AfterNode", "AddEdgeTo", "RemoveEdgeFrom",
            "WithNode", "All", "Any", "Not",
            "IDENTITY_MATRIX", "FULL_CONNECTIVITY_MATRIX",
            "RANDOM_CONNECTIVITY_MATRIX", "RESULT", "OWNER_VALUE",
            "INPUT", "OUTPUT", "ENERGY", "ENTROPY",
        }


_STAR_IMPORT = re.compile(r"from\s+psyneulink\s+import\s+\*")
# Tokens after which a new statement starts.
_STATEMENT_ENDS = {tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.ENCODING}


def _tokens(source: str) -> list[tokenize.TokenInfo] | None:
    try:
        return list(tokenize.generate_tokens(io.StringIO(source).readline))
    except (tokenize.TokenError, SyntaxError):
        return None


def _statement_starts(tokens: list[tokenize.TokenInfo]):
    """The index of each token that starts a statement."""
    starts = True
    for i, tok in enumerate(tokens):
        if tok.type in (tokenize.NL, tokenize.COMMENT):
            continue
        if tok.type in _STATEMENT_ENDS:
            starts = True
            continue
        if starts:
            yield i
        starts = tok.type == tokenize.OP and tok.string == ";"


def _star_imports(tokens: list[tokenize.TokenInfo]) -> list[tuple[tuple[int, int], tuple[int, int]]]:
    """Where the code says ``from psyneulink import *``: the start and end of
    each, as (line, column). Not in a comment or a string (#834)."""
    found = []
    for i in _statement_starts(tokens):
        words = [t.string for t in tokens[i:i + 4]]
        if words == ["from", "psyneulink", "import", "*"]:
            found.append((tokens[i].start, tokens[i + 3].end))
    return found


def _import_statement_tokens(tokens: list[tokenize.TokenInfo]) -> set[int]:
    """The indexes of the tokens that are part of an import statement."""
    inside: set[int] = set()
    for i in _statement_starts(tokens):
        if tokens[i].string not in ("import", "from"):
            continue
        j = i
        while j < len(tokens) and tokens[j].type != tokenize.NEWLINE and tokens[j].string != ";":
            inside.add(j)
            j += 1
    return inside


def uses_star_import(source: str) -> bool:
    """Whether the code imports PsyNeuLink with ``from psyneulink import *``."""
    tokens = _tokens(source)
    if tokens is None:
        return _STAR_IMPORT.search(source) is not None
    return bool(_star_imports(tokens))


def _replace_spans(source: str, spans, text_for) -> str:
    """``source`` with each (start, end) span, as (line, column), replaced."""
    lines = source.split("\n")
    for (row, col), (end_row, end_col) in sorted(spans, reverse=True):
        lines[row - 1:end_row] = [lines[row - 1][:col] + text_for((row, col)) + lines[end_row - 1][end_col:]]
    return "\n".join(lines)


def convert_star_imports(source: str) -> tuple[str, bool]:
    """Convert `from psyneulink import *` to `import psyneulink as pnl`.

    Uses Python's tokenize module to safely walk the token stream,
    prefixing bare PNL class/constant names with `pnl.` while correctly
    skipping strings and comments: a comment or a string that mentions the
    star import is left as it is, too (#834).

    Returns (converted_source, was_converted). If the source doesn't
    use star imports, returns (source, False) unchanged.
    """
    tokens = _tokens(source)
    if tokens is None:
        if not _STAR_IMPORT.search(source):
            return source, False
    elif not _star_imports(tokens):
        return source, False

    pnl_names = _get_pnl_public_names()
    if not pnl_names:
        return source, False

    if tokens is None:
        # It doesn't tokenize, so it can't run either: rewrite the text as
        # best we can (less safe, but better than nothing).
        converted = _STAR_IMPORT.sub("import psyneulink as pnl", source)
        for name in sorted(pnl_names, key=len, reverse=True):
            # Only replace word-boundary matches not preceded by a dot
            converted = re.sub(
                rf"(?<!\.)(?<!\w)\b{re.escape(name)}\b(?!\s*=\s*(?!pnl\.))",
                f"pnl.{name}",
                converted,
            )
        return converted, True

    # Step 1: Replace the import statements themselves.
    converted = _replace_spans(source, _star_imports(tokens), lambda _: "import psyneulink as pnl")

    # Step 2: Find bare PNL names and prefix them.
    tokens = _tokens(converted)
    if tokens is None:  # can't happen: only whole statements were swapped
        return converted, True
    in_imports = _import_statement_tokens(tokens)
    insertions: list[tuple[tuple[int, int], tuple[int, int]]] = []

    for i, tok in enumerate(tokens):
        if tok.type != tokenize.NAME or tok.string not in pnl_names or i in in_imports:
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

        insertions.append((tok.start, tok.start))

    return _replace_spans(converted, insertions, lambda _: "pnl."), True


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
    import psyneulink as pnl

    source, _ = convert_star_imports(source)
    return model_sections.add_standard_format(source, version=getattr(pnl, "__version__", "unknown"))
