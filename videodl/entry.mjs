import {DurableObject} from 'cloudflare:workers';
import worker from './worker.mjs';
import {QueueCore} from './bridge.mjs';
export class VideoQueue extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.core=new QueueCore(ctx.storage);}
  fetch(req){return this.core.fetch(req);}
}
export default worker;
