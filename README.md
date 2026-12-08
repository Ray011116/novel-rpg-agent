# NovelRPG Agent · 0.1.3

一个使用本机 Agent CLI 主持中文跑团、把游历编成轻小说的 Electron 桌面客户端。Windows 与 macOS 共用界面、角色卡和 NovelRPG 作品格式。

## 开始游玩

打开客户端后，可以点 **共创开团** 从自己的设定开始，用《回潮站夜话》建立试玩副本，或打开已有作品的目录（目录内有 `story.sqlite`）。打开已有作品后，正式行动会写入它的当前分支；想单独试玩，可以先复制整个作品目录。书架、角色卡与历史支持离线查看。

在书架点 **开玩前配置**，可以分别指定新作品的游玩主持和成文编辑。点 **以此开篇** 时，开团窗口会显示本次主持的宿主、模型、effort 和接入方式，可以直接改好再进第一幕。新作品保存一份独立的配置，游玩中也可以在 **Agent 设置** 调整。

进入作品后，点窗口右上角的 **宿主 · 模型 · effort ▾** 即可随时修改。游玩页调整主持，编写页调整编辑。即使正在生成也能保存新选择，本次回复继续使用启动时的配置，新选择从下一次调用生效。

- **Codex** 显示本机目录中的 Luna、Sol 等模型和各自支持的推理强度。
- **Claude Code** 通过本机 CLI 的初始化响应取得模型显示名、别名及可用 effort，选择结果通过 `--model` 和 `--effort` 传入本次 CLI 进程。使用第三方 DeepSeek 时，菜单反映当前 CLI 的映射。账号、订阅、API 地址及密钥由用户在 Claude Code 自行管理。旧版 CLI 无法列出模型时，可输入它支持的模型 ID。
- 选择“沿用 CLI 默认”会省略对应参数。书架默认设置供新作品使用，每部作品单独保存主持与编辑的选项。

游玩页可点击行动、输入自己的对白，也可在提交前展开 d20 检定，选择熟练度、难度和赌注。行动与骰点先入账，主持随后续写现场并更新卡上已存在的数值。生成中断后再点“继续生成这一幕”，沿用已存行动和原骰点。卷末编写支持按卷取材、起草一章、采用定稿与导出 Markdown。

## 桌面包

[Desktop 构建记录](https://github.com/Ray011116/novel-rpg-agent/actions/workflows/desktop.yml)中成功任务的 Artifacts 提供按操作系统与架构命名的 ZIP。解压后，在 macOS 打开 NovelRPG.app，在 Windows 打开 NovelRPG.exe。保留解压目录内的附带文件。当前为开发预览包，尚未配置开发者签名与 macOS 公证。客户端包含本地存档引擎；需要生成内容时，系统中应已安装并登录对应 CLI。

## 从源码启动

开发环境使用 Node.js 24、Python 3.9+，以及至少一个已完成配置的宿主 CLI。Windows 开发模式支持 `py -3` 或 `python`，macOS 使用 `python3`。固定版本的故事引擎通过 Git 子模块引入。

```sh
git clone --recurse-submodules https://github.com/Ray011116/novel-rpg-agent.git
cd novel-rpg-agent
npm ci
npm start
```

已有检出运行 `git submodule update --init --recursive`。用 `npm test` 验证存档与配置，用 `npm run test:ui` 在独立的临时书架打开真实桌面窗口。可选的 `npm run test:live` 会消耗本机 CLI 配额，在临时作品上用 gpt-6-luna / low 主持，并沿用 Claude 当前配置成文。

在目标系统上用 Python 安装 `pyinstaller==6.16.0` 后运行 `npm run package`，再运行 `node tests/package-smoke.js` 验证内置引擎。构建脚本在当前架构打包，压缩包位于 dist。可用 NOVELRPG_BUILD_PYTHON 指定构建用的 Python。

## 版本范围

0.1.3 可以在书架选择“共创开团”，从世界、人物关系或直接开场起步，选 1 卷、4–8 卷或不限卷，也可以填入自带设定。预览开场、角色卡和选项后再采用。独立 Skill 可以从同一目录继续。历史实录页可打开作品目录、刷新另一端已写入的进度。

主持读取公开设定、角色卡、已知人物、近期现场与公开记忆。风险选项可以附带检定建议，先看赌注、依据与难度，再决定是否掷骰。行动可以获得物品或手艺、改变文字状态并留下已知线索。游玩页可指定下一幕进入新卷，编写页按实际场景勾选本章素材并核对出处。

客户端当前采用公开主持。私密全书纲与卷前多路线筹备、暗骰与秘密揭示、独立配角和判定纠错仍以独立 Skill 为准；遇到幕后待结算时可在 Skill 完成后回客户端刷新。两端的模型和素材取舍会影响最终文风。

[产品与交互设计](docs/product.md) · [技术架构与迭代范围](docs/architecture.md) · [独立 NovelRPG Skill](https://github.com/Ray011116/novel-rpg-skill)
