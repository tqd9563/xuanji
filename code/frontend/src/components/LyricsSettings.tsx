/** 设置 › 外观 › 歌词 */
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import type { NcmLoginState } from '@/api/types';
import { SettingsRow, Switch, Tabs } from '@/components/Settings';
import { patchLocal, useLocalPrefs } from '@/lib/prefs';

const MODES = [
  { v: 'off' as const, label: '不显示' },
  { v: 'bar' as const, label: '状态栏' },
  { v: 'side' as const, label: '侧边栏' },
];

const LOGIN: Record<NcmLoginState | 'loading', [pill: string, label: string, desc: string]> = {
  loading: ['pill-idle', '检查中', '歌词通过 ncm-cli 获取'],
  ok: ['pill-done', '已登录', '歌词通过 ncm-cli 获取'],
  auth: ['pill-blk', '未登录', '在终端运行 ncm-cli login,登录后约一分钟内恢复'],
  missing: ['pill-blk', '未配置', '需要安装 ncm-cli 并运行 ncm-cli configure'],
  error: ['pill-err', '检查失败', '可能是网络问题;重新打开设置可再查一次'],
};

export function LyricsFields({ hit }: { hit: (...text: (string | undefined)[]) => boolean }) {
  const p = useLocalPrefs();
  const off = p.lyrics === 'off';
  const [login, setLogin] = useState<NcmLoginState | 'loading'>('loading');
  useEffect(() => {
    if (off) return;
    let dead = false;
    setLogin('loading');
    api.ncmLogin().then((r) => !dead && setLogin(r.state), () => !dead && setLogin('error'));
    return () => void (dead = true);
  }, [off]);
  const [pill, label, desc] = LOGIN[login];
  return (
    <>
      <SettingsRow hit={hit} label="歌词显示" desc="播放网易云音乐时显示当前歌曲的歌词;会用你的网易云账号联网查询" scope="local">
        <Tabs value={p.lyrics} options={MODES} onChange={(v) => patchLocal({ lyrics: v })} />
      </SettingsRow>
      <SettingsRow hit={hit} off={off} label="歌词透明度" desc="数值越小越淡" scope="local">
        <input type="range" min={20} max={100} step={5} value={p.lyricsOpacity} aria-label="歌词透明度" onChange={(e) => patchLocal({ lyricsOpacity: Number(e.target.value) })} />
        <span className="stg-val">{p.lyricsOpacity}%</span>
      </SettingsRow>
      <SettingsRow hit={hit} off={off} label="显示翻译" desc="外语歌有翻译时一起显示" scope="local">
        <Switch on={p.lyricsTrans} onChange={(v) => patchLocal({ lyricsTrans: v })} />
      </SettingsRow>
      <SettingsRow hit={hit} off={p.lyrics !== 'side'} label="显示罗马音" desc="仅侧边栏" scope="local">
        <Switch on={p.lyricsRoma} onChange={(v) => patchLocal({ lyricsRoma: v })} />
      </SettingsRow>
      {!off && (
        <SettingsRow hit={hit} label="网易云登录" desc={desc} scope="acct">
          <span className={`pill ${pill}`}>
            <span className="dot" />
            {label}
          </span>
        </SettingsRow>
      )}
    </>
  );
}
