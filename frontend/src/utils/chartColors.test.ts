/**
 * The chart colours stay apart for colour-blind viewers (#615).
 *
 * Reads the five chart colours from styles/palette.css in the order charts
 * give them out (CHART_SERIES), simulates red-blind (protanopia) and
 * green-blind (deuteranopia) vision (Machado, Oliveira and Fernandes 2009,
 * full severity), and checks that each colour differs from the next by a
 * CIEDE2000 ΔE of at least 8 for normal, red-blind and green-blind vision.
 * The old order put green straight after orange (ΔE 8.8 red-blind, at the
 * floor); this one keeps every neighbour at 19 or more.
 */
import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { CHART_OTHER, CHART_SERIES } from "./paletteColor";
import { ROLE_TOKENS } from "@/constants/pnlTypes";

const css = readFileSync(path.resolve(import.meta.dirname, "../styles/palette.css"), "utf8");
const hex = (token: string) => {
  const m = new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`${token} not in palette.css`);
  return m[1];
};

type Vec = [number, number, number];
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (h: string): Vec => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255)) as Vec;
const PROTAN = [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]];
const DEUTAN = [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]];
const sim = (l: Vec, m: number[][] | null): Vec =>
  m ? (m.map((row) => Math.min(1, Math.max(0, row[0] * l[0] + row[1] * l[1] + row[2] * l[2]))) as Vec) : l;
function lab([r, g, b]: Vec): Vec {
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
const rad = (d: number) => (d * Math.PI) / 180;
function deltaE2000([L1, a1, b1]: Vec, [L2, a2, b2]: Vec): number {
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1 = Math.hypot(a1p, b1), C2 = Math.hypot(a2p, b2);
  const h1 = ((Math.atan2(b1, a1p) * 180) / Math.PI + 360) % 360;
  const h2 = ((Math.atan2(b2, a2p) * 180) / Math.PI + 360) % 360;
  let dh = h2 - h1;
  if (C1 * C2 === 0) dh = 0;
  else if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin(rad(dh / 2));
  const Lb = (L1 + L2) / 2, Cbp = (C1 + C2) / 2;
  let hb = h1 + h2;
  if (C1 * C2 !== 0) hb = Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  const T = 1 - 0.17 * Math.cos(rad(hb - 30)) + 0.24 * Math.cos(rad(2 * hb)) + 0.32 * Math.cos(rad(3 * hb + 6)) - 0.2 * Math.cos(rad(4 * hb - 63));
  const dth = 30 * Math.exp(-(((hb - 275) / 25) ** 2));
  const RC = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
  const SC = 1 + 0.045 * Cbp, SH = 1 + 0.015 * Cbp * T;
  const RT = -Math.sin(rad(2 * dth)) * RC;
  const dL = L2 - L1, dC = C2 - C1;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

describe("chart colours (#615)", () => {
  const colours = CHART_SERIES.map(hex);

  it("are five, in the order blue, orange, purple, green, pink", () => {
    expect(colours).toEqual(["#1a73e8", "#e8710a", "#9334e6", "#0d904f", "#e52592"]);
  });

  for (const [vision, m] of [["normal", null], ["red-blind", PROTAN], ["green-blind", DEUTAN]] as const) {
    it(`keep each colour apart from the next for ${vision} vision (ΔE2000 ≥ 8)`, () => {
      for (let i = 0; i + 1 < colours.length; i++) {
        const d = deltaE2000(lab(sim(rgb(colours[i]), m)), lab(sim(rgb(colours[i + 1]), m)));
        expect(d, `${colours[i]} → ${colours[i + 1]}`).toBeGreaterThanOrEqual(8);
      }
    });
  }

  it("never use a role colour as a line colour", () => {
    const roles = new Set(Object.values(ROLE_TOKENS as Record<string, string>).map((t) => {
      const m = /--pnv-[a-z0-9-]+/.exec(t);
      return m ? hex(m[0]).toLowerCase() : t;
    }));
    for (const c of [...colours, hex(CHART_OTHER)]) expect(roles.has(c.toLowerCase()), c).toBe(false);
  });
});
