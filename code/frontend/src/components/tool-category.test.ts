import { describe, expect, it } from "vitest";
import { toolCategory } from "./shared";

describe("toolCategory", () => {
  it("委派工具归编排类,与 Task 同色,不落进 mcp 的中性灰", () => {
    expect(toolCategory("mcp__xuanji__delegate")).toBe("orch");
    expect(toolCategory("Task")).toBe("orch");
  });

  it("其余 mcp 工具与未知工具仍是中性色", () => {
    expect(toolCategory("mcp__flomo__memo_create")).toBe("other");
    expect(toolCategory("ToolSearch")).toBe("other");
  });

  it("内置工具的分类不变", () => {
    expect(toolCategory("Bash")).toBe("exec");
    expect(toolCategory("Skill")).toBe("skill");
    expect(toolCategory("Read")).toBe("read");
    expect(toolCategory("Edit")).toBe("write");
  });
});
