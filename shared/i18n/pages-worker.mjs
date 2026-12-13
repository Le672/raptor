import {localizedWorker} from './worker.mjs';
export default localizedWorker({async fetch(request,env){
  let response=await env.ASSETS.fetch(request);
  if(response.status===404&&['GET','HEAD'].includes(request.method)&&!new URL(request.url).pathname.split('/').at(-1).includes('.'))response=await env.ASSETS.fetch(new Request(new URL('/',request.url),request));
  return response;
}});
