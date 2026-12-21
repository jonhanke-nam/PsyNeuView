/**
 * "Your model's plots" (#969): each figure the script drew is shown as its
 * PNG with its title and an Export menu; what was left out, an error in the
 * script and out-of-date plots are said in plain words.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ModelPlotsView, figureFileNames, type ScriptPlots } from "./ModelPlots";

const PNG = "iVBORw0KGgo=";
const plots = (over: Partial<ScriptPlots> = {}): ScriptPlots => ({
  figures: [
    { title: "Energy by cycle", png: PNG, width: 640, height: 480 },
    { title: "<b>Figure 2</b>", png: PNG, width: 320, height: 240 },
  ],
  figuresLeftOut: [],
  scriptError: null,
  ...over,
});
const render = (p: ScriptPlots, stale = false) =>
  renderToStaticMarkup(createElement(ModelPlotsView, { plots: p, modelPath: "/m/botvinick.py", stale }));

describe("ModelPlotsView (#969)", () => {
  it("shows each figure as its PNG, with its title and an Export menu", () => {
    const html = render(plots());
    expect(html.match(/data-testid="model-plot"/g)).toHaveLength(2);
    expect(html).toContain(`src="data:image/png;base64,${PNG}"`);
    expect(html).toContain("Energy by cycle");
    expect(html).toContain('data-testid="model-plot-0-export"');
    expect(html).toContain('data-testid="model-plot-1-export"');
    // A title is text, never markup.
    expect(html).toContain("&lt;b&gt;Figure 2&lt;/b&gt;");
    expect(html).not.toContain("model-plots-stale");
  });

  it("says when there are none, what was left out and why, and where the script stopped", () => {
    const html = render(
      plots({
        figures: [],
        figuresLeftOut: [{ title: "Figure 21", reason: "more than 20 figures" }],
        scriptError: { type: "ValueError", message: "bad", line: 7 },
      }),
    );
    expect(html).toContain("The script didn&#x27;t draw any plots.");
    expect(html).toContain("Not shown: Figure 21, because more than 20 figures.");
    expect(html).toContain("The script stopped with ValueError (line 7): bad");
  });

  it("dims out-of-date plots and says so", () => {
    const html = render(plots(), true);
    expect(html).toContain('data-testid="model-plots-stale"');
    expect(html).toContain("opacity:0.45");
  });

  it("names the exported files after the model and each plot, numbered when they repeat", () => {
    const f = { png: PNG, width: 1, height: 1 };
    expect(figureFileNames("/m/botvinick.py", [{ ...f, title: "Figure 1" }, { ...f, title: "Figure 1" }, { ...f, title: "Energy" }])).toEqual([
      "botvinick.figure-1.png",
      "botvinick.figure-1-2.png",
      "botvinick.energy.png",
    ]);
  });
});
