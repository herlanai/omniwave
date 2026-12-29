import { db } from "./state";
const phrases = new Map(
  `发现|探索|Discover|見つける
全部单集|全部單集|Episodes|全エピソード
最近播放|最近播放|Recent|再生履歴
我的收藏|我的收藏|Favorites|お気に入り
离线下载|離線下載|Downloads|ダウンロード
我的订阅|我的訂閱|Subscriptions|購読中
设置|設定|Settings|設定
语言模型|語言模型|Language model|言語モデル
界面设置|介面設定|Interface|画面設定
语音识别|語音辨識|Transcription|音声認識
工具与存储|工具與儲存|Tools & storage|ツールとストレージ
取消|取消|Cancel|キャンセル
翻译方式|翻譯方式|Translation service|翻訳方法
配音引擎|配音引擎|Voice engine|音声エンジン
OpenAI 兼容接口|OpenAI 相容端點|OpenAI-compatible endpoint|OpenAI 互換エンドポイント
此接口用于 AI 问答、摘要和字幕翻译。|此端點用於 AI 問答、摘要和字幕翻譯。|Used for AI chat, summaries and subtitle translation.|AI 質問応答、要約、字幕翻訳に使用します。
留空保留系统钥匙串中的密钥|留空保留系統鑰匙圈中的金鑰|Leave blank to keep the key in Keychain|空欄の場合はキーチェーンのキーを保持
确认删除密钥|確認刪除金鑰|Confirm key removal|キーの削除を確認
请输入有效的 HTTP 或 HTTPS 地址|請輸入有效的 HTTP 或 HTTPS 網址|Enter a valid HTTP or HTTPS URL|有効な HTTP または HTTPS URL を入力してください
内置 Mozilla 英译中模型（约 42 MiB），无需联网或 API Key。|內建 Mozilla 英譯中模型（約 42 MiB），無需網路或 API Key。|Built-in Mozilla English-to-Chinese model (about 42 MiB). Works offline without an API key.|内蔵の Mozilla 英中翻訳モデル（約 42 MiB）。ネット接続や API キーは不要です。
将字幕文本发送至 Google 翻译。|將字幕文字傳送至 Google 翻譯。|Send subtitles to Google Translate.|字幕を Google 翻訳に送信します。
使用语言模型设置中的接口翻译字幕。|使用語言模型設定中的端點翻譯字幕。|Send subtitles to the configured language model endpoint.|設定した言語モデルに字幕を送信します。
本地 Whisper 需要安装 whisper 和 ffmpeg。|本機 Whisper 需要安裝 whisper 和 ffmpeg。|Local Whisper requires whisper and ffmpeg.|ローカル認識には whisper と ffmpeg が必要です。
收听统计|收聽統計|Listening stats|再生統計
添加订阅|新增訂閱|Add podcast|購読を追加
更新订阅|更新訂閱|Refresh|更新
返回|返回|Back|戻る
搜索节目，或粘贴 RSS、YouTube、视频直链|搜尋播客或貼上連結|Search podcasts or paste a URL|番組名または URL を入力
科技精选|科技精選|Tech picks|テック特集
可直接浏览|可直接瀏覽|Ready to browse|すぐに閲覧できる番組
播客|播客|Podcast|ポッドキャスト
视频|影片|Video|動画
音频|音訊|Audio|音声
有字幕|有字幕|Subtitles|字幕あり
暂无字幕|暫無字幕|No subtitles yet|字幕なし
字幕待查|字幕待查|Checking subtitles|字幕を確認中
字幕未知|字幕未知|Subtitles unknown|字幕不明
字幕生成中|字幕生成中|Generating subtitles|字幕生成中
本机已有字幕|本機已有字幕|Subtitles available locally|端末に字幕あり
订阅源提供字幕，播放时加载|訂閱源提供字幕，播放時載入|Feed subtitles load during playback|再生時に配信元の字幕を読み込みます
本机暂无字幕，在线播放时会尝试获取 YouTube 字幕|本機暫無字幕，線上播放時會嘗試取得 YouTube 字幕|No local subtitles. YouTube subtitles are checked during playback.|端末に字幕がありません。再生時に YouTube 字幕を確認します
仅视频|僅影片|Videos only|動画のみ
已订阅|已訂閱|Subscribed|購読中
AI 工程大会|AI 工程大會|AI conferences|AI カンファレンス
科技周报|科技週報|Weekly tech|週刊テック
AI 开发者访谈|AI 開發者訪談|AI interviews|AI 開発者対談
科技与商业|科技與商業|Tech & business|テックとビジネス
精选播客|精選播客|Featured podcasts|おすすめ番組
浏览单集|瀏覽單集|Browse episodes|エピソード一覧
跟随 Gimlet，听一家公司从零起步的故事。|跟隨 Gimlet，聽一家公司從零起步的故事。|Follow Gimlet as they build a company from scratch.|Gimlet と共に会社をゼロから立ち上げる物語。
每周与两位科技记者一起解读硅谷的新变化。|每週與兩位科技記者一起解讀矽谷的新變化。|Two tech reporters unpack Silicon Valley’s biggest stories.|記者二人がシリコンバレーの動きを解説します。
从日常生活里的小问题，听懂背后的经济学。|從日常生活裡的小問題，聽懂背後的經濟學。|Discover the economics behind everyday decisions.|身近な疑問から経済の仕組みを学びます。
今日精选|今日精選|Today’s pick|今日のおすすめ
通过《纽约时报》的每日播客，听懂全球新闻。|透過《紐約時報》的每日播客，聽懂全球新聞。|World news from The New York Times.|ニューヨーク・タイムズの音声ニュース。
尚未播放|尚未播放|Nothing playing|未再生
播放全部|播放全部|Play all|すべて再生
订阅节目|訂閱節目|Subscribe|購読する
取消订阅|取消訂閱|Unsubscribe|購読解除
搜索结果|搜尋結果|Search results|検索結果
查找节目|尋找節目|Find podcast|番組を検索
去发现播客|探索播客|Discover podcasts|番組を探す
暂无单集|暫無單集|No episodes yet|エピソードがありません
笔记|筆記|Notes|ノート
导出字幕|匯出字幕|Export captions|字幕を書き出す
显示与校时|顯示與校時|Display & timing|表示とタイミング
订阅迁移|訂閱轉移|Transfer subscriptions|購読の移行
播放队列|播放佇列|Play queue|再生キュー
倍速|倍速|Playback speed|再生速度
直连|直連|Direct|直接再生
播放语言|播放語言|Audio language|再生言語
关闭|關閉|Close|閉じる
完成|完成|Done|完了
配音音色|配音音色|Voice|音声
试听|試聽|Preview|試聴
取消试听|取消試聽|Cancel|キャンセル
停止试听|停止試聽|Stop|停止
原声|原聲|Original audio|オリジナル
中英混音|中英混音|Mandarin + original|中国語と原音
中文配音|中文配音|Mandarin dub|中国語吹き替え
本地英译中|本機英譯中|Offline English to Chinese|英語から中国語へ（端末内）
正在准备中文配音|正在準備中文配音|Preparing Mandarin audio|中国語音声を準備中
中文配音中|中文配音中|Playing Mandarin audio|中国語音声を再生中
中文配音已就绪|中文配音已就緒|Mandarin audio ready|中国語音声の準備完了
正在本地识别语音|正在本機辨識語音|Transcribing locally|端末で文字起こし中
正在本地翻译|正在本機翻譯|Translating locally|端末で翻訳中
正在合成中文|正在合成中文|Preparing speech|音声合成中
正在获取字幕|正在取得字幕|Loading subtitles|字幕を取得中
等待下一句|等待下一句|Waiting for next line|次の字幕を待機中
音量|音量|Volume|音量
静音|靜音|Mute|ミュート
取消静音|取消靜音|Unmute|ミュート解除
切换影院模式|切換劇院模式|Toggle theater mode|シアターモード切り替え
关闭 YouTube 播放器|關閉 YouTube 播放器|Close YouTube player|YouTube プレーヤーを閉じる
睡眠定时|睡眠定時|Sleep timer|スリープタイマー
字幕|字幕|Transcript|字幕
AI 导读|AI 導讀|AI overview|AI 要約
精读|精讀|Deep read|解説
问答|問答|Ask AI|質問
字幕工具栏|字幕工具列|Subtitle toolbar|字幕ツールバー
收起字幕工具栏|收合字幕工具列|Collapse subtitle toolbar|字幕ツールバーを折りたたむ
展开字幕工具栏|展開字幕工具列|Expand subtitle toolbar|字幕ツールバーを展開
字幕模式|字幕模式|Subtitle mode|字幕モード
搜索原文或译文|搜尋原文或譯文|Search original or translation|原文または訳文を検索
关闭搜索|關閉搜尋|Close search|検索を閉じる
更多字幕操作|更多字幕操作|More subtitle actions|その他の字幕操作
重新转写|重新轉錄|Transcribe again|再文字起こし
导入字幕|匯入字幕|Import captions|字幕を読み込む
双语|雙語|Bilingual|対訳
原文|原文|Original|原文
中文|中文|Chinese|中国語
跟随中|跟隨中|Following|追従中
跟随播放|跟隨播放|Follow|追従
翻译|翻譯|Translate|翻訳
边播边译|邊播邊譯|Translate as you play|再生しながら翻訳
停止随播翻译|停止隨播翻譯|Stop live translation|逐次翻訳を停止
翻译整集|翻譯整集|Translate all|全編を翻訳
从播放位置开始，提前翻译 10 条|從播放位置開始，提前翻譯 10 條|Translate 10 cues from the playhead|再生位置から字幕を10件先読みして翻訳
已预译|已預譯|Translated ahead|先読み翻訳済み
本地转写|本機轉錄|Local ASR|端末で文字起こし
云端转写|雲端轉錄|Cloud ASR|クラウド文字起こし
导入|匯入|Import|取込
频道|頻道|Channel|チャンネル
新对话|新對話|New chat|新規チャット
重新回答|重新回答|Retry|再回答
编辑重问|編輯重問|Edit question|質問を編集
提问|提問|Ask|質問する
复制|複製|Copy|コピー
移除时间戳复制|移除時間戳複製|Copy without timestamps|時刻なしでコピー
重新生成|重新產生|Regenerate|再生成
生成AI 导读|產生 AI 導讀|Generate overview|要約を作成
生成精读|產生精讀|Generate deep read|解説を作成
朗读 / 停止|朗讀 / 停止|Read / Stop|読み上げ / 停止
金句海报|佳句海報|Quote poster|引用ポスター
保存|儲存|Save|保存
删除当前接口密钥|刪除目前金鑰|Remove API key|キーを削除
本地 Whisper 模型|本機 Whisper 模型|Local Whisper model|ローカル Whisper モデル
云端转写模型|雲端轉錄模型|Cloud ASR model|クラウド文字起こしモデル
模型|模型|Model|モデル
字幕翻译|字幕翻譯|Translation|字幕翻訳
界面语言|介面語言|Language|言語
设置已保存|設定已儲存|Settings saved|保存しました
正在读取节目…|正在讀取節目…|Loading…|読み込み中…
下载完成|下載完成|Downloaded|ダウンロード完了`
    .split("\n")
    .map((row) => {
      const parts = row.split("|");
      return [parts[0], parts];
    }),
);
export function tr(text: string) {
  return phrases.get(text)?.[Number(db?.lang || 0)] || text;
}
