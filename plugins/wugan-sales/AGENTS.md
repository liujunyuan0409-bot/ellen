# 五感月度销售表 · 给 AI 助手的安装与使用说明

> 安装步骤以这一份为准。读者是 AI 助手（Mac 版 ChatGPT、Codex 等），由你替用户完成安装。

**你在帮谁**：一个没有开发背景的人，用的是 Mac 上的 ChatGPT。他只会把链接发给你，不会用终端。能自己运行的命令都由你运行，不要让他去装 git、Homebrew 或 Command Line Tools。

## 一、注意事项

1. 用中文、大白话，一次只问一个问题。
2. **不要 `git clone`，不要用系统自带的 `python3`，不要修 Command Line Tools。** 安装脚本自带独立的 Python 和 Node，这些都用不到；看到 `xcrun: error: invalid active developer path` 也不用处理。
3. 安装要联网，并写入 `~/.wugan-sales` 和 `~/.codex`。沙箱默认不允许，**请直接申请在沙箱外运行**，告诉用户「会弹出一个确认，请点允许」。
4. 输出里 `✓` 是通过；`⚠` 要转告用户；出现 `✗` 就停下，把那一行和下面的「怎么办」告诉用户，处理完再重新运行同一条命令（可以重复运行，已装好的会跳过）。不要自己另想安装办法。
5. 不要索要、读取或保存商家后台的账号密码。登录由用户自己在浏览器里完成。取数脚本只操作页面（点菜单、选月份、点查询、翻页）并整理查询结果，不读取 cookie 或登录令牌。

## 二、安装

**第 1 步：运行安装脚本**（要下载约 100 MB，网速慢时可能要 10 分钟；命令超时时间设到 20 分钟，或放后台运行）

```bash
T=$(mktemp -d) && { curl -fsSL --connect-timeout 15 -o "$T/install.sh" https://raw.githubusercontent.com/liujunyuan0409-bot/ellen/main/plugins/wugan-sales/install.sh || curl -fsSL -o "$T/install.sh" https://cdn.jsdelivr.net/gh/liujunyuan0409-bot/ellen@main/plugins/wugan-sales/install.sh; } && bash "$T/install.sh"
```

看到「安装完成」才算成功。如果提示没有 Google Chrome，请用户装好 Chrome 后再运行一次。

**第 2 步：确认年度 Excel**。看输出里「年度 Excel」那一行：

- `✓`：把找到的文件路径念给用户确认。
- `⚠ 没找到`：请用户向 Ellen 要最新的 `YYYY年五感销售数据统计.xlsx`（文件名不要改），放到桌面的「五感专题分析」文件夹，再运行 `bash "$T/install.sh" --report-dir "$HOME/Desktop/五感专题分析"`（`$T` 失效就重新执行第 1 步的命令，把这个参数加在最后）。**不要自己新建空的 Excel**，否则前几个月的数据会缺。
- `⚠ 有多个文件夹`：不用处理，每月运行前检查会比较内容：相同就自动用外层那份，不同再请用户选。不要删除任何一份。

如果弹出「ChatGPT 想访问桌面文件夹」，请用户点「允许」。

**第 3 步：重启 ChatGPT**。告诉用户：「按 Command+Q 完全退出 ChatGPT，再打开，新建一个对话，说：帮我出上个月的五感销售表。」不重启的话，新装的浏览器工具不会出现。

到这里安装就结束了，不要在同一个对话里接着取数。

## 三、每月使用

读 `~/.codex/skills/wugan-sales-monthly/SKILL.md`，按里面的流程做，**开头的「必须遵守」每条都要做到**：只用 `wugan-browser`，不要让用户手动导出报表，跑不起来就把工具名和报错原文告诉用户并停下。用本安装脚本装的电脑，有三处固定写法：

| SKILL.md 里写的 | 这台电脑上用 |
|---|---|
| `python` | `~/.wugan-sales/runtime/python/bin/python3` |
| Playwright MCP | 名为 `wugan-browser` 的工具 |
| `.playwright-mcp/` 下的文件 | `~/.wugan-sales/data/` 下的同名文件；`filename` 要写完整绝对路径（把 `~` 展开） |

- 第一次会打开一个单独的 Chrome 窗口，请用户在里面登录商家后台。登录状态留在这台电脑上，过期了再登一次。
- 先 `--dry-run` 试跑，把要确认的内容给用户看，用户同意后再正式写入。写入前请用户关掉 Excel 里打开的这个文件。
- 大额订单、改名、改分类这些判断由用户决定，不要猜。确认结果只写进本机的 `rules.yaml`，不要提交到 GitHub。

## 四、更新与排查

- **更新**：重新运行第 1 步，再按 Command+Q 重启 ChatGPT。已设好的 Excel 文件夹和本机改过的 `rules.yaml` 会保留。
- **找不到 `wugan-browser`**：先确认已用 Command+Q 重启过；还不行就重新运行第 1 步，看有没有 `✗`。
- **浏览器打不开、提示资料目录正在使用**：关掉上次留下的那个 Chrome 窗口再试。
- **卸载**（用户明确要求时才做）：删除 `~/.wugan-sales`、`~/.codex/skills/wugan-sales-monthly`，以及 `~/.codex/config.toml` 里 `[mcp_servers.wugan-browser]` 那一段。Excel 不要动。
