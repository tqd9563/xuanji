#!/bin/bash
# 被 restart.sh / preview.sh source:让脚本里的 node / pnpm 与常驻后端是同一份。
# 后端用哪份 Node 以 launchd plist 为准(install-launchd.mjs 写入);native 模块的 ABI 跟着它走。
#   use_backend_node          # 成功:PATH 已前置后端 Node 的 bin 目录,返回 0
#                             # 失败:向 stderr 说明原因,返回 1(是否中止由调用方决定)
#   check_native_modules DIR  # 用当前 PATH 上的 node 实际加载一次 better-sqlite3;
#                             # 加载不了先 rebuild 再试,仍不行返回 1
use_backend_node() {
  local plist="$HOME/Library/LaunchAgents/com.xuanji.backend.plist" node_bin
  node_bin=$(/usr/libexec/PlistBuddy -c 'Print :ProgramArguments:0' "$plist" 2>/dev/null || true)
  if [ -z "$node_bin" ] || [ ! -x "$node_bin" ]; then
    echo "读不到后端 Node 路径($plist),先执行 pnpm --dir code/backend launchd:install" >&2
    return 1
  fi
  PATH="$(dirname "$node_bin"):$PATH"
  export PATH
  if ! command -v pnpm >/dev/null; then
    echo "$(dirname "$node_bin") 下没有 pnpm,执行:$(dirname "$node_bin")/npm i -g pnpm" >&2
    return 1
  fi
}

_load_sqlite() {
  (cd "$1" && node -e "new (require('better-sqlite3'))(':memory:').close()") 2>/dev/null
}

check_native_modules() {
  local dir=$1
  _load_sqlite "$dir" && return 0
  echo "  better-sqlite3 与 Node $(node -v) 不匹配,重编…" >&2
  pnpm --dir "$dir" rebuild better-sqlite3 >&2 || true
  _load_sqlite "$dir"
}
