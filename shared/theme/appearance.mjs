const validThemes = new Set(['light', 'dark']);
export function appearanceAt(timeZone, date=new Date()) {
  try {
    const hours=new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',hourCycle:'h23'}).format(date);
    const hour=Number(hours);
    return hour<7||hour>=19?'dark':'light';
  } catch { return null; }
}

export function readAppearance(cookie) {
  const value=String(cookie).match(/(?:^|;\s*)yukino_theme=(light|dark|auto)(?=;|$)/)?.[1];
  return value||'auto';
}
export function resolvedAppearance(preference, edge, local) {
  return validThemes.has(preference) ? preference : validThemes.has(edge) ? edge : local === 'dark' ? 'dark' : 'light';
}
