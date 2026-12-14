# OmniCast

用 Go 构建的播客与 YouTube 桌面学习工具。参考 [SubCast](https://github.com/joeseesun/subcast) 的产品流程独立实现，保留本仓库 MIT 许可证。

[SubCast 功能对照与待办](SUBCAST-PARITY.md)

## 0.4.0 使用入口

- 在顶部选择“播客”或“YouTube”按名称搜索。直接粘贴链接也能打开。侧栏“我的订阅”旁的书架图标可导入 OPML、频道 CSV、NewPipe JSON 和链接文件，支持勾选和去重。导出的 OPML 包含订阅地址，请妥善保管。
- “离线下载”可导入本地音视频，应用会保存副本。移除副本不会删除外部原件。重新导入相同内容可找回笔记和字幕。
- 单集列表支持关键词、日期和收听状态筛选。点击列表图标设为下一集。底栏可调整待播顺序、清空队列，或设置倒计时和本集结束时停止。左右方向键前后跳转 15 秒。
- 在有字幕的单集搜索原文或译文。点击每句旁的循环按钮可重复听，书本按钮可摘录和添加笔记。通过“显示与校时”设置本集时间偏移及全局视频字幕样式。
- “导出字幕”提供 SRT、VTT、ASS、TXT、JSON，可选原文、译文或双语。“笔记”页可导出 Markdown。导出与海报均保存到用户的 Downloads 目录，同名文件自动编号。
- 设置中的“管理模型”支持提前下载或移除本地模型。“收听统计”显示最近七天的收听时长。

## 启动

需要 Go 1.26.6 或更新版本。macOS Apple Silicon 已实测启动。桌面程序通过 OmniGo WebView 加载编译时嵌入的 HTML、CSS 和 JavaScript，不需要 Node 开发服务器。OmniFuse 注入服务和 OmniLog 结构化日志实例。

```sh
# macOS 初次开发如需 YouTube，先准备解析器
./scripts/prepare-youtube.sh
./scripts/prepare-asr.sh
go run .
```

不使用 YouTube 和 Qwen3-ASR 时可直接运行 `go run .`。

在 macOS 上执行 `./scripts/package-macos.sh` 可生成 `dist/OmniCast.app`。脚本使用本地临时签名，未进行 Apple 公证。

## 生成 macOS 安装程序

在 Apple 芯片 Mac 上运行 `./scripts/installer-macos.sh`。脚本会重新构建应用，用 pkgbuild 和 productbuild 生成 `dist/OmniCast-<版本>-macOS-arm64.pkg`，再解包验证签名、安装路径、主程序及内置解析器，并写出 SHA-256 校验文件。

退出旧版后双击 .pkg，安装目标为 `/Applications/OmniCast.app`。此本地安装包未使用 Developer ID Installer 证书签名，也未经 Apple 公证。

## 使用

1. 在发现页打开精选节目，或搜索播客名称、粘贴 RSS、Apple Podcasts、小宇宙或 YouTube 地址。打开节目后点击订阅，启动时及每小时刷新。每页显示 60 集，连播可跨页。
2. 点单集播放。可收藏、下载、调速、前后跳转 15 秒。离线下载页可逐集删除。播放位置每 10 秒及暂停时保存。
3. 节目提供的 VTT、SRT 或兼容 JSON 字幕会自动载入。没有字幕时可导入文件，或手动转写。点击字幕定位，翻译后可切换双语、原文、中文。图片按钮可生成带二维码的海报，原站能否定位由链接支持情况决定。
4. 设置中填写 OpenAI 兼容的接口根地址（例如含 /v1）、模型和密钥。导读、精读、问答以当前文字稿为依据，长节目需要模型支持相应的上下文长度。可点击回答中的时间戳，使用系统语音朗读文章。

## 本机字幕

macOS Apple 芯片安装包内置 [CrispASR](https://github.com/CrispStrobe/CrispASR/releases/tag/v0.8.54)。打开没有字幕的单集，在识别引擎选择 Qwen3-ASR 0.6B 后点击「下载模型并生成字幕」。首次按需下载 [Q8 GGUF 模型](https://huggingface.co/cstr/qwen3-asr-0.6b-GGUF/blob/main/qwen3-asr-0.6b-q8_0.gguf) 约 960 MiB，优先访问 Hugging Face，失败时尝试 hf-mirror.com。通过 SHA-256 校验后保存到 `~/Library/Application Support/OmniCast/models`。已下载的媒体和模型可在离线时使用。音轨提取优先使用 macOS afconvert，不支持的格式会尝试调用 ffmpeg。

转写不需要 API Key。自动翻译默认关闭，勾选后字幕文本会发给所选翻译服务。云端识别需要单独确认上传音频。可在字幕页取消下载或识别。

## 可选依赖与隐私

- macOS 打包脚本从 [yt-dlp 官方发行页](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) 下载独立可执行文件，校验 SHA-256 后缓存至 dist/tools 并随应用打包。可在设置页查看解析器来源及 Node.js 状态。开发模式也支持系统 PATH 和 ~/.local/bin 下的 yt-dlp。单条 YouTube 链接直接打开播放页，频道和播放列表每次最多请求 60 项。部分视频需要额外的 JavaScript 运行时、登录或网络条件。独立解析器及其依赖适用[上游许可条款](https://github.com/yt-dlp/yt-dlp#license)。小宇宙解析依赖公开网页的结构。
- 本地 Whisper 转写需要 openai-whisper 提供的 whisper 命令和 ffmpeg，默认模型 base，首次运行可能下载模型。云端转写使用 ffmpeg 分段后发送到所选接口的 /audio/transcriptions，要求支持 verbose_json 及 segments。
- macOS 数据位于 `~/Library/Application Support/OmniCast/library`，包含订阅、收藏、文字稿、问答、进度和下载媒体。密钥存入系统钥匙串。搜索使用 Apple 服务，翻译按设置将文本发送到 Google 翻译或所选模型，AI 操作会发送文字稿。不会自动上传到共享字幕库。
- 使用系统可用字体和语音。主要控件可切换四种语言，部分提示和 AI 输出仍为简体中文。精读由模型生成，未接入乔木精读内容库、共享字幕或自动更新。暂未验证 Windows 和 Linux。
- 图标来自 Lucide，许可见 web/LUCIDE-LICENSE.txt。

## 测试

```sh
go test ./...
go vet ./...
node --test tests/*.cjs
```

Go 测试使用本机临时 HTTP 服务、模拟钥匙串和模拟模型，无需真实 API Key。前端测试需 Node.js 22 或更新版本。
