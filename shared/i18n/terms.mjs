// Published names keep their original spelling even inside translated sentences.
const terms = /(?<![A-Za-z0-9])(?:Yukino(?: Portal| Mail| Speed| F1| IP)?|Personal Space|JM Comic|Pixiv|VideoDL|RailGo(?: Data Service)?|Open-Meteo|GeoNames|Oracle Corporation|OpenF1|Cloudflare(?: Turnstile)?|GitHub|F1)(?![A-Za-z0-9])|姬漫|列国纪元|雾港档案|换乘之间/gi;
const token = /\[YKN(\d+)\]/g;

export function protectTerms(text) {
  const names = [];
  const masked = text.replace(terms, name => `[YKN${names.push(name)-1}]`);
  if (!names.length) return null;
  return {
    masked,
    isNameOnly: !/[\p{L}\p{N}]/u.test(masked.replace(token, '')),
    restore(value) {
      const seen = new Set();
      let valid = true;
      const restored = value.replace(token, (match, index) => {
        const i = Number(index);
        if (i >= names.length || seen.has(i)) valid = false;
        seen.add(i);
        return names[i] ?? match;
      });
      return valid && seen.size === names.length ? restored : text;
    },
  };
}
