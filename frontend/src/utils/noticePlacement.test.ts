import { describe, expect, it } from "vitest";
import { noticeBox, pickNoticeCorner } from "./noticePlacement";

const W = 1440;
const H = 900;

describe("where the notices go (#533)", () => {
  it("top right when that covers no node", () => {
    const nodes = [{ x0: 200, y0: 300, x1: 400, y1: 360 }];
    expect(pickNoticeCorner(380, 30, W, H, nodes)).toBe("top-right");
  });

  it("the next clear corner when a tall stack would cover a node at the top right", () => {
    const tall = 260;
    const top = noticeBox("top-right", 380, tall, W, H);
    const node = { x0: top.x0 + 20, y0: top.y1 - 40, x1: top.x0 + 200, y1: top.y1 + 20 };
    expect(pickNoticeCorner(380, tall, W, H, [node])).toBe("bottom-right");
    const bottomRight = noticeBox("bottom-right", 380, tall, W, H);
    const node2 = { x0: bottomRight.x0 + 10, y0: bottomRight.y0 + 10, x1: bottomRight.x0 + 100, y1: bottomRight.y0 + 60 };
    expect(pickNoticeCorner(380, tall, W, H, [node, node2])).toBe("bottom-left");
  });

  it("top right when every corner would cover a node", () => {
    const everywhere = [{ x0: 0, y0: 0, x1: W, y1: H }];
    expect(pickNoticeCorner(380, 30, W, H, everywhere)).toBe("top-right");
  });
});
