// Check registered entry points only. No guessed production query IDs and no credentials.
import { APPS } from '../shared/pwa/sites.mjs';

export function makeResponsiveEntries(toolIds) {
  const result = new Map();
  const add = (url, kind='public') => result.set(url,{url,kind});
  for (const app of APPS) add(`https://${app.host}/`);
  for (const host of ['yukino.bond','user.yukino.bond','videodl.yukino.bond']) add(`https://${host}/`);
  for (const path of ['notes','login','register']) add(`https://www.yukino.bond/${path}`);
  for (const path of ['admin','admin/posts','admin/box']) add(`https://www.yukino.bond/${path}`,'guest-gate');
  add('https://user.yukino.bond/admin','guest-gate');
  for (const id of toolIds) add(`https://tools.yukino.bond/?tool=${encodeURIComponent(id)}`);
  for (const path of ['ticket','transfer','live','arrivalinfo','national']) add(`https://cr.yukino.bond/${path}`);
  for (const tab of ['calendar','results','standings','dotd','paddock','live','analysis','news','guide','leclerc']) add(`https://f1.yukino.bond/?tab=${tab}`);
  for (const path of ['age-of-nations','fog-harbor-files','metro-atelier']) add(`https://games.yukino.bond/${path}/`,'game');
  for (const host of ['ln','novel']) for (const path of ['install','login','sources','shelf','history']) add(`https://${host}.yukino.bond/${path}`);
  for (const path of ['favorites','settings']) add(`https://pixiv.yukino.bond/${path}`);
  return [...result.values()];
}
