export function shellTheme(request:Request,date?:Date):Response|null;
export function shellAccount(request:Request,get?:typeof fetch):Promise<Response|null>;
export function localeRequest(request:Request):{request?:Request;response?:Response;language?:string|null};
export function localeResponse(response:Response,request:Request,language?:string|null):Response;
export function localizedWorker<T extends {fetch:(request:Request,env:any,ctx:any)=>any}>(worker:T):T;
