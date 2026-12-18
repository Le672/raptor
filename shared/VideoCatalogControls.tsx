import type {CatalogFacets,VideoFacetOption} from './video-catalog-facets.mjs';
import {videoRegions,videoTopics,videoYears} from './video-catalog-facets.mjs';
import './video-catalog-controls.css';

type Field = keyof CatalogFacets;
type Props = {
  category:string;
  categoryOptions:string[][];
  facets:CatalogFacets;
  sort:string;
  kindLabel:string;
  titleLabel:string;
  active:boolean;
  onChange:(key:Field|'category',value:string)=>void;
  onSort:(value:string)=>void;
  onClear:()=>void;
};
const fields: Array<[Field,string,VideoFacetOption[]]>=[['region','地区',videoRegions],['year','年份',videoYears()],['topic','题材',videoTopics]];

export function VideoCatalogControls({category,categoryOptions,facets,sort,kindLabel,titleLabel,active,onChange,onSort,onClear}:Props){
  return <section className="video-catalog-controls" aria-label={kindLabel+'筛选'}>
    <div className="video-catalog-types" role="group" aria-label={kindLabel+'分类'}>
      {categoryOptions.map(([id,label])=><button type="button" key={id} aria-pressed={category===id} onClick={()=>onChange('category',id)}>{label}</button>)}
    </div>
    <div className="video-catalog-fields">
      {fields.map(([key,label,options])=><label key={key}><span>{label}</span><select value={facets[key]} onChange={e=>onChange(key,e.target.value)}>
        <option value="all">全部{label}</option>{options.map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>)}
      <label><span>排序</span><select value={sort} onChange={e=>onSort(e.target.value)}>
        <option value="updated">最近更新</option><option value="year">年份由新到旧</option><option value="title">{titleLabel}排序</option>
      </select></label>
    </div>
    {active&&<button type="button" className="video-catalog-clear" onClick={onClear}>清除筛选</button>}
  </section>;
}
