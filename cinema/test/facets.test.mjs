import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mergeCatalog as cinema} from '../../cinema/server/sources.mjs';
import {mergeCatalog as anime} from '../../comic/server/sources.mjs';
import {catalogFacets} from '../../shared/video-catalog-facets.mjs';

const title=(id, meta={})=>({id,title:id,year:'2024',area:'',tags:[],category:'',mediaKind:'series',sourceName:'test',...meta});
const filters=(str)=>catalogFacets(new URLSearchParams(str));

test('film search combines region, year and genre without dropping alternate providers',()=>{
  const entries=[
    title('first',{title:'Test',area:'美国',sourceName:'one'}),
    title('second',{title:'Test',area:'USA、英国',tags:['Science Fiction','冒险'],sourceName:'two'}),
    title('other-year',{year:'2023',area:'美国',tags:['科幻']}),
    title('other-genre',{area:'美国',tags:['剧情']}),
    title('other-region',{area:'加拿大',tags:['科幻']}),
  ];
  const found=cinema(entries,filters('region=us&year=2024&topic=scifi'));
  assert.deepEqual(found.map(a=>a.id),['first']);
  assert.deepEqual(found[0].variants.map(a=>a.id),['first','second']);
});

test('anime matches explicit tags and categorisation without inventing an untagged country',()=>{
  const shows=[title('jp',{area:'日本 / 中国大陆',tags:['日常・奇幻']}),title('east-asian',{category:'日韩动漫',tags:['奇幻']}),title('cn',{category:'国产动漫',tags:['冒险']}),title('unmarked')];
  assert.deepEqual(anime(shows,filters('region=jp&topic=fantasy')).map(a=>a.id),['jp']);
  assert.deepEqual(anime(shows,filters('region=unknown')).map(a=>a.id),['east-asian','unmarked']);
  assert.deepEqual(anime(shows,filters('region=cn')).map(a=>a.id),['jp','cn']);
});

test('accepts exact year and stable earlier-years option; ignores invalid URL filters',()=>{
  const entries=[title('old',{year:'1977',category:'动作片'}),title('new',{year:'2024',category:'动作片'}),title('no-year',{year:''})];
  assert.deepEqual(cinema(entries,filters('year=older&topic=action')).map(a=>a.id),['old']);
  assert.deepEqual(cinema(entries,filters('year=unknown')).map(a=>a.id),['no-year']);
  assert.deepEqual(filters('year=20&region=bogus&topic=%20'),{region:'all',year:'all',topic:'all'});
});

test('public Cinema and Anime endpoints combine the three facets at the requested batch',async(t)=>{
  const {default: cinemaWorker}=await import('../server/worker.mjs');
  const {default: animeWorker}=await import('../../comic/server/worker.mjs');
  const makeList=(isAnime)=>[
    {vod_id:110,type_id:isAnime?41:26,type_name:isAnime?'日韩动漫':'剧情片',vod_name:'组合匹配',vod_year:'2024',vod_area:'美国',vod_class:'科幻 / 冒险'},
    {vod_id:111,type_id:isAnime?41:26,type_name:isAnime?'日韩动漫':'剧情片',vod_name:'地区不符',vod_year:'2024',vod_area:'日本',vod_class:'科幻'},
    {vod_id:112,type_id:isAnime?41:26,type_name:isAnime?'日韩动漫':'剧情片',vod_name:'年份不符',vod_year:'2023',vod_area:'美国',vod_class:'科幻'},
  ];
  const calls=[];
  t.mock.method(globalThis,'fetch',async(input,options)=>{
    const url=new URL(input);
    calls.push(url.searchParams.get('pg'));
    return Response.json({code:1,pagecount:4,list:makeList(options.headers['User-Agent'].includes('YukinoComic'))});
  });
  for(const [host,worker] of [['cinema',cinemaWorker],['comic',animeWorker]]){
    const params='q=facets-worker-test&source=bf&region=us&year=2024&topic=scifi&page=3';
    const response=await worker.fetch(new Request('https://'+host+'.yukino.bond/api/catalog?'+params),{},{});
    assert.equal(response.status,200);
    const result=await response.json();
    assert.deepEqual(result.data.map(v=>v.title),['组合匹配']);
    assert.equal(result.page,3);
    assert.equal(result.hasMore,true);
  }
  assert.deepEqual(calls,['3','3']);
});
