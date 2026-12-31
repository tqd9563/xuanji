import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { SbIcon } from '@/components/SbIcon';
import { NowPlaying } from '@/components/NowPlaying';
import type { LyricsReport } from '@/api/types';
import type { LiveSong, SongLike } from '@/lib/lyrics';
import { LoginWidget } from '@/components/LoginStatus';
import { SysmonWidgets } from '@/components/Sysmon';
import { TerminalIndicator } from '@/components/Terminal';
import { useTerm } from '@/lib/terminal';
import { useKey } from '@/lib/prefs';
import { formatCombo } from '@/lib/keymap';

/**
 * 全局状态栏(见 DESIGN.md §5「全局状态栏」)。
 *
 * 外壳家具而非视图内容:挂在 <main> 顶部、所有 <section class="view"> 之外,
 * 因此切换视图时它不重挂载、不参与 view-in 转场。
 *
 * 扩展方式:在下方 widgets 数组里加一项即可 —— 分隔线由渲染层按相邻关系自动插入,
 * 返回 null 的 widget 整枚消失(不留 0、不留占位)。不要把新信息塞进已有 widget。
 */

const clockFmt = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const dateFmt = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
});

/** 观象台时钟:原仪表盘 Clock 迁入,尺寸与配色一字未改 */
function ClockWidget() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="sb-item sb-clock" title="北京时间(UTC+8)">
      <span className="date">{dateFmt.format(now).replace(/\//g, '-')}</span>
      <span className="hms">{clockFmt.format(now)}</span>
    </span>
  );
}

export function StatusBar({
  health,
  reviewCount,
  onGoReview,
  song,
  lyrics,
  like,
}: {
  health: { cli: string | null } | null;
  reviewCount: number;
  onGoReview: () => void;
  /** null = 没在播放,或侧栏已经显示了这首歌 */
  song: LiveSong | null;
  lyrics: LyricsReport | null;
  like: SongLike | null;
}) {
  const daemonOk = !!health?.cli;
  // 终端只对本机直连开放;手机 / Tailscale 访问时整枚不渲染(不留分隔线)
  const termLocal = !!useTerm().info?.local;
  const termKey = formatCombo(useKey('global.terminal'));

  // 从左到右排列;每项 null 表示此刻无话可说,整枚不渲染
  const widgets: (ReactNode | null)[] = [
    // 最左:整条右对齐,歌名变长变短时只有它自己动,右侧各枚位置不变
    song ? <NowPlaying key="np" song={song} lyrics={lyrics} like={like} /> : null,
    // 系统监控(内存 + CPU 两枚指示共用一个弹窗锚点);两项都关时整枚消失
    <SysmonWidgets key="sysmon" />,
    termLocal ? <TerminalIndicator key="term" shortcut={termKey} /> : null,
    reviewCount > 0 ? (
      <button
        key="review"
        className="sb-item warn"
        onClick={onGoReview}
        title={`${reviewCount} 个会话等待验收,点击去仪表盘处置`}
      >
        <SbIcon name="review" />
        待验收 <span className="n">{reviewCount}</span>
      </button>
    ) : null,
    <LoginWidget key="login" />,
    // 异常态改的是文案本身而不只是图标颜色:状态永不 color-alone(DESIGN.md §Accessibility)
    <span
      key="daemon"
      className={daemonOk || health === null ? 'sb-item' : 'sb-item bad'}
      title={
        health === null
          ? '正在连接后端…'
          : daemonOk
            ? `后端就绪 · ${health.cli}`
            : '后端可用,但 Claude CLI 不可达'
      }
    >
      <SbIcon name="daemon" />
      {health === null ? 'daemon 连接中' : daemonOk ? 'daemon' : 'daemon 不可达'}
    </span>,
    <ClockWidget key="clock" />,
  ];

  // key 用固定槽位而非过滤后的下标:否则某一枚出现 / 消失会让它右侧各枚全部重挂,打开着的弹窗随之关掉
  const shown = widgets.map((w, slot) => ({ w, slot })).filter(({ w }) => w !== null);

  // 壁纸模式下状态栏静止时全透明;只有内容真的滚到它下方时才需要磨砂垫层保可读
  // (无壁纸时底色与页面同色,这个开关视觉上无感,故不区分模式、恒挂监听)
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className={scrolled ? 'statusbar scrolled' : 'statusbar'}>
      {shown.map(({ w, slot }, i) => (
        // 分隔线只出现在两枚 widget 之间,首枚之前不加
        <Fragment key={slot}>
          {i > 0 && <span className="sb-sep" aria-hidden="true" />}
          {w}
        </Fragment>
      ))}
    </div>
  );
}
