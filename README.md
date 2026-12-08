# NovelRPG Agent · 0.1.0

一个使用本机 Agent CLI 主持中文跑团、把游历编成轻小说的 Electron 桌面客户端。Windows 与 macOS 共用界面、角色卡和 NovelRPG 作品格式。

## 开始游玩

打开客户端后，可以用《回潮站夜话》建立自己的试玩副本，也可以打开已有作品的目录（目录内有 `story.sqlite`）。打开已有作品后，正式行动会写入它的当前分支；想单独试玩，可以先复制整个作品目录。书架、角色卡与历史支持离线查看。

在 **Agent 设置** 中分别为游玩主持和成文编辑选择 Codex 或 Claude Code。选择“沿用 CLI 当前模型”和“沿用 CLI 默认”时，客户端省略对应参数。使用已接入 DeepSeek 的 Claude Code 时，保持这两项默认即可。Codex 从本机模型缓存列出模型及其支持的 effort，也接受自定义模型 ID。Claude 的 effort 选项来自本机 CLI 帮助，第三方服务能否执行该档位取决于服务本身。每部作品分别保存两个职责的配置；切换 CLI 时保留各自的选择。

游玩页可点击行动、输入自己的对白，也可在提交前展开 d20 检定，选择熟练度、难度和赌注。行动与骰点先入账，主持随后续写现场并更新卡上已存在的数值。生成中断后再点“继续生成这一幕”，沿用已存行动和原骰点。卷末编写支持按卷取材、起草一章、采用定稿与导出 Markdown。

## 桌面包

[Desktop 构建记录](https://github.com/Ray011116/novel-rpg-agent/actions/workflows/desktop.yml)中成功任务的 Artifacts 提供按操作系统与架构命名的 ZIP。解压后，在 macOS 打开 NovelRPG.app，在 Windows 打开 NovelRPG.exe。保留解压目录内的附带文件。0.1.0 为开发预览包，尚未配置开发者签名与 macOS 公证。客户端包含本地存档引擎；需要生成内容时，系统中应已安装并登录对应 CLI。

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

本版提供单人公开叙述、当前分支的完整主角卡、公开 d20 检定、历史实录和卷末编写。主持和编辑按次启动 CLI，客户端传入阶段规则与公开素材，统一执行存档写入。现有存档遇到待处理的幕后行动时，请用独立 Skill 完成该幕再回来。复杂状态创建、完整世界共创、书签与备忘录、子 Agent、MCP 桥接、Antigravity 与插图列入后续迭代。

[产品与交互设计](docs/product.md) · [技术架构与迭代范围](docs/architecture.md) · [独立 NovelRPG Skill](https://github.com/Ray011116/novel-rpg-skill)
