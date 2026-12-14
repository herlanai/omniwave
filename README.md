# OmniWave

用 Go 构建的播客与 YouTube 桌面学习工具。参考 [SubCast](https://github.com/joeseesun/subcast) 的产品流程独立实现，保留本仓库 MIT 许可证。

[SubCast 功能对照与待办](SUBCAST-PARITY.md)

## 科技订阅与视频播放

- 首次创建资料库会订阅 [AI Engineer（AIE）](https://www.youtube.com/@aiDotEngineer)、[This Week in Tech 视频版](https://feeds.twit.tv/twit_video_hd.xml)、[Latent Space](https://api.substack.com/feed/podcast/1084089.rss)、[硅谷101](https://feeds.fireside.fm/sv101/rss)、Next Token、No Priors、张小珺和 Lex Fridman。已存在的资料库保留原有订阅。可在“发现 → 科技精选”点击加号单独添加，取消后不会自动重新订阅。刷新时会连接这些节目的公开订阅源。
- 首页先显示本地单集，资料库内容较少时补充精选视频。订阅与批量导入最多同时处理 6 个节目。大型 RSS 先显示已收到的单集，再补齐历史记录。10 分钟内重新打开时跳过最近成功更新的订阅，手动刷新可立即检查。支持 HTTP 条件请求的源可跳过重复传输。
- 支持粘贴小宇宙节目或单集分享文案。单集链接会同时尝试载入所属节目。部分小宇宙 RSS 受限时可改用分享链接或搜索节目名称。首页及单集页中的视频只标记有媒体地址或关联 YouTube 链接的单集。
- Next Token、张小珺、42章经、十字路口、No Priors 和 Lex Fridman 的指定播客源会在后台请求对应的公开 YouTube 频道，使用标题和日期匹配近期视频。可切换回原版音频，离线下载保存原播客。不同版本的剪辑和时间轴可能有差异。宽屏视频下方展示单集简介，窄屏及音频可在标题下展开，点击时间戳可跳转。
- 在单集列表选择“仅视频”，或在顶部粘贴 YouTube 链接、MP4 / WebM 等媒体直链。本地视频可在“离线下载”导入。视频在单集页和字幕一起显示，切到其他页面后在小窗继续播放。本地和直连视频悬停可放大或收起，底栏可恢复画面。按 Esc 退出放大。
- 视频 RSS 同一条目含音频和视频时优先选视频。YouTube 已下载的单集优先从本地播放。在线单集先加载 YouTube 官方播放器，在后台解析字幕。音视频共用底栏进度条，拖动时预览时间，松开后跳转。暂停时拖动会保持暂停。YouTube 嵌入视频默认隐藏原生控制栏。点击视频右上角的半透明双箭头或底栏同款按钮，即可切换影院模式。播放、暂停、音量、静音、倍速、影院模式和关闭都在底栏，小窗播放时也能操作。倍速选项取决于视频。点字幕可跳转。若系统限制自动播放，点击底栏播放按钮。暂停时仍可能出现 YouTube 标题，片尾可能展示同频道推荐。
- YouTube 播放器报错或 22 秒内未就绪时，应用尝试直连媒体源。也可手动选择“切换到直连播放”使用视频字幕叠加。网络、地区、嵌入权限及系统编解码器会影响可播放性。

## 0.4.11 使用入口

- 在顶部选择“播客”或“YouTube”按名称搜索。直接粘贴链接也能打开。侧栏“我的订阅”旁的书架图标可导入 OPML、频道 CSV、NewPipe JSON 和链接文件，支持勾选和去重。导出的 OPML 包含订阅地址，请妥善保管。
- “离线下载”可导入本地音视频，应用会保存副本。移除副本不会删除外部原件。重新导入相同内容可找回笔记和字幕。
- 首页和列表中每集都标明“视频”或“音频”。本机已有字幕或订阅源提供字幕链接时显示“有字幕”。“暂无字幕”表示目前未找到可用字幕，YouTube 在线播放时还会尝试获取字幕。
- 单集列表支持关键词、日期和收听状态筛选。点击列表图标设为下一集。底栏可调整待播顺序、清空队列，或设置倒计时和本集结束时停止。左右方向键前后跳转 15 秒。
- 在有字幕的单集搜索原文或译文。点击每句旁的循环按钮可重复听，书本按钮可摘录和添加笔记。通过“显示与校时”设置本集时间偏移及全局视频字幕样式。
- “导出字幕”提供 SRT、VTT、ASS、TXT、JSON，可选原文、译文或双语。“笔记”页可导出 Markdown。导出与海报均保存到用户的 Downloads 目录，同名文件自动编号。
- 设置中的“管理模型”支持提前下载或移除本地模型。“收听统计”显示最近七天的收听时长。

## 启动

开发使用 Go 1.26.6 或更新版本、Node.js 24 和 pnpm 10。前端位于 `web/src`，使用 Vite、严格模式 TypeScript 和 React。TanStack Router 采用内存路由，切换页面时保持播放器挂载。TanStack Query 负责资料库加载、订阅、搜索及模型状态请求。shadcn/ui 组件位于 `web/src/components/ui`，沿用原有配色、间距、字号和响应式布局，未启用 Tailwind Preflight。

```sh
pnpm install --frozen-lockfile

# macOS 首次开发，准备内置解析器和识别引擎
./scripts/prepare-youtube.sh
./scripts/prepare-asr.sh

# 浏览器开发，启动本机 Go API、Vite 和热更新
pnpm dev

# 桌面开发，构建后运行 macOS 应用
pnpm desktop
```

`pnpm dev` 使用本机资料库。Go 仅监听回环地址的随机端口，Vite 代理 `/api` 请求。浏览器开发模式默认使用 127.0.0.1:5173。避免在开发服务和桌面应用中同时编辑同一个资料库。

`pnpm build` 先执行类型检查，再向 `web-dist/` 输出静态文件。桌面编译脚本会自动执行该步骤。Go 通过 `go:embed` 嵌入构建产物。安装后的应用不依赖 Vite 服务。直接运行 Go 编译或测试命令前请先执行 `pnpm build`。

Go 后端的 HTTP 接口、订阅解析、AI 与字幕任务统一通过 [Omnison v0.1.4](https://github.com/herlanai/omnison/tree/v0.1.4) 编解码 JSON。接口每次接收一个完整 JSON 值，保留 64 MiB 请求体上限。资料库和翻译响应中的原始片段沿用 `json.RawMessage`，由 Omnison 自动使用兼容路径。原有资料库无需转换。

桌面入口使用 OmniFuse v0.0.4 的 `Build` 注册日志实例和构造函数，通过 `omnifuse.Into(&app)` 取得 `*omnigo.Application`。装配成功后由 OmniGo 的 `RunMain` 在主线程启动窗口。

macOS 开发和打包都使用 `scripts/go-macos.sh`。OmniGo v0.1.16 默认禁止外部子页面导航。脚本在临时副本中应用 `scripts/omnigo-youtube.patch`，仅允许子页面加载 HTTPS 的 `www.youtube.com/embed/<视频 ID>`，主窗口仍限本地来源。原始模块缓存保持不变。直接执行 `go run .` 或 `go build .` 不包含此适配。

在线播放时，页面按来源策略向 YouTube 提供本机服务的来源，不含页面路径和查询参数。播放器使用 OmniWave 的应用标识。播放进度根据播放器发出的消息保存在本机。

在 macOS 上执行 `./scripts/package-macos.sh` 可生成 `dist/OmniWave.app`。脚本使用本地临时签名，未进行 Apple 公证。

## 生成 macOS 安装程序

在 Apple 芯片 Mac 上运行 `./scripts/installer-macos.sh`。脚本会重新构建应用，用 pkgbuild 和 productbuild 生成 `dist/OmniWave-<版本>-macOS-arm64.pkg`，再解包验证签名、安装路径、主程序及内置解析器，并写出 SHA-256 校验文件。

退出旧版后双击 .pkg，安装目标为 `/Applications/OmniWave.app`。此本地安装包未使用 Developer ID Installer 证书签名，也未经 Apple 公证。

首次启动时，如果没有 OmniWave 资料库但检测到旧版资料库，应用会继续使用旧版的数据目录、模型和钥匙串条目。两套资料库同时存在时优先使用 OmniWave。

## 使用

1. 在发现页打开精选节目，或搜索播客名称、粘贴 RSS、Apple Podcasts、小宇宙或 YouTube 地址。打开节目后点击订阅，启动时及每小时刷新。每页显示 60 集，连播可跨页。
2. 点单集播放。可收藏、下载、调速、前后跳转 15 秒。离线下载页可逐集删除。播放位置每 10 秒及暂停时保存。
3. 节目提供的 VTT、SRT 或兼容 JSON 字幕会自动载入。没有字幕时可导入文件，或手动转写。点击字幕定位，翻译后可切换双语、原文、中文。图片按钮可生成带二维码的海报，原站能否定位由链接支持情况决定。
4. 设置中填写 OpenAI 兼容的接口根地址（例如含 /v1）、模型和密钥。导读、精读、问答以当前文字稿为依据，长节目需要模型支持相应的上下文长度。可点击回答中的时间戳，使用系统语音朗读文章。

## 本机字幕

macOS Apple 芯片安装包内置 [CrispASR](https://github.com/CrispStrobe/CrispASR/releases/tag/v0.8.54)。打开没有字幕的单集，在识别引擎选择 Qwen3-ASR 0.6B 后点击「下载模型并生成字幕」。首次按需下载 [Q8 GGUF 模型](https://huggingface.co/cstr/qwen3-asr-0.6b-GGUF/blob/main/qwen3-asr-0.6b-q8_0.gguf) 约 960 MiB，优先访问 Hugging Face，失败时尝试 hf-mirror.com。通过 SHA-256 校验后保存到 `~/Library/Application Support/OmniWave/models`。已下载的媒体和模型可在离线时使用。音轨提取优先使用 macOS afconvert，不支持的格式会尝试调用 ffmpeg。

使用本地 Qwen3-ASR 时，首次生成的字幕会分批显示，可以直接点句子跳转。重新转写已有字幕时会保留旧版，识别成功后再替换。在线媒体仍需先下载音轨，YouTube 和视频 RSS 有独立音轨时优先取音频，下载失败会尝试原始媒体。支持分段读取且具有版本标识的大文件可以并行下载。下载和识别进度显示在字幕页。

本地转写不需要 API Key。自动翻译默认关闭，勾选后，识别出的字幕会分批发送给所选翻译服务。云端识别需要单独确认上传音频。翻译优先处理播放位置附近的字幕，Google 最多并发三批，AI 接口逐批处理。取消会保留已显示的结果，之后点击「翻译」可以继续处理缺失的译文。

## 可选依赖与隐私

- macOS 打包脚本从 [yt-dlp 官方发行页](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) 下载独立可执行文件，校验 SHA-256 后缓存至 dist/tools 并随应用打包。可在设置页查看解析器来源及 Node.js 状态。开发模式也支持系统 PATH 和 ~/.local/bin 下的 yt-dlp。单条 YouTube 链接直接打开播放页，频道优先通过公开 Atom 源获取近期视频，通常为 15 条。播放列表及频道解析回退路径最多请求 60 项。部分视频需要额外的 JavaScript 运行时、登录或网络条件。独立解析器及其依赖适用[上游许可条款](https://github.com/yt-dlp/yt-dlp#license)。小宇宙解析依赖公开网页的结构。
- 本地 Whisper 转写需要 openai-whisper 提供的 whisper 命令和 ffmpeg，默认模型 base，首次运行可能下载模型。云端转写使用 ffmpeg 分段后发送到所选接口的 /audio/transcriptions，要求支持 verbose_json 及 segments。
- macOS 数据位于 `~/Library/Application Support/OmniWave/library`，包含订阅、收藏、文字稿、问答、进度和下载媒体。密钥存入系统钥匙串。搜索使用 Apple 服务，翻译按设置将文本发送到 Google 翻译或所选模型，AI 操作会发送文字稿。不会自动上传到共享字幕库。
- 使用系统可用字体和语音。主要控件可切换四种语言，部分提示和 AI 输出仍为简体中文。精读由模型生成，未接入乔木精读内容库、共享字幕或自动更新。暂未验证 Windows 和 Linux。
- 图标来自 Lucide，许可见 web/public/LUCIDE-LICENSE.txt。

## 测试

```sh
pnpm build
pnpm test
./scripts/go-macos.sh test -race ./...
./scripts/go-macos.sh vet ./...
```

Go 测试使用本机临时 HTTP 服务、模拟钥匙串和模拟模型，无需真实 API Key。前端使用 Vitest 和 Testing Library，覆盖路由、分页、订阅迁移、播放器通信、字幕及翻译队列。
