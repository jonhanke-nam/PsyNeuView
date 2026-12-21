"""A model's own matplotlib figures, captured as PNG images (#969).

When a model's script is run as written (``task_run_script``), the figures it
draws are kept instead of being thrown away: ``plt.show()`` captures every
open figure and closes them (as closing the windows would), ``savefig`` to a
path captures that figure instead of writing the file, and the figures still
open when the script ends are captured too.

What it never does:

* **write a file.** Each figure is drawn into memory (``io.BytesIO``) and
  handed back as base64 text in the task's answer. A path the model names in
  ``savefig`` is never opened or written, so the capture reaches no part of
  the file system at all; a figure's title or label is never used as a name.
* **import anything new into the model.** It uses matplotlib only when the
  model has already imported it, and the standard library otherwise.
* **send unbounded data.** At most ``MAX_FIGURES`` figures, each at most
  ``MAX_FIGURE_BYTES`` and ``MAX_PIXELS`` on its longer side, and
  ``MAX_TOTAL_BYTES`` in all; anything over is listed as left out, with why.

Standard library only at import, so the sandbox worker (a script in which
``app`` doesn't resolve) can load it as a sibling module.
"""

from __future__ import annotations

import base64
import io
import math
import os
import sys

#: At most this many figures are kept from one run of a script.
MAX_FIGURES = 20
#: Each figure's PNG at most this size.
MAX_FIGURE_BYTES = 5 * 1024 * 1024
#: All the figures' PNGs together at most this size (the answer's size).
MAX_TOTAL_BYTES = 25 * 1024 * 1024
#: A figure is drawn at most this many pixels on its longer side (its dpi is
#: lowered to fit), so a model asking for a vast figure can't exhaust memory.
MAX_PIXELS = 4000
#: The resolution a figure is drawn at, unless that makes it too big.
DPI = 144

_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def _is_path(fname) -> bool:
    """A file name or path, rather than an open file the model passed."""
    return isinstance(fname, (str, bytes, os.PathLike))


def _title(fig) -> str:
    """A figure's name for the page: its overall title, else its first
    axes' title, else its label, else "Figure n". Plain text, truncated."""
    text = ""
    try:
        sup = getattr(fig, "_suptitle", None)
        if sup is not None:
            text = sup.get_text()
        if not text:
            for ax in fig.get_axes():
                text = ax.get_title()
                if text:
                    break
        if not text:
            text = fig.get_label() or ""
    except Exception:
        text = ""
    text = " ".join(str(text).split())
    if not text:
        number = getattr(fig, "number", None)
        text = f"Figure {number}" if number is not None else "Figure"
    return text[:120]


def _png_size(data: bytes) -> tuple[int, int]:
    """Width and height from a PNG's header."""
    return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")


class FigureCapture:
    """Captures the figures one run of a script draws. One per task."""

    def __init__(self, max_figures=None, max_bytes=None, max_total=None, max_pixels=None, dpi=None):
        # The module's limits as they are when the capture starts.
        self.max_figures = MAX_FIGURES if max_figures is None else max_figures
        self.max_bytes = MAX_FIGURE_BYTES if max_bytes is None else max_bytes
        self.max_total = MAX_TOTAL_BYTES if max_total is None else max_total
        self.max_pixels = MAX_PIXELS if max_pixels is None else max_pixels
        self.dpi = DPI if dpi is None else dpi
        self.figures: list[dict] = []
        self.left_out: list[dict] = []
        self._total = 0
        self._seen: set[int] = set()
        self._orig_savefig = None
        self._orig_close = None
        self._installed = False

    # -- patches -----------------------------------------------------------

    def install(self) -> list:
        """Force the non-interactive Agg backend and route ``show`` and
        ``savefig`` to the capture. Returns callables that undo it."""
        try:
            import matplotlib
            matplotlib.use("Agg", force=True)
            import matplotlib.pyplot as plt
            from matplotlib.figure import Figure
        except ImportError:
            return []

        restore = []
        capture = self
        self._orig_savefig = Figure.savefig
        self._orig_close = plt.close
        orig_show = plt.show

        def savefig(fig, fname, *args, **kwargs):
            # An open file the model passed is the model's own; a path is
            # never written: the figure is captured instead.
            if not _is_path(fname):
                return capture._orig_savefig(fig, fname, *args, **kwargs)
            capture.capture(fig)
            return None

        def show(*args, **kwargs):
            capture.capture_open(close=True)

        Figure.savefig = savefig
        plt.show = show
        restore.append(lambda: setattr(Figure, "savefig", capture._orig_savefig))
        restore.append(lambda: setattr(plt, "show", orig_show))
        self._installed = True
        return restore

    # -- capturing ---------------------------------------------------------

    def _leave_out(self, fig, reason: str) -> None:
        self.left_out.append({"title": _title(fig), "reason": reason})

    def capture(self, fig) -> None:
        """Draw one figure as a PNG in memory and keep it, within the caps."""
        if id(fig) in self._seen:
            return
        self._seen.add(id(fig))
        if len(self.figures) >= self.max_figures:
            self._leave_out(fig, f"more than {self.max_figures} figures")
            return
        try:
            w, h = (float(v) for v in fig.get_size_inches())
        except Exception:
            self._leave_out(fig, "its size couldn't be read")
            return
        if not (math.isfinite(w) and math.isfinite(h)) or w <= 0 or h <= 0:
            self._leave_out(fig, "it has no size")
            return
        dpi = min(float(self.dpi), self.max_pixels / max(w, h))
        if dpi < 1:
            self._leave_out(fig, f"it is too large to draw within {self.max_pixels} pixels")
            return
        buf = io.BytesIO()
        try:
            save = self._orig_savefig or type(fig).savefig
            save(fig, buf, format="png", dpi=dpi)
        except Exception as e:
            self._leave_out(fig, f"it couldn't be drawn ({type(e).__name__}: {e})"[:300])
            return
        data = buf.getvalue()
        if not data.startswith(_PNG_SIGNATURE) or len(data) < 24:
            self._leave_out(fig, "it didn't draw as a PNG image")
            return
        if len(data) > self.max_bytes:
            self._leave_out(fig, f"its image is larger than {self.max_bytes // (1024 * 1024)} MB")
            return
        if self._total + len(data) > self.max_total:
            self._leave_out(fig, f"the figures together are larger than {self.max_total // (1024 * 1024)} MB")
            return
        self._total += len(data)
        width, height = _png_size(data)
        self.figures.append({
            "title": _title(fig),
            "png": base64.b64encode(data).decode("ascii"),
            "width": width,
            "height": height,
            "bytes": len(data),
        })

    def capture_open(self, close: bool = False) -> None:
        """Capture every figure still open (a ``plt.show()``, or the end of
        the script); with ``close``, close them as a shown window's closing
        would, so the next ``show`` captures only new ones."""
        pyplot = sys.modules.get("matplotlib.pyplot")
        if pyplot is None:
            return  # the model never used pyplot: nothing to capture
        try:
            from matplotlib._pylab_helpers import Gcf
            managers = list(Gcf.get_all_fig_managers())
        except Exception:
            return
        for manager in managers:
            fig = getattr(getattr(manager, "canvas", None), "figure", None)
            if fig is not None:
                self.capture(fig)
        if close:
            try:
                (self._orig_close or pyplot.close)("all")
            except Exception:
                pass
            self._seen.clear()

    def result(self) -> dict:
        """The answer's part: the figures, and what was left out and why."""
        return {
            "figures": self.figures,
            "figuresLeftOut": self.left_out,
            "figureLimits": {
                "figures": self.max_figures,
                "bytesEach": self.max_bytes,
                "bytesTotal": self.max_total,
                "pixels": self.max_pixels,
            },
        }
