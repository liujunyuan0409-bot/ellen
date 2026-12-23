#!/bin/bash
# 五感月度销售表 · macOS 一键安装（给 ChatGPT / Codex 用）
# 不需要 git、Homebrew、Command Line Tools，也不需要管理员密码。可以重复运行。
# 用法：bash install.sh [--report-dir "年度 Excel 所在文件夹"]
# 会写入：~/.wugan-sales（运行环境）、~/.codex/skills/wugan-sales-monthly（技能）、~/.codex/config.toml（加一段浏览器工具配置，先备份）
set -u
set -o pipefail

PY_VER=3.12.16; PY_TAG=20261215
NODE_VER=v26.15.0
MCP_VER=0.0.87
REPO=liujunyuan0409-bot/ellen
SUB=plugins/wugan-sales/skills/wugan-sales-monthly
FILES="SKILL.md config.json rules.yaml scripts/browser_probe.js scripts/build_report.py scripts/fetch_month.js scripts/preflight.py scripts/reliability.py"

BASE="$HOME/.wugan-sales"
RT="$BASE/runtime"
CODEX="${CODEX_HOME:-$HOME/.codex}"
SKILL="$CODEX/skills/wugan-sales-monthly"
PY="$RT/python/bin/python3"
NODE="$RT/node/bin/node"
MCP="$RT/mcp/node_modules/@playwright/mcp/cli.js"

ok()   { echo "✓ $1"; }
warn() { echo "⚠ $1"; }
die()  { echo "✗ $1"; echo "  怎么办：$2"; exit 1; }
NET="先确认电脑能上网；如果是 ChatGPT 在运行这条命令，请允许它联网并在沙箱外运行，然后重新运行一次安装。"

REPORT_DIR=""
while [ $# -gt 0 ]; do
  case "$1" in
    --report-dir) [ $# -ge 2 ] || die "--report-dir 后面缺少文件夹路径" "把年度 Excel 所在文件夹的完整路径写在后面。"
                  REPORT_DIR="$2"; shift 2 ;;
    *) die "不认识的参数：$1" "只支持 --report-dir \"文件夹路径\"。" ;;
  esac
done
case "$REPORT_DIR" in "~/"*) REPORT_DIR="$HOME/${REPORT_DIR#\~/}" ;; esac
if [ -n "$REPORT_DIR" ] && [ ! -d "$REPORT_DIR" ]; then
  die "找不到文件夹：$REPORT_DIR" "核对年度 Excel 放在哪个文件夹，把完整路径重新给一次。"
fi

[ "$(uname -s)" = Darwin ] || die "这个安装脚本只支持 Mac" "请联系 Ellen。"
case "$(uname -m)" in
  arm64)  PY_ARCH=aarch64; NODE_ARCH=arm64
          PY_SHA=8f49cf65aeaf5f9e412ba809c8fd298bdd062e51995dcbe68fc566d70495ead4
          NODE_SHA=6de622de10ad1bd66a25d6d5d9cef09aafc9b9985a79e83dfa0d52f0c93be406 ;;
  x86_64) PY_ARCH=x86_64; NODE_ARCH=x64
          PY_SHA=b97d29d167d50b9e266b853edfcf8a2ff7923fb063cdf72c7e8f62e4ea9fc2f6
          NODE_SHA=4cb7bb2d4757f21159359588d340a77df31c6055af4948e0891de910474f7f06 ;;
  *) die "不支持的芯片：$(uname -m)" "请联系 Ellen。" ;;
esac

mkdir -p "$RT" "$BASE/data" "$SKILL/scripts" 2>/dev/null ||
  die "没有权限写入 $BASE 或 $SKILL" "请允许 ChatGPT 在沙箱外运行这条命令，再重新运行一次。"
TMP=$(mktemp -d) || die "无法创建临时文件夹" "重启电脑后再试。"
trap 'rm -rf "$TMP"' EXIT

get() { # get <保存到> <地址1> [地址2]：依次尝试
  local out="$1"; shift
  while [ $# -gt 1 ]; do   # 还有备用地址：低于约 200 KB/s 持续 15 秒就换下一个
    curl -fsSL --connect-timeout 10 --speed-limit 200000 --speed-time 15 -o "$out" "$1" 2>/dev/null && return 0
    shift
  done
  curl -fsSL --connect-timeout 15 --speed-limit 2000 --speed-time 60 --retry 2 -o "$out" "$1"
}
get_checked() { # get_checked <保存到> <sha256> <地址...>
  local out="$1" sha="$2"; shift 2
  get "$out" "$@" && [ "$(shasum -a 256 "$out" | cut -d' ' -f1)" = "$sha" ]
}

echo "开始安装，大约要下载 100 MB，中途不要关窗口。"

# 1. Python
if [ "$("$PY" -c 'import platform;print(platform.python_version())' 2>/dev/null)" != "$PY_VER" ]; then
  F="cpython-$PY_VER%2B$PY_TAG-$PY_ARCH-apple-darwin-install_only.tar.gz"
  get_checked "$TMP/py.tgz" "$PY_SHA" \
    "https://github.com/astral-sh/python-build-standalone/releases/download/$PY_TAG/$F" \
    "https://registry.npmmirror.com/-/binary/python-build-standalone/$PY_TAG/$F" || die "Python 下载失败" "$NET"
  rm -rf "$RT/python"
  tar -xzf "$TMP/py.tgz" -C "$RT" && "$PY" -c 1 || die "Python 解压后无法运行" "把这一行发给 Ellen。"
fi
ok "Python $PY_VER"

if ! "$PY" -I -c 'import openpyxl, yaml' 2>/dev/null; then
  for idx in https://pypi.org/simple https://pypi.tuna.tsinghua.edu.cn/simple; do
    "$PY" -I -m pip install -q --disable-pip-version-check --no-input --only-binary :all: -i "$idx" openpyxl pyyaml >"$TMP/pip.log" 2>&1 && break
  done
  "$PY" -I -c 'import openpyxl, yaml' 2>/dev/null || { tail -3 "$TMP/pip.log"; die "Excel 组件安装失败" "$NET"; }
fi
ok "Excel 组件"

# 2. Node + 浏览器工具
if [ "$("$NODE" --version 2>/dev/null)" != "$NODE_VER" ]; then
  F="node-$NODE_VER-darwin-$NODE_ARCH.tar.gz"
  get_checked "$TMP/node.tgz" "$NODE_SHA" \
    "https://nodejs.org/dist/$NODE_VER/$F" \
    "https://registry.npmmirror.com/-/binary/node/$NODE_VER/$F" || die "Node 下载失败" "$NET"
  rm -rf "$RT/node"; mkdir -p "$RT/node"
  tar -xzf "$TMP/node.tgz" -C "$RT/node" --strip-components 1 && "$NODE" --version >/dev/null ||
    die "Node 解压后无法运行" "系统版本可能太旧，把这一行和「关于本机」里的 macOS 版本发给 Ellen。"
fi
ok "Node $NODE_VER"

if [ "$("$NODE" -p "require('$RT/mcp/node_modules/@playwright/mcp/package.json').version" 2>/dev/null)" != "$MCP_VER" ]; then
  mkdir -p "$RT/mcp"
  for reg in https://registry.npmjs.org https://registry.npmmirror.com; do
    PATH="$RT/node/bin:$PATH" "$RT/node/bin/npm" install --prefix "$RT/mcp" --registry "$reg" \
      --no-audit --no-fund --loglevel error "@playwright/mcp@$MCP_VER" >"$TMP/npm.log" 2>&1 && break
  done
  [ -f "$MCP" ] || { tail -3 "$TMP/npm.log"; die "浏览器工具安装失败" "$NET"; }
fi
ok "浏览器工具 $MCP_VER"

if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
  BROWSER=chrome
  ok "使用已安装的 Google Chrome（单独的窗口，不影响平时的 Chrome）"
else
  die "这台电脑没有安装 Google Chrome" "到 https://www.google.cn/chrome/ 下载安装 Chrome，拖进「应用程序」，再重新运行一次安装。"
fi

# 3. 技能文件：先全部下载成功，再替换
SRC=""
SELF="${BASH_SOURCE[0]:-}"
if [ -n "$SELF" ] && [ -f "$(dirname "$SELF")/skills/wugan-sales-monthly/SKILL.md" ]; then
  SRC="$(cd "$(dirname "$SELF")" && pwd)/skills/wugan-sales-monthly"
fi
mkdir -p "$TMP/skill/scripts"
for f in $FILES; do
  if [ -n "$SRC" ]; then cp "$SRC/$f" "$TMP/skill/$f" || die "复制 $f 失败" "重新下载仓库后再试。"
  else get "$TMP/skill/$f" "https://raw.githubusercontent.com/$REPO/main/$SUB/$f" \
         "https://cdn.jsdelivr.net/gh/$REPO@main/$SUB/$f" || die "技能文件下载失败：$f" "$NET"
  fi
done
for f in $FILES; do
  case "$f" in
    config.json) [ -f "$SKILL/$f" ] && continue ;;   # 保留已设好的文件夹
    rules.yaml)                                       # 保留本机确认过的规则
      if [ -f "$SKILL/$f" ] && ! cmp -s "$SKILL/$f" "$TMP/skill/$f" &&
         ! { [ -f "$BASE/rules.installed.yaml" ] && cmp -s "$SKILL/$f" "$BASE/rules.installed.yaml"; }; then
        cp "$TMP/skill/$f" "$SKILL/rules.new.yaml"
        warn "本机的 rules.yaml 有改动，已保留；新版放在 $SKILL/rules.new.yaml，需要时请 Ellen 合并"
        continue
      fi
      cp "$TMP/skill/$f" "$BASE/rules.installed.yaml" ;;
  esac
  cp "$TMP/skill/$f" "$SKILL/$f" || die "写入 $SKILL/$f 失败" "请允许 ChatGPT 在沙箱外运行，再重新运行一次。"
done
ok "技能文件 → $SKILL"

# 4. ChatGPT / Codex 的浏览器工具配置
"$PY" -I - "$CODEX/config.toml" "$NODE" "$MCP" "$BROWSER" "$BASE" <<'PYEOF' || die "ChatGPT 配置写入失败" "把上面的内容发给 Ellen；原来的配置没有被改动。"
import json, os, pathlib, re, shutil, sys, time, tomllib
cfg, node, mcp, browser, base = sys.argv[1:]
cfg = pathlib.Path(os.path.realpath(cfg))
want = {"command": node, "args": [mcp, "--browser", browser, "--user-data-dir", base + "/browser-profile",
                                  "--output-dir", base + "/data"],
        "startup_timeout_sec": 60, "tool_timeout_sec": 300}  # 取数要翻页，默认 60 秒不够
text = cfg.read_text(encoding="utf-8") if cfg.exists() else ""
try:
    old = tomllib.loads(text)
except tomllib.TOMLDecodeError as e:
    sys.exit(f"现有的 {cfg} 格式有误：{e}")
cur = old.get("mcp_servers", {}).get("wugan-browser", {})
if all(cur.get(k) == v for k, v in want.items()):
    sys.exit(0)
text = re.sub(r'(?ms)^\[mcp_servers\.(?:"wugan-browser"|wugan-browser)\][ \t]*\n.*?(?=^\[|\Z)', "", text)
q = lambda v: json.dumps(v, ensure_ascii=False)
text = text.rstrip("\n") + ("\n\n" if text.strip() else "") + "[mcp_servers.wugan-browser]\n" \
    + f"command = {q(want['command'])}\nargs = {q(want['args'])}\nstartup_timeout_sec = 60\ntool_timeout_sec = 300\n"
new = tomllib.loads(text)
for d in (old, new):  # 除了我们这一段，其他配置必须原样不变
    d.setdefault("mcp_servers", {}).pop("wugan-browser", None)
if old != new:
    sys.exit("合并后其他配置会变化，已放弃写入")
if cfg.exists():
    shutil.copy2(cfg, f"{cfg}.bak-wugan-{time.strftime('%Y%m%d%H%M%S')}")
tmp = cfg.with_name(cfg.name + ".wugan-tmp")
tmp.write_text(text, encoding="utf-8")
if cfg.exists():
    shutil.copymode(cfg, tmp)
os.replace(tmp, cfg)
PYEOF
ok "ChatGPT 浏览器工具配置（名字叫 wugan-browser）"

# 5. 浏览器工具能否启动（只握手，不打开浏览器）
"$PY" -I - "$NODE" "$MCP" <<'PYEOF' || die "浏览器工具无法启动" "把这一行发给 Ellen。"
import json, subprocess, sys
req = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2024-11-05",
       "capabilities": {}, "clientInfo": {"name": "install-check", "version": "1"}}}
p = subprocess.Popen(sys.argv[1:], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
try:
    out, _ = p.communicate(json.dumps(req) + "\n", timeout=40)
except subprocess.TimeoutExpired:
    p.kill(); out, _ = p.communicate()
sys.exit(0 if '"serverInfo"' in (out or "") else 1)
PYEOF
ok "浏览器工具可以启动"

# 6. 年度 Excel
"$PY" -I - "$SKILL/config.json" "$REPORT_DIR" <<'PYEOF'
import json, os, pathlib, sys
cfg, given = pathlib.Path(sys.argv[1]), sys.argv[2]
home = pathlib.Path.home()
conf = json.loads(cfg.read_text(encoding="utf-8"))
pat = "[0-9][0-9][0-9][0-9]年五感销售数据统计.xlsx"
def books(d):
    try:
        return sorted(d.glob(pat))
    except OSError:
        return []
def save(d, confirmed=False):
    conf["report_dir"] = str(d)
    conf["report_dir_confirmed"] = confirmed  # 用户明确指定的文件夹，以后有别的副本也不再询问
    cfg.write_text(json.dumps(conf, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
def done(d):
    print("✓ 年度 Excel：" + "、".join(str(b) for b in books(d)))
if given:
    d = pathlib.Path(given).resolve()
    save(d, True)
    if books(d):
        done(d)
    else:
        print(f"⚠ 文件夹已设为 {d}，但里面没有「YYYY年五感销售数据统计.xlsx」，请把文件放进去（文件名不要改）")
    sys.exit()
cur = pathlib.Path(conf["report_dir"]).expanduser()
if books(cur):
    done(cur); sys.exit()
found = set()
for root in ("Desktop", "Documents", "Downloads"):
    top = home / root
    for dp, dn, _ in os.walk(top):
        depth = len(pathlib.Path(dp).relative_to(top).parts)
        dn[:] = [] if depth >= 4 else [x for x in dn if not x.startswith((".", "_backup")) and x != "node_modules"]
        if books(pathlib.Path(dp)):
            found.add(pathlib.Path(dp))
if len(found) == 1:
    d = found.pop(); save(d); done(d)
elif found:
    print("⚠ 有多个文件夹都放着年度 Excel，不用现在处理，每月运行前检查会自动比较（一份都不要删）：")
    for d in sorted(found): print(f"    {d}")
else:
    print("⚠ 没找到年度 Excel（YYYY年五感销售数据统计.xlsx）。请向 Ellen 要最新的文件，放好后用 --report-dir \"文件夹\" 重新运行")
PYEOF

echo
echo "安装完成。请完全退出 ChatGPT（Command+Q）再打开，新建对话，说：「帮我出上个月的五感销售表」。"
