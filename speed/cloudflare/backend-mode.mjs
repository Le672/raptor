// This gate applies only to the existing Speed origin. Shared Workers for
// Status, Tools, Draw and Drop never consume the new database binding.
export function chooseSpeedBackend(host, path, env, method='GET') {
  if (host!=='speed.yukino.bond'||!/^\/api\/speed(?:\/|$)/.test(path)) return 'unrelated';
  if (env.SPEED_BACKEND==='drain'&&method==='POST'&&/^\/api\/speed\/(?:session|report)\/?$/.test(path))return 'drain';
  if (env.SPEED_BACKEND!=='d1')return 'origin';
  // An armed but incomplete switch must not accept writes into two stores.
  return env.SPEED_DB&&env.SPEED_MIGRATION_VERIFIED==='1'?'d1':'blocked';
}
