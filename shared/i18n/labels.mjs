// Short interface labels use reviewed translations, independent of the model.
export const labels = {
  '首页':['Home','ホーム'], '邮箱':['Mail','メール'], '状态':['Status','稼働状況'],
  '余票':['Train tickets','列車の空席'], '测速':['Speed test','速度測定'], '工具':['Tools','ツール'],
  '传送':['Share files','ファイル共有'], '画布':['Canvas','キャンバス'], '笔记':['Notes','ノート'],
  '博客':['Blog','ブログ'], '资源':['Resources','リソース'], '导航':['Directory','リンク集'],
  '新闻':['News','ニュース'], '订阅':['Feeds','フィード'], '专注':['Focus','集中'],
  '姬漫':['JM Comic','JM Comic'], '轻小说':['Light novels','ライトノベル'],
  '小说':['Novels','小説'], '番剧':['Anime','アニメ'], '影视':['Movies & TV','映画・ドラマ'],
  '游戏':['Games','ゲーム'], '实验':['Experiments','実験室'], '日志':['Changelog','更新履歴'],
  '设备':['Setup','使用機材'], '友链':['Friends','友人のサイト'], '关于':['About','このサイトについて'],
  '搜索':['Search','検索'], '登录':['Sign in','ログイン'], '注册':['Sign up','新規登録'],
  '退出':['Sign out','ログアウト'], '个人中心':['My account','マイページ'],
  '管理台':['Admin','管理画面'], '全站统计':['Site analytics','サイト統計'],
  '探索小站':['Explore','サイトを探す'], '返回首页':['Back to home','ホームに戻る'],
  '返回':['Back','戻る'], '保存':['Save','保存'], '取消':['Cancel','キャンセル'],
  '关闭':['Close','閉じる'], '删除':['Delete','削除'], '编辑':['Edit','編集'],
  '确认':['Confirm','確認'], '刷新':['Refresh','更新'], '重新检测':['Check again','再確認'],
  '加载中…':['Loading…','読み込み中…'], '暂无数据':['No data yet','データがありません'],
  '邮箱账号':['Mail username','メールアカウント'], '原主站账号':['Legacy account','旧サイトのアカウント'],
  '密码':['Password','パスワード'], '显示密码':['Show password','パスワードを表示'],
  '隐藏密码':['Hide password','パスワードを隠す'], '账号名':['Username','ユーザー名'],
  '欢迎回来':['Welcome back','おかえりなさい'], '登录方式':['Sign-in method','ログイン方法'],
  '新闻阅读室':['News reader','ニュースリーダー'], '全部':['All','すべて'],
  '稍后阅读':['Read later','あとで読む'], '移出稍后阅读':['Remove from saved','保存済みから削除'],
  '更新日志':['Changelog','更新履歴'], '服务状态':['Service status','サービスの稼働状況'],
  '全站检测摘要':['Service check summary','サービス確認の概要'],
  '新加坡节点':['Singapore node','シンガポール拠点'], '加拿大节点':['Canada node','カナダ拠点'],
  '可访问':['Available','アクセス可能'], '返回错误':['Error response','エラー応答'],
  '尚未确认':['Unconfirmed','未確認'], '暂无报告':['No report yet','レポートなし'],
  '全国运行图':['National train map','全国列車運行マップ'], '暂停自动核对':['Pause automatic checks','自動確認を一時停止'],
  '继续自动核对':['Resume automatic checks','自動確認を再開'],
  '视频链接解析':['Video link tools','動画リンクツール'], '链接解析':['Link analysis','リンク解析'],
  '视频链接或分享文案':['Video link or shared text','動画リンクまたは共有テキスト'],
  '解析链接':['Analyze link','リンクを解析'], '打开原站':['Open source site','元のサイトを開く'],
  '加载官方预览':['Load official preview','公式プレビューを読み込む'],
  '查找视频直链':['Find direct video links','動画の直接リンクを探す'],
  '人机验证中':['Verifying…','確認中…'], '查询直链中':['Finding direct links…','直接リンクを検索中…'],
  '未取得直链':['No direct link obtained','直接リンクを取得できませんでした'],
  '网页变化雷达':['Page change monitor','ページ更新モニター'], 'Webhook 回调信箱':['Webhook inbox','Webhook 受信箱'],
  '短链工坊':['Short links','短縮リンク'], '累计访问量':['Total visits','累計訪問数'],
  '收起侧栏':['Collapse sidebar','サイドバーを折りたたむ'], '展开侧栏':['Expand sidebar','サイドバーを開く'],
  '搜索站内入口':['Search site links','サイト内のリンクを検索'], '搜索站内内容':['Search this site','サイト内検索'],
  '跳转到正文':['Skip to content','本文へ移動'], '返回顶部':['Back to top','ページ上部へ'],
};

export function knownTranslation(text, target) {
  if (target === 'original') return text;
  const entry = labels[text];
  if (entry) return target === 'zh' ? text : entry[target === 'en' ? 0 : 1];
  return null;
}
