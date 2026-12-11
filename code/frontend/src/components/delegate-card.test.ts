import { describe, expect, it } from "vitest";
import { splitBlocks } from "./DelegateCard";

describe("草稿按块切分(标出改动时逐块渲染)", () => {
  it("围栏代码整块、列表逐项、其余按空行分段", () => {
    const src = "# 标题\n\n一段话\n接着这段\n\n- 甲\n- 乙\n  续行\n1. 一\n\n```\ncode a\n\ncode b\n```\n尾巴";
    expect(splitBlocks(src)).toEqual([
      { text: "# 标题", kind: "other" },
      { text: "一段话\n接着这段", kind: "other" },
      { text: "- 甲", kind: "item" },
      { text: "- 乙\n  续行", kind: "item" },
      { text: "1. 一", kind: "item" },
      { text: "```\ncode a\n\ncode b\n```", kind: "fence" },
      { text: "尾巴", kind: "other" },
    ]);
  });

  it("没闭合的围栏一直算到文末", () => {
    expect(splitBlocks("```\na\nb")).toEqual([{ text: "```\na\nb", kind: "fence" }]);
  });
});
