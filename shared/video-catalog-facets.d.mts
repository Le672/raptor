export type CatalogFacets={region:string;year:string;topic:string};
export type VideoFacetOption=[id:string,label:string];
export const videoRegions:VideoFacetOption[];
export const videoTopics:VideoFacetOption[];
export const firstCatalogYear:number;
export function videoYears(today?:Date):VideoFacetOption[];
export function catalogFacets(params:URLSearchParams):CatalogFacets;
export function hasCatalogFacets(facets:CatalogFacets):boolean;
