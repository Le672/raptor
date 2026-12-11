export interface TurnstileEnv { TURNSTILE_MODE?: string; TURNSTILE_SITE_KEY?: string; TURNSTILE_SECRET_KEY?: string }
export function publicHumanConfig(env:TurnstileEnv, action:string): {action:string; enabled:boolean; required:boolean; siteKey?:string};
export function checkHuman(env:TurnstileEnv,options:{action:string; hostname:(host:string)=>boolean; token:unknown},fetcher?:typeof fetch):Promise<{status:number;error:string}|null>;
export function loginHost(hostname:string):boolean;
