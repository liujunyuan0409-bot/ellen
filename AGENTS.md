# AGENTS.md

本仓库是一个插件合集，每个插件相互独立。AI 助手（Claude Code、Codex CLI、Cursor、Gemini CLI 等）请按用户要做的事，去读对应插件自己的说明，不要混用。

| 插件 | 做什么 | 说明在哪 |
|---|---|---|
| feishu-backup | 把企业飞书账号里的文件每周备份到本机（macOS / Windows） | **[plugins/feishu-backup/AGENTS.md](plugins/feishu-backup/AGENTS.md)**（安装、配置、日常操作的唯一正本） |
| xhs-content-research | 小红书选题调研、竞品账号分析、单篇拆解 | [plugins/xhs-content-research/](plugins/xhs-content-research) 下的 README 和 `skills/*/SKILL.md` |
| wugan-sales | 五感咖啡月度销售表 | **[plugins/wugan-sales/AGENTS.md](plugins/wugan-sales/AGENTS.md)**（安装步骤的唯一正本，装好后按 `SKILL.md` 使用） |

**用户说「帮我装一下飞书备份」或类似的话（或只发来本仓库链接、提到备份飞书文件）时：读 [plugins/feishu-backup/AGENTS.md](plugins/feishu-backup/AGENTS.md)，从「写给 AI 的注意事项」开始，按里面的步骤做。**

**用户说「帮我装一下五感销售表」或类似的话（或发来的链接指向 `plugins/wugan-sales`）时：读 [plugins/wugan-sales/AGENTS.md](plugins/wugan-sales/AGENTS.md)，按步骤替他装好。不需要 git clone。**

本仓库是公开仓库：不要把任何凭证、令牌、企业域名、账号名或备份数据写进仓库。
