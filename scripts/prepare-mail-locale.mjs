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

const humanCopy = {
  zh: { humanCheckTitle: '安全验证', humanCheckDescription: '完成下方 Cloudflare 验证后继续注册。' },
  en: { humanCheckTitle: 'Security check', humanCheckDescription: 'Complete the Cloudflare check below to continue signing up.' },
  ja: { humanCheckTitle: 'セキュリティ認証', humanCheckDescription: '下の Cloudflare 認証を完了すると登録を続行できます。' },
};
const japanese = {
  ...humanCopy.ja,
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
  ['        zh,\n        en\n', '        zh: { ...zh, ...' + JSON.stringify(humanCopy.zh) + ' },\n        en: { ...en, ...' + JSON.stringify(humanCopy.en) + ' },\n        ja\n'],
]);

await patch('views/login/index.vue', [
  [`          <div v-show="verifyShow"
               class="register-turnstile"`, `          <section v-show="verifyShow" class="mail-human-card" :aria-label="$t('humanCheckTitle')">
            <span class="mail-human-card__brand">YUKINO</span>
            <h3>{{ $t('humanCheckTitle') }}</h3>
            <p>{{ $t('humanCheckDescription') }}</p>
            <div class="register-turnstile"
               data-size="compact"`],
  [`{{ $t('verifyModuleFailed') }}</span>
          </div>
          <el-button class="btn" style="margin: 0"`, `{{ $t('verifyModuleFailed') }}</span>
            </div>
          </section>
          <el-button class="btn" style="margin: 0"`],
  ['.register-turnstile { margin-bottom: 18px; }', `.mail-human-card {
  box-sizing: border-box; display: grid; gap: 6px; margin: 6px 0 14px; padding: 14px;
  border: 1px solid var(--yukino-line, #bfcfe6); border-radius: 16px;
  background: var(--yukino-surface, #f5f9ff); color: var(--yukino-text, #183052);
  &__brand { font-size: 10px; font-weight: 700; letter-spacing: .14em; color: var(--yukino-accent, #2357a7); }
  h3 { margin: 0; font-size: 16px; line-height: 1.4; }
  p { margin: 0 0 6px; font-size: 13px; line-height: 1.55; }
}
.register-turnstile { min-width: 0; }`],
]);

// Vite hashes the mailbox styles after applying the common color conversion.
await writeFile('mailbox/mail-vue/postcss.config.mjs',
  "import {transformThemeColors} from '../../shared/theme/postcss.mjs';\nexport default {plugins:[transformThemeColors()]};\n");