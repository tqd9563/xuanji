import { describe, expect, it } from "vitest";
import type { DelegationView } from "@/api/types";
import { atQuery, changedLines, findMentions, fmtDur, matchDelegations, mergeViews, splitMentions } from "./delegate";

const view = (over: Partial<DelegationView>): DelegationView => ({
  id: "d-1", threadId: "d-1", round: 1, toolUseId: null, agent: "gemini", agentLabel: "Gemini", scene: "ask", state: "ok",
  failure: null, message: null, userText: "", brief: "", startedAt: 1, durationMs: 0, toolCalls: 0, model: null, log: [],
  answer: null, answerBytes: null, answerPath: null, draft: null, ...over,
});

describe("点名识别(与后端 mentions.ts 同一套规则)", () => {
  const on = ["gemini"];
  // 这张表与后端 tests/delegate.test.ts 的「点名识别」逐条对应:改规则时两边一起改
  it.each([
    ["@gemini 看看这个方案", true],
    ["这个方案让 @gemini 也看看", true],
    ["先这样。@Gemini", true],
    ["让@gemini看看", true],
    ["(@gemini)", true],
    ["@gemini.", true],
    ["foo@gemini", false],
    ["路径 /@gemini", false],
    ["@gemini.com", false],
    ["装一下 @gemini/cli 这个包", false],
    ["发到 someone@gemini.com", false],
    ["@gemini-pro 是什么", false],
    ["@geminis", false],
    ["不点名的普通消息", false],
  ])("%s → %s", (text, hit) => {
    expect(findMentions(text, on).length > 0).toBe(hit);
  });

  it("代码里的不算;没有启用的 agent 时什么都不算", () => {
    expect(findMentions("日志里有 `@gemini ` 这个词", on)).toEqual([]);
    expect(findMentions("```\n@gemini 看看\n```\n贴的代码", on)).toEqual([]);
    expect(findMentions("```\ncode\n```\n@gemini 这句在围栏外", on)).toEqual(["gemini"]);
    expect(findMentions("@gemini 看看", [])).toEqual([]);
  });

  it("气泡高亮:只把点名那一截切出来,其余原样", () => {
    expect(splitMentions("让 @gemini 也看看 a@gemini.com", on)).toEqual([
      { text: "让 ", mention: false },
      { text: "@gemini", mention: true },
      { text: " 也看看 a@gemini.com", mention: false },
    ]);
    expect(splitMentions("没有点名", on)).toEqual([{ text: "没有点名", mention: false }]);
  });
});

describe("@ 联想的触发", () => {
  it("光标前正在打 @xx 才触发,返回已打的部分", () => {
    expect(atQuery("这个方案让 @", 7)).toBe("");
    expect(atQuery("这个方案让 @ge", 9)).toBe("ge");
    expect(atQuery("让@Gem", 5)).toBe("gem");
    expect(atQuery("@", 1)).toBe("");
  });

  it("邮箱、已经打完并空了一格、光标不在 @ 后面,都不触发", () => {
    expect(atQuery("mail a@b", 8)).toBeNull();
    expect(atQuery("@gemini 看看", 10)).toBeNull();
    expect(atQuery("没有 at 符号", 8)).toBeNull();
  });

  it("代码块与行内代码里的 @ 不触发", () => {
    expect(atQuery("```\n@par", 8)).toBeNull();
    expect(atQuery("看 `@over", 8)).toBeNull();
  });
});

describe("委派卡与工具调用的对位", () => {
  it("有工具调用 id 的按 id 对,和顺序无关", () => {
    const a = view({ id: "a", toolUseId: "t2", startedAt: 1 });
    const b = view({ id: "b", toolUseId: "t1", startedAt: 2 });
    const m = matchDelegations(["t1", "t2"], [a, b]);
    expect(m.get(0)?.id).toBe("b");
    expect(m.get(1)?.id).toBe("a");
  });

  it("没记下 id 的老记录按先后顺序补位,不抢已按 id 对上的位置", () => {
    const byId = view({ id: "x", toolUseId: "t2", startedAt: 5 });
    const old1 = view({ id: "o1", startedAt: 1 });
    const old2 = view({ id: "o2", startedAt: 9 });
    const m = matchDelegations(["hist-0", "t2", "hist-7"], [old2, byId, old1]);
    expect([m.get(0)?.id, m.get(1)?.id, m.get(2)?.id]).toEqual(["o1", "x", "o2"]);
  });

  it("记录比调用少时,多出来的调用没有卡(退回通用工具卡)", () => {
    const m = matchDelegations(["t1", "t2"], [view({ id: "a", toolUseId: "t1" })]);
    expect(m.has(1)).toBe(false);
  });

  it("合并视图:同一编号以后来的为准,按开始时间排序", () => {
    const run = view({ id: "a", state: "running", startedAt: 2 });
    const done = view({ id: "a", state: "ok", startedAt: 2 });
    const other = view({ id: "b", startedAt: 1 });
    expect(mergeViews([run, other], [done]).map((v) => [v.id, v.state])).toEqual([["b", "ok"], ["a", "ok"]]);
  });
});

describe("卡片文案", () => {
  it("用时:不足一分钟只给秒,否则 m 加两位秒", () => {
    expect(fmtDur(21_400)).toBe("21s");
    expect(fmtDur(450_000)).toBe("7m30s");
    expect(fmtDur(81_000)).toBe("1m21s");
  });

  it("草稿改动:只算新出现的非空行", () => {
    expect([...changedLines("a\nb\n\nc", "a\nB\n\nc\nd")]).toEqual(["B", "d"]);
  });
});
