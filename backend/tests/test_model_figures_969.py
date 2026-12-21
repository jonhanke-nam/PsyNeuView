"""A model's own matplotlib figures, captured when its script runs (#969).

One test goes the whole way through the sandbox; the others call the task
in-process, which is quicker and checks the same capture.
"""

import base64

import pytest

pytest.importorskip("matplotlib")

from app.services import model_figures  # noqa: E402
from app.services.sandbox_worker import task_run_script  # noqa: E402

PNG = b"\x89PNG\r\n\x1a\n"

ONE_PLOT = (
    "import matplotlib.pyplot as plt\n"
    "plt.plot([0, 1, 2], [0, 1, 4])\n"
    "plt.title('Squares')\n"
    "plt.show()\n"
)


def test_a_script_that_plots_returns_one_png_through_the_sandbox(tmp_path):
    from app.services.sandbox import run_in_sandbox

    model = tmp_path / "plots.py"
    model.write_text(ONE_PLOT)
    result = run_in_sandbox("run_script", {"file_path": str(model)})
    assert result.get("scriptError") is None, result
    assert len(result["figures"]) == 1
    fig = result["figures"][0]
    assert fig["title"] == "Squares"
    assert base64.b64decode(fig["png"]).startswith(PNG)
    assert fig["width"] > 0 and fig["height"] > 0
    assert result["figuresLeftOut"] == []


def test_figures_left_open_at_the_end_are_captured_and_an_error_keeps_earlier_ones(tmp_path):
    model = tmp_path / "open.py"
    model.write_text(
        "import matplotlib.pyplot as plt\n"
        "fig, ax = plt.subplots()\n"
        "ax.plot([1, 2])\n"
        "fig.suptitle('Left open')\n"
        "plt.show()\n"
        "plt.figure(); plt.plot([3, 4])\n"
        "raise ValueError('after the plots')\n"
    )
    result = task_run_script({"file_path": str(model)})
    assert [f["title"] for f in result["figures"]] == ["Left open", "Figure 1"]
    assert result["scriptError"]["type"] == "ValueError"
    assert result["scriptError"]["line"] == 7


def test_the_caps_on_number_and_size(tmp_path, monkeypatch):
    monkeypatch.setattr(model_figures, "MAX_FIGURES", 3)
    model = tmp_path / "many.py"
    model.write_text(
        "import matplotlib.pyplot as plt\n"
        "for i in range(5):\n"
        "    plt.figure(); plt.plot([i, i + 1])\n"
        "plt.show()\n"
        # A vast figure is drawn within the pixel cap, not at its size.
        "plt.figure(figsize=(1000, 1000)); plt.plot([0, 1]); plt.show()\n"
    )
    result = task_run_script({"file_path": str(model)})
    assert len(result["figures"]) == 3
    assert [x["reason"] for x in result["figuresLeftOut"]] == ["more than 3 figures"] * 3
    assert result["figureLimits"]["figures"] == 3

    capture = model_figures.FigureCapture(max_bytes=100)
    import matplotlib.pyplot as plt

    restore = capture.install()
    try:
        fig = plt.figure()
        plt.plot([0, 1])
        capture.capture(fig)
    finally:
        for r in restore:
            r()
        plt.close("all")
    assert capture.figures == []
    assert capture.left_out[0]["reason"].startswith("its image is larger than")


def test_a_vast_figure_is_drawn_within_the_pixel_cap(tmp_path):
    model = tmp_path / "vast.py"
    model.write_text("import matplotlib.pyplot as plt\nplt.figure(figsize=(500, 20)); plt.show()\n")
    result = task_run_script({"file_path": str(model)})
    fig = result["figures"][0]
    assert max(fig["width"], fig["height"]) <= model_figures.MAX_PIXELS


def test_the_capture_never_writes_where_the_model_names(tmp_path):
    """savefig to a path, inside or outside the model's folder, writes no
    file: the figure is captured instead. A title that looks like a path is
    only text."""
    folder = tmp_path / "model"
    folder.mkdir()
    outside = tmp_path / "outside.png"
    inside = folder / "inside.png"
    model = folder / "escape.py"
    model.write_text(
        "import matplotlib.pyplot as plt\n"
        "fig = plt.figure(); plt.plot([0, 1]); plt.title('../../etc/passwd')\n"
        f"fig.savefig({str(outside)!r})\n"
        f"plt.savefig({str(inside)!r})\n"
        "plt.figure(); plt.plot([1, 0])\n"
        f"plt.savefig('../relative.png')\n"
    )
    result = task_run_script({"file_path": str(model)})
    assert not outside.exists() and not inside.exists()
    assert not (tmp_path / "relative.png").exists()
    assert sorted(p.name for p in tmp_path.rglob("*")) == ["escape.py", "model"]
    # Each figure once, savefig'd or still open at the end.
    assert [f["title"] for f in result["figures"]] == ["../../etc/passwd", "Figure 2"]
    assert all("path" not in f for f in result["figures"])
