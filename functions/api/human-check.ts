import {publicHumanConfig,type TurnstileEnv} from "../../shared/turnstile/server.mjs";
export function onRequestGet({env}:{env:TurnstileEnv}) {
  return Response.json(publicHumanConfig(env,"portal_login"),{headers:{
    "Cache-Control":"no-store","Access-Control-Allow-Origin":"*","X-Content-Type-Options":"nosniff",
  }});
}
