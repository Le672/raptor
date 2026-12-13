import { readFile, writeFile } from 'node:fs/promises';

const source = 'mailbox/mail-vue/src/';
async function patch(file, edits) {
  const path = source + file;
  let text = await readFile(path, 'utf8');
  for (const [before, after, count = 1] of edits) {
    if (text.split(before).length !== count + 1) throw new Error(`Mailbox source changed: ${file}`);
    text = text.replaceAll(before, after);
  }
  await writeFile(path, text);
}

await patch('router/index.js', [
  ['createWebHistory(import.meta.env.BASE_URL)', "createWebHistory(location.pathname.match(/^\\/(cn|en|jp)(?=\\/|$)/)?.[0] || import.meta.env.BASE_URL)"],
]);

await patch('App.vue', [
  ["settingStore.lang === 'zh' ? zhCn : null", "locale === 'zh' ? zhCn : locale === 'ja' ? ja : null"],
  ["import('@/icons/index.js')", "import ja from 'element-plus/es/locale/lang/ja';\nimport('@/icons/index.js')"],
  ['const { locale } = useI18n()', "const { locale } = useI18n()\nconst selectedLocale = { cn: 'zh', en: 'en', jp: 'ja' }[location.pathname.split('/')[1]]\nconst syncLanguage = () => {\n  locale.value = selectedLocale || settingStore.lang\n  document.documentElement.lang = locale.value === 'zh' ? 'zh-CN' : locale.value\n}"],
  ["locale.value = settingStore.lang\nwatch(() => settingStore.lang, () => {\n  locale.value = settingStore.lang\n  document.documentElement.lang = settingStore.lang === 'zh' ? 'zh-CN' : 'en'\n})", "syncLanguage()\nwatch(() => settingStore.lang, syncLanguage)"],
]);

const japanese = {
  inbox: '受信トレイ', drafts: '下書き', sent: '送信済み', starred: 'スター付き',
  settings: '設定', analytics: '利用状況', allUsers: 'すべてのユーザー', allMail: 'すべてのメール',
  permissions: '権限', inviteCode: '招待コード', SystemSettings: 'システム設定',
  noMoreData: 'これ以上のデータはありません', noMessagesFound: 'メールがありません',
  addAccount: 'メールアドレスを追加', emailAccount: 'メール', account: 'アドレス',
  userAccount: 'ユーザーのメールアドレス', deleteUser: 'アカウントを削除', deleteUserBtn: '削除',
  changePassword: 'パスワードを変更', newPassword: '新しいパスワード', confirmPassword: 'パスワードを確認',
  add: '追加', manage: '管理', rename: '名前を変更', delete: '削除', save: '保存',
  profile: 'プロフィール', change: '変更', changePwdBtn: '変更', username: 'ユーザー名',
  password: 'パスワード', login: 'ログイン', logout: 'ログアウト', register: '登録',
  compose: 'メールを作成', subject: '件名', send: '送信', from: '差出人', to: '宛先',
  reply: '返信', forward: '転送', cancel: 'キャンセル', confirm: '確認', search: '検索',
};
await patch('i18n/index.js', [
  ["import zh from './zh.js'", "import zh from './zh.js'\nconst ja = { ...en, ..." + JSON.stringify(japanese, null, 2) + " };"],
  ['        en\n', '        en,\n        ja\n'],
]);
