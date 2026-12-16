/**
 * 回答里的本地 HTML 文件路径 → 可点链接。
 *
 * 浏览器禁止 http 页面导航到 file://(Chrome 报 Not allowed to load local resource),
 * 所以链接只是个载体:href 统一写成 file:// URL,点击由 shared.tsx 的全局点击接管
 * 交给后端 `open <路径>`,在 Mac 上用系统默认浏览器打开。
 *
 * 识别三种写法(有无 file:// 前缀都认,~/ 开头的由后端展开):
 * 1. 行内代码整段是路径:`/Users/x/a.html`
 * 2. 正文里的裸路径:原型在 /Users/x/a.html,请查看
 * 3. 显式链接:[原型](file:///Users/x/a.html)(需配合 localHtmlUrlTransform 放行 file:)
 * 代码块(pre)里的不动:那是代码内容,不是给人点的。
 */

const EXT = String.raw`\.html?`;
/** 行内代码:整段(去首尾空白)就是一个路径,允许中间有空格 */
const WHOLE_RX = new RegExp(String.raw`^(?:file://)?((?:~/|/)[^\n]*?${EXT})$`, 'i');
/** 正文裸路径:不含空白与常见中英文标点;前面不能紧贴字母数字或 URL 字符(排除 https://x/a.html 与相对路径) */
const STOP = String.raw`\s\`'"<>()（）\[\]{}，。；：！？、|*`;
const INLINE_RX = new RegExp(
  String.raw`(?<![\w.:/~-])(?:file://)?((?:~/|/)[^${STOP}]*?${EXT})(?![\w.-]|/)`,
  'gi',
);

/** 一段文本整体是本地 HTML 路径 → 返回路径(去掉 file:// 前缀),否则 null */
export function wholeLocalHtml(text: string): string | null {
  const m = WHOLE_RX.exec(text.trim());
  return m ? m[1]! : null;
}

/** 路径 → 链接 href(file:// URL,中文与空格按 URL 编码) */
export function localHtmlHref(path: string): string {
  return 'file://' + encodeURI(path);
}

/** file:// href → 本机路径;~ 开头的原样保留给后端展开 */
export function pathFromFileHref(href: string): string | null {
  if (!/^file:/i.test(href)) return null;
  const rest = href.replace(/^file:(\/\/)?/i, '');
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

export type TextPart = { text: string; path?: string };

/** 把一段正文切成「普通文字 / 本地 HTML 路径」交替片段 */
export function splitLocalHtml(value: string): TextPart[] {
  const out: TextPart[] = [];
  let i = 0;
  INLINE_RX.lastIndex = 0;
  for (let m = INLINE_RX.exec(value); m; m = INLINE_RX.exec(value)) {
    if (m.index > i) out.push({ text: value.slice(i, m.index) });
    out.push({ text: m[0], path: m[1]! });
    i = m.index + m[0].length;
  }
  if (i < value.length) out.push({ text: value.slice(i) });
  return out;
}

interface HNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HNode[];
}

const link = (path: string, children: HNode[]): HNode => ({
  type: 'element',
  tagName: 'a',
  properties: { href: localHtmlHref(path), className: ['xj-local-html'], title: `在浏览器中打开 ${path}` },
  children,
});

/** rehype 插件:把本地 HTML 路径包成链接 */
export function rehypeLocalHtml() {
  return (tree: HNode) => {
    const walk = (node: HNode) => {
      if (!node.children) return;
      node.children = node.children.flatMap((c): HNode[] => {
        if (c.type === 'text' && c.value) {
          const parts = splitLocalHtml(c.value);
          if (parts.length === 1 && !parts[0]!.path) return [c];
          return parts.map((p) => (p.path ? link(p.path, [{ type: 'text', value: p.text }]) : { type: 'text', value: p.text }));
        }
        if (c.type !== 'element') return [c];
        if (c.tagName === 'pre' || c.tagName === 'a') return [c]; // 代码块不动;已是链接的不再套
        if (c.tagName === 'code') {
          const text = c.children?.length === 1 && c.children[0]!.type === 'text' ? c.children[0]!.value ?? '' : '';
          const path = wholeLocalHtml(text);
          return path ? [link(path, [c])] : [c];
        }
        walk(c);
        return [c];
      });
    };
    walk(tree);
  };
}

/** react-markdown 默认会把非 http/mailto 等协议的 href 清空;本地 HTML 的 file: 链接放行,其余走默认 */
export function localHtmlUrlTransform(url: string, fallback: (u: string) => string): string {
  if (/^file:/i.test(url)) {
    const p = pathFromFileHref(url);
    return p && wholeLocalHtml(p) ? url : '';
  }
  return fallback(url);
}
