/**
 * 点名识别:用户消息里独立出现的 `@<agent>` 即授权 Claude 在这一轮内把活委派给该 agent。
 *
 * 规则(2026-12-10 与用户逐条敲定):
 * - `@名字` 必须独立成词:`@gemini/cli`、邮箱地址、`@gemini-pro`、`@param` 这类写法都不会命中(边界细则见 BEFORE / AFTER)。
 * - 围栏代码块与行内代码里的内容不算:贴一段含 `@gemini` 的日志或代码不是点名。
 * - 大小写不敏感(`@Gemini` 也算),返回值统一小写。
 */

/** 抹掉围栏代码块与行内代码(换成等长空白,不挪动其余字符的位置) */
export function stripCode(text: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  // 围栏:``` 或 ~~~ 起,到同类围栏止;未闭合的围栏一直算到文末(用户还没打完的代码块同样不该命中)
  let out = text.replace(/(^|\n)([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(\n[ \t]*\3[^\n]*(?=\n|$)|$)/g, (m) => blank(m));
  // 行内代码:成对反引号之间
  out = out.replace(/`[^`\n]*`/g, (m) => blank(m));
  return out;
}

/**
 * 边界:前后都不能是会把它连成别的词的 ASCII 字符。
 * - 前面不能是字母数字或 `_ . - / @`(挡掉邮箱 `a@gemini.com`、路径、`@@`)
 * - 后面不能是字母数字或 `_ - /`,也不能是「点 + 字母数字」(挡掉 `@gemini-pro`、`@gemini/cli`、`@gemini.com`)
 * 中文不打空格是常态,所以汉字和中文标点紧挨着也算独立:「让@gemini看看」「先这样。@gemini」都命中。
 */
const BEFORE = String.raw`(?<![A-Za-z0-9_.\-/@])`;
const AFTER = String.raw`(?![A-Za-z0-9_\-/]|\.[A-Za-z0-9])`;

/**
 * 找出消息里点了名的 agent。
 * @param enabled 已启用的 agent id(小写)
 */
export function parseMentions(text: string, enabled: readonly string[]): string[] {
  if (!text || enabled.length === 0) return [];
  const clean = stripCode(text);
  const hit: string[] = [];
  for (const id of enabled) {
    const name = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`${BEFORE}@${name}${AFTER}`, 'i');
    if (re.test(clean)) hit.push(id);
  }
  return hit;
}
