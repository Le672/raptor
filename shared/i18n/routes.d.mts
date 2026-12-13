export type PageLanguage='original'|'zh'|'en'|'ja';
export const localeSegments: Readonly<Record<string,string>>;
export function splitLocalePath(pathname:string):{language:PageLanguage|null;base:string;pathname:string};
export function isPagePath(pathname:string):boolean;
export function localePath(pathname:string,language:string):string;
export function languageCookie(cookie?:string):PageLanguage;
export function localizedHref(input:string,language:string,base?:string):string;
export function browserLocaleBase():string;
