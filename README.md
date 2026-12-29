# OmniWave

用 Go 构建的播客与 YouTube 桌面学习工具。参考 [SubCast](https://github.com/joeseesun/subcast) 的产品流程独立实现，保留本仓库 MIT 许可证。

[SubCast 功能对照与待办](SUBCAST-PARITY.md)

## 科技订阅与视频播放

- 首次创建资料库会订阅 [AI Engineer（AIE）](https://www.youtube.com/@aiDotEngineer)、[This Week in Tech 视频版](https://feeds.twit.tv/twit_video_hd.xml)、[Latent Space](https://api.substack.com/feed/podcast/1084089.rss)、[硅谷101](https://feeds.fireside.fm/sv101/rss)、Next Token、No Priors、张小珺和 Lex Fridman。已存在的资料库保留原有订阅。可在“发现 → 科技精选”点击加号单独添加，取消后不会自动重新订阅。刷新时会连接这些节目的公开订阅源。
- “发现 → 可直接浏览”列出本机已有单集的订阅，打开列表无需联网。播放未下载的音视频仍需联网。Radiolab、Science Friday 和 TED Talks Daily 的旧地址会自动更新。部分精选播客的 RSS 读取失败时，应用按节目 ID 查询 Apple Podcasts 公开目录，最多补充 50 集。自定义私有地址不会传给该目录。
- 首页先显示本地单集，资料库内容较少时补充精选视频。订阅与批量导入最多同时处理 6 个节目。大型 RSS 先显示已收到的单集，再补齐历史记录。10 分钟内重新打开时跳过最近成功更新的订阅，手动刷新可立即检查。支持 HTTP 条件请求的源可跳过重复传输。
- 支持粘贴小宇宙节目或单集分享文案。单集链接会同时尝试载入所属节目。部分小宇宙 RSS 受限时可改用分享链接或搜索节目名称。首页及单集页中的视频只标记有媒体地址或关联 YouTube 链接的单集。
- Next Token、张小珺、42章经、十字路口、No Priors 和 Lex Fridman 的指定播客源会在后台请求对应的公开 YouTube 频道，使用标题和日期匹配近期视频。可切换回原版音频，离线下载保存原播客。不同版本的剪辑和时间轴可能有差异。宽屏视频下方展示单集简介，窄屏及音频可在标题下展开，点击时间戳可跳转。
- 在单集列表选择“仅视频”，或在顶部粘贴 YouTube 链接、MP4 / WebM 等媒体直链。本地视频可在“离线下载”导入。视频在单集页和字幕一起显示，切到其他页面后在小窗继续播放。本地和直连视频悬停可放大或收起，底栏可恢复画面。按 Esc 退出放大。
- 视频 RSS 同一条目含音频和视频时优先选视频。YouTube 已下载的单集优先从本地播放。在线单集先加载 YouTube 官方播放器，在后台解析字幕。音视频共用底栏进度条，拖动时预览时间，松开后跳转。暂停时拖动会保持暂停。YouTube 嵌入视频默认隐藏原生控制栏。点击视频右上角的半透明双箭头或底栏同款按钮，即可切换影院模式。播放、暂停、音量、静音、倍速、影院模式和关闭都在底栏，小窗播放时也能操作。倍速选项取决于视频。点字幕可跳转。若系统限制自动播放，点击底栏播放按钮。暂停时仍可能出现 YouTube 标题，片尾可能展示同频道推荐。
- YouTube 播放器报错或 22 秒内未就绪时，应用尝试直连媒体源。也可手动选择“切换到直连播放”使用视频字幕叠加。网络、地区、嵌入权限及系统编解码器会影响可播放性。

## 0.5.17 使用入口

- 英文字幕默认使用内置的 Mozilla 英译简中 2.2 专用模型（权重约 42 MiB），无需联网或 API Key。字幕工具栏点击「边播边译」，或从「…」中选择「翻译整集」。已有中文译文会保留。
- 旧版 Google 配置升级后改用本地英译中，原有 AI 设置继续生效。其他语种可在「设置 → 字幕翻译」手动选择 Google 或 AI 并保存。再次选择 Google 后，重启应用会保留选择。

- 在底栏「播放语言」或「设置 → 播放语言」选择「Mili-TTS · 离线中文」，试听苏晴、林溪或陆川，切换至「中文配音」或「中英混音」。已有引擎偏好保持不变。配音在本地生成，首次使用无字幕音频仍需准备语音识别模型。
- [Mili-TTS](https://github.com/kevinzhow/mili-tts) 使用官方 WebAssembly SIMD 运行时、[三种 Q8_0 普通话音色及 Q4_1 多音字模型](https://huggingface.co/kevinzhow/mili-tts)。开发和打包时由 scripts/prepare-mili.sh 下载、校验并缓存，安装包内含全部推理文件。Apache-2.0 许可及署名见应用 Contents/Resources/Mili-TTS。

打开单集时会检查缓存字幕。识别出英文和中文合并的双语字幕后，应用优先使用节目自带的中文，保留原有简繁体和时间轴。内置英译中模型返回乱码时，会将该句分段重试。重试仍失败时保留原文，继续翻译后续字幕。

字幕工具栏固定在字幕区底部。可切换双语、原文和中文，控制跟随播放与随播翻译，或搜索字幕。点击「…」可翻译整集、重新转写、导入字幕、调整显示与校时或导出字幕。点击向下箭头可折叠工具栏，搜索条件会保留。

macOS 版的订阅刷新、YouTube 搜索与解析、音视频下载会按目标地址使用系统手动配置的 HTTP、HTTPS 或 SOCKS 代理，并遵循系统绕过列表。更改代理后可直接重试。未启用对应的系统代理时沿用环境变量配置。暂不执行 PAC 自动配置脚本。

- 底部播放栏的倍速菜单提供 1.2× 和 1.25×。若 YouTube 内嵌播放器不支持 1.2× 且已解析出视频直链，可选「1.2× · 直连」从当前位置切换播放源。
- 点击底部播放栏中字幕按钮左侧的「播放语言」图标，在弹窗中切换原声、中文配音或中英混音，选择配音音色、试听并查看预译进度。语言和音色即时保存，点「完成」关闭弹窗。也可在设置中选择播放语言。默认使用原声，选择会保留至下次播放。中文配音、混音中的译音和音色试听默认使用 1.2 倍速并保持音高。译音跟随节目倍速调整，长句会按字幕可用时间自动提速。配音准备期间保留原声，中文播放时静音原轨，混音则保留 18% 原声音量。暂停、拖动、切换单集会同步调整配音。
- 中文配音和中英混音会从当前句开始预译并合成 10 条，第一句备好即可播放。播放一条就补一条，暂停时补满后停止，拖动进度条后优先处理新位置。已有译文会直接复用。单集页的「已预译」统计当前范围内连续可用的译文，配音合成进度可能稍晚。
- 原声播放时可在字幕页点击「边播边译」，使用设置中的字幕翻译服务，同样只预译当前及后续共 10 条。需要导出完整译文时可选择「翻译整集」。
- 没有字幕时，配音从当前时间起分段取音，每次最多 15 秒，尽量在停顿处切开。会按句数继续取音，遇到长时间静音或已预读约 150 秒时会暂停预读。临时字幕只在本次配音期间显示。如需保留完整字幕，请使用「生成字幕」。远程媒体需可访问的音轨，缺少范围请求支持或音轨地址失效时，可下载后播放或导入字幕。
- 在「设置 → 播放语言 → 配音音色」中选择声音，点「试听」听一段示例，再点「保存」。试听会暂时暂停当前节目，结束后恢复播放。轻量和增强引擎分别记住选择。轻量模式列出本机的中文系统声音，默认婷婷。增强模式可选 [Qwen3-TTS 的 9 个预设音色](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice)，默认 Vivian。
- 轻量模式使用本地 Qwen3-ASR、内置 Mozilla 英译中和 macOS 系统语音。已有字幕时无需下载识别模型。字幕翻译可在设置中单独选「本地英译中」。
- Apple 芯片 Mac 可选「设置 → 安装增强模型」。需先安装 [uv](https://docs.astral.sh/uv/)。应用准备独立的 Python 3.12 环境，按固定版本下载 [Nemotron 3.5 ASR 8bit](https://huggingface.co/mlx-community/nemotron-3.5-asr-streaming-0.6b-8bit)、[Hy-MT3 1.8B 4bit](https://huggingface.co/netprojects/Hy-MT3-1.8B-MLX-4bit) 和 [Qwen3-TTS 0.6B 4bit](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-4bit)。权重约 3.5 GB，另需运行环境和缓存空间。可取消后再继续，校验并加载成功后，在「配音引擎」选择「增强 · MLX」并保存。运行时使用本机 GPU，空闲两分钟后释放模型。模型保存在资料库同级的 live-v1 目录。
- 两种模式均针对英文节目。配音不上传音轨或字幕。片段边界、启动和跳转时可能漏读前几个词，长句或加速播放时可能截断。本功能不采集麦克风或系统声音。

- 在顶部选择“播客”或“YouTube”按名称搜索。直接粘贴链接也能打开。侧栏“我的订阅”旁的书架图标可导入 OPML、频道 CSV、NewPipe JSON 和链接文件，支持勾选和去重。导出的 OPML 包含订阅地址，请妥善保管。
- “离线下载”可导入本地音视频，应用会保存副本。移除副本不会删除外部原件。重新导入相同内容可找回笔记和字幕。
- 首页和列表中每集都标明“视频”或“音频”。本机已有字幕或订阅源提供字幕链接时显示“有字幕”。“暂无字幕”表示目前未找到可用字幕，YouTube 在线播放时还会尝试获取字幕。
- 单集列表支持关键词、日期和收听状态筛选。点击列表图标设为下一集。底栏可调整待播顺序、清空队列，或设置倒计时和本集结束时停止。左右方向键前后跳转 15 秒。
- 在有字幕的单集搜索原文或译文。点击每句旁的循环按钮可重复听，书本按钮可摘录和添加笔记。通过“显示与校时”设置本集时间偏移及全局视频字幕样式。
- “导出字幕”提供 SRT、VTT、ASS、TXT、JSON，可选原文、译文或双语。“笔记”页可导出 Markdown。导出与海报均保存到用户的 Downloads 目录，同名文件自动编号。
- 设置中的“管理模型”支持提前下载或移除本地模型。“收听统计”显示最近七天的收听时长。

本地翻译使用 [Bergamot](https://github.com/browsermt/bergamot-translator) 和 [Mozilla 英中翻译模型](https://github.com/mozilla/translations)。首次开发构建时，`scripts/prepare-translation.sh` 下载并校验模型、词表和运行时，约 52 MiB 文件随安装包分发。许可和来源见 `web/public/TRANSLATION-NOTICE.txt`。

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

macOS 开发和打包都使用 `scripts/go-macos.sh`。OmniGo v0.1.20 默认禁止外部子页面导航。脚本在临时副本中应用 `scripts/omnigo-youtube.patch`，仅允许子页面加载 HTTPS 的 `www.youtube.com/embed/<视频 ID>`，主窗口仍限本地来源。原始模块缓存保持不变。直接执行 `go run .` 或 `go build .` 不包含此适配。

在线播放时，页面按来源策略向 YouTube 提供本机服务的来源，不含页面路径和查询参数。播放器使用 OmniWave 的应用标识。播放进度根据播放器发出的消息保存在本机。

在 macOS 上执行 `./scripts/package-macos.sh` 可生成 `dist/OmniWave.app`。脚本使用本地临时签名，未进行 Apple 公证。

## macOS 拖放安装

双击打开 `.dmg`，将左侧的 OmniWave 拖到右侧的「应用程序」文件夹。更新前请先退出旧版，拖放时选择「替换」。复制完成后推出磁盘映像，从「应用程序」启动 OmniWave。订阅、播放记录和离线媒体保存在应用外部。

在 Apple 芯片 Mac 上运行 `./scripts/installer-macos.sh`，生成 `dist/OmniWave-<版本>-macOS-arm64.dmg` 和 SHA-256 校验文件。构建时使用 Swift 绘制双分辨率背景，由 Python 直接写入 Finder 窗口设置和图标坐标，无需授权控制 Finder。脚本首次构建时下载并校验 ds_store 和 mac_alias，缓存在 `dist/tools/dmg`。生成后重新挂载只读映像，验证窗口布局、拖放目标、背景引用、应用签名、主程序和内置工具。应用使用本地临时签名，未进行 Apple 公证。

首次启动时，如果没有 OmniWave 资料库但检测到旧版资料库，应用会继续使用旧版的数据目录、模型和钥匙串条目。两套资料库同时存在时优先使用 OmniWave。

## 使用

1. 在发现页打开精选节目，或搜索播客名称、粘贴 RSS、Apple Podcasts、小宇宙或 YouTube 地址。打开节目后点击订阅，启动时及每小时刷新。每页显示 60 集，连播可跨页。
2. 点单集播放。可收藏、下载、调速、前后跳转 15 秒。离线下载页可逐集删除。播放位置每 10 秒及暂停时保存。
3. 节目提供的 VTT、SRT 或兼容 JSON 字幕会自动载入。没有字幕时可导入文件，或手动转写。点击字幕定位，翻译后可切换双语、原文、中文。图片按钮可生成带二维码的海报，原站能否定位由链接支持情况决定。
4. 设置中填写 OpenAI 兼容的接口根地址（例如含 /v1）、模型和密钥。导读、精读、问答以当前文字稿为依据，长节目需要模型支持相应的上下文长度。可点击回答中的时间戳，使用系统语音朗读文章。

## 本机字幕

macOS Apple 芯片安装包内置 [CrispASR](https://github.com/CrispStrobe/CrispASR/releases/tag/v0.8.54)。打开没有字幕的单集，在识别引擎选择 Qwen3-ASR 0.6B 后点击「下载模型并生成字幕」。首次按需下载 [Q8 GGUF 模型](https://huggingface.co/cstr/qwen3-asr-0.6b-GGUF/blob/main/qwen3-asr-0.6b-q8_0.gguf) 约 960 MiB，优先访问 Hugging Face，失败时尝试 hf-mirror.com。通过 SHA-256 校验后保存到 `~/Library/Application Support/OmniWave/models`。已下载的媒体和模型可在离线时使用。音轨提取优先使用 macOS afconvert，不支持的格式会尝试调用 ffmpeg。

使用本地 Qwen3-ASR 时，首次生成的字幕会分批显示，可以直接点句子跳转。重新转写已有字幕时会保留旧版，识别成功后再替换。手动生成整集字幕仍需先下载音轨，YouTube 和视频 RSS 有独立音轨时优先取音频，下载失败会尝试原始媒体。支持分段读取且具有版本标识的大文件可以并行下载。分段下载停滞后会重试剩余范围，必要时改为单路下载。下载和识别进度显示在字幕页。

本地转写不需要 API Key。自动翻译默认关闭，勾选后，识别出的字幕会分批交给所选翻译引擎。中文配音始终使用本地翻译引擎，不会为配音请求 Google 或 AI 服务。云端识别需要单独确认上传音频。翻译优先处理播放位置附近的字幕，在线翻译逐批处理，Google 请求间隔至少一秒。遇到 HTTP 429 限流时，英文字幕暂用本地模型，按服务端指定的等待时间恢复在线请求，未指定时等待一分钟。取消会保留已显示的结果，之后点击「翻译」可以继续处理缺失的译文。

## 可选依赖与隐私

- macOS 打包脚本从 [yt-dlp 官方发行页](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) 下载独立可执行文件，校验 SHA-256 后缓存至 dist/tools 并随应用打包。可在设置页查看解析器来源及 Node.js 状态。开发模式也支持系统 PATH 和 ~/.local/bin 下的 yt-dlp。单条 YouTube 链接直接打开播放页，频道优先通过公开 Atom 源获取近期视频，通常为 15 条。播放列表及频道解析回退路径最多请求 60 项。部分视频需要额外的 JavaScript 运行时、登录或网络条件。独立解析器及其依赖适用[上游许可条款](https://github.com/yt-dlp/yt-dlp#license)。小宇宙解析依赖公开网页的结构。
- 本地 Whisper 转写需要 openai-whisper 提供的 whisper 命令和 ffmpeg，默认模型 base，首次运行可能下载模型。云端转写使用 ffmpeg 分段后发送到所选接口的 /audio/transcriptions，要求支持 verbose_json 及 segments。
- macOS 数据位于 `~/Library/Application Support/OmniWave/library`，包含订阅、收藏、文字稿、问答、进度和下载媒体。密钥存入系统钥匙串。搜索使用 Apple 服务，字幕翻译可在本地完成，选择 Google 或 AI 时会发送文本给相应服务，AI 操作会发送文字稿。不会自动上传到共享字幕库。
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


安装包以独立进程调用 FFmpeg 9.0。构建时通过 `scripts/prepare-ffmpeg.sh` 获取并校验 macOS arm64 wheel，开发环境也可以使用 PATH 中的 ffmpeg。参见 [发行信息](assets/FFmpeg-NOTICE.txt) 和 [许可](assets/FFmpeg-GPLv2.txt)。
