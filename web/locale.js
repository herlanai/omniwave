const phrases = new Map(
  `发现|探索|Discover|見つける
全部单集|全部單集|Episodes|全エピソード
最近播放|最近播放|Recent|再生履歴
我的收藏|我的收藏|Favorites|お気に入り
离线下载|離線下載|Downloads|ダウンロード
我的订阅|我的訂閱|Subscriptions|購読中
设置|設定|Settings|設定
收听统计|收聽統計|Listening stats|再生統計
添加订阅|新增訂閱|Add podcast|購読を追加
更新订阅|更新訂閱|Refresh|更新
返回|返回|Back|戻る
搜索播客，或粘贴 RSS、YouTube、小宇宙链接|搜尋播客或貼上連結|Search podcasts or paste a URL|番組名または URL を入力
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
睡眠定时|睡眠定時|Sleep timer|スリープタイマー
字幕|字幕|Transcript|字幕
AI 导读|AI 導讀|AI overview|AI 要約
精读|精讀|Deep read|解説
问答|問答|Ask AI|質問
双语|雙語|Bilingual|対訳
原文|原文|Original|原文
中文|中文|Chinese|中国語
跟随中|跟隨中|Following|追従中
跟随播放|跟隨播放|Follow|追従
翻译|翻譯|Translate|翻訳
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
function tr(text) {
  return phrases.get(text)?.[Number(db?.lang || 0)] || text;
}
function localize() {
  document.documentElement.lang = ["zh-CN", "zh-TW", "en", "ja"][db.lang || 0];
  $("#query").placeholder = tr("搜索播客，或粘贴 RSS、YouTube、小宇宙链接");
  for (let b of document.querySelectorAll(
    "aside>.small,aside>button,header>button",
  )) {
    const node = [...b.childNodes].find(
      (n) => n.nodeType === 3 && n.textContent.trim(),
    );
    if (node) {
      b.dataset.label ||= node.textContent.trim();
      node.textContent = tr(b.dataset.label);
    }
  }
}
