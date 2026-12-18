// Shared, exact metadata facets for both public video catalogs.
const regions = [
  ['cn','中国大陆','中国|大陆|内地|中国内地|中國|中國大陸|中國內地|China|Mainland China'],
  ['hk','中国香港','香港|中國香港|Hong Kong'], ['tw','中国台湾','台湾|臺灣|台灣|中國臺灣|Taiwan'],
  ['jp','日本','Japan'], ['kr','韩国','韓國|South Korea|Korea'], ['us','美国','美國|USA|US|U.S.|United States|United States of America'],
  ['uk','英国','英國|UK|U.K.|United Kingdom|Great Britain'], ['fr','法国','法國|France'],
  ['de','德国','德國|Germany'], ['th','泰国','泰國|Thailand'], ['in','印度','India'],
  ['ca','加拿大','Canada'], ['au','澳大利亚','澳洲|澳大利亞|Australia'], ['it','意大利','義大利|Italy'],
  ['es','西班牙','Spain'], ['ru','俄罗斯','俄羅斯|Russia'], ['sg','新加坡','Singapore'],
  ['mx','墨西哥','Mexico'], ['nz','新西兰','新西蘭|紐西蘭|New Zealand'], ['id','印度尼西亚','印尼|印度尼西亞|Indonesia'],
  ['my','马来西亚','馬來西亞|Malaysia'], ['ph','菲律宾','菲律賓|Philippines'], ['vn','越南','Vietnam'],
  ['br','巴西','Brazil'], ['se','瑞典','Sweden'], ['dk','丹麦','丹麥|Denmark'], ['nl','荷兰','荷蘭|Netherlands'],
];
const topics = [
  ['drama','剧情','劇情|Drama'], ['action','动作','動作|Action'], ['comedy','喜剧','喜劇|Comedy'],
  ['romance','爱情','愛情|恋爱|戀愛|Romance'], ['scifi','科幻','Sci-fi|Sci Fi|Science Fiction'],
  ['fantasy','奇幻','Fantasy'], ['adventure','冒险','冒險|Adventure'], ['mystery','悬疑','懸疑|推理|Mystery'],
  ['crime','犯罪','Crime'], ['thriller','惊悚','驚悚|Thriller'], ['horror','恐怖','Horror'],
  ['family','家庭','Family'], ['history','历史','歷史|History'], ['war','战争','戰爭|War'],
  ['period','古装','古裝|Costume'], ['disaster','灾难','災難|Disaster'], ['short','短片','Short'],
  ['music','音乐','音樂|Music|歌舞|Musical'], ['sport','运动','運動|体育|體育|Sport|Sports'],
  ['everyday','日常','生活|Slice of Life'], ['school','校园','校園|School'], ['martial','武侠','武俠|Wuxia'],
  ['wuxia-fantasy','仙侠','仙俠|修仙'], ['biography','传记','傳記|Biography'],
];
const unknown = ['unknown','未标注'];
const choices = entries => [...entries.map(([id,label])=>[id,label]),unknown];
export const videoRegions = [...choices(regions).slice(0,-1),['other','其他有标注地区'],unknown];
export const videoTopics = choices(topics);
export const firstCatalogYear = 1980;
export function videoYears(today = new Date()) {
  const upper = today.getUTCFullYear()+1;
  return [...Array.from({length:upper-firstCatalogYear+1},(_,i)=>[String(upper-i),String(upper-i)+' 年']),['older','1980 年前'],unknown];
}
const normalized = value => value.normalize('NFKC').trim().toLowerCase();
const aliases = entries => new Map(entries.flatMap(([id,label,list])=>[label,...list.split('|')].map(value=>[normalized(value),id])));
const regionAliases=aliases(regions),topicAliases=aliases(topics);
const names = value => String(value||'').split(/[\/,，、;；|・·＋+\r\n]+/).map(normalized).filter(Boolean);

function rawMatch(values,map) { return new Set(values.map(value=>map.get(value)).filter(Boolean)); }
function explicitRegion(item) {
  const area=rawMatch(names(item.area),regionAliases);
  if(area.size)return area;
  if(!/^(?:|其他|其它|未知|未标注|未標註|unknown|n\/a|-)$/.test(normalized(String(item.area||''))))return new Set(['other']);
  // Only categories specifying a single geography can supply missing region metadata.
  const labels={国产动漫:'cn',大陆综艺:'cn',国产剧:'cn',内地剧:'cn',大陆剧:'cn',香港剧:'hk',韩国剧:'kr',台湾剧:'tw',日本剧:'jp',泰国剧:'th'};
  const region=Object.hasOwn(labels,item.category)?labels[item.category]:undefined;
  return new Set(region?[region]:[]);
}
function explicitTopic(item) {
  const labels=names(item.tags?.join(','));
  if(item.category)labels.push(...names(item.category.replace(/(?:电影|片|剧)$/,'')));
  return rawMatch(labels,topicAliases);
}
function pick(value,options){return options.some(([id])=>value===id)?value:'all';}
export function catalogFacets(params) {
  return {region:pick(params.get('region'),videoRegions),year:pick(params.get('year'),videoYears()),topic:pick(params.get('topic'),videoTopics)};
}
export const hasCatalogFacets = ({region,year,topic}) => region!=='all'||year!=='all'||topic!=='all';
export function catalogGroupMatches(items,facets) {
  if(!facets||!hasCatalogFacets(facets))return true;
  const {region,year,topic}=facets;
  const itemYear = /^(?:18|19|20)\d{2}$/.test(items[0].year||'') ? Number(items[0].year) : 0;
  if(year!=='all'&&(year==='older'?itemYear<1800||itemYear>=firstCatalogYear:year==='unknown'?itemYear!==0:String(itemYear)!==year))return false;
  const around=new Set(),themes=new Set();
  for(const item of items) {
    for(const tag of explicitRegion(item))around.add(tag);
    for(const tag of explicitTopic(item))themes.add(tag);
  }
  return (region==='all'||(region==='unknown'?!around.size:around.has(region))) &&
    (topic==='all'||(topic==='unknown'?!themes.size:themes.has(topic)));
}
