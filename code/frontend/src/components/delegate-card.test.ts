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

describe("守卫:草稿抽屉开着时 Esc 不连带退回看板", () => {
  // 2026-12-11 浏览器实测踩到:从看板进入的派发页里,Esc 关抽屉的同时还把页面切回了会话看板
  it("派发页「Esc 返回看板」的判断里排除了打开着的抽屉", () => {
    // 用 vite 的 ?raw 取源码,不引 node:fs——前端 tsconfig 不含 node 类型
    const src = Object.values(import.meta.glob("../views/Dispatch.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>)[0]!;
    const i = src.indexOf("location.hash = 'sessions';", src.indexOf("e.key === 'Escape'"));
    expect(i).toBeGreaterThan(0);
    expect(src.slice(i - 260, i)).toContain(".drawer.show");
  });
});
