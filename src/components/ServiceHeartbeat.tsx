import { memo, useLayoutEffect, useRef } from "react";
import type { TimelineSample } from "@/lib/status-timeline";
import { createHeartbeatSweep, getHeartbeat } from "@/lib/status-heartbeat";
import "./ServiceHeartbeat.css";

const step=6, baseline=39;
const light = {fast:"#167658",fair:"#886706",slow:"#a54b12","very-slow":"#7750a7",error:"#b6384c",unknown:"#6a7785","no-latency":"#617481"} as const;
const dark = {fast:"#5fdfb7",fair:"#ffd66a",slow:"#ffae72","very-slow":"#c5a2ff",error:"#ff9aa6",unknown:"#abbacd","no-latency":"#abbacd"} as const;

export const ServiceHeartbeat = memo(function ServiceHeartbeat({ sample, source }: {
  sample: TimelineSample; source: string;
}) {
  const beat = getHeartbeat(sample);
  const latest = useRef(beat);
  const plot = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{ latest.current=beat; });
  useLayoutEffect(()=>{
    const canvas=plot.current;
    if(!canvas || !window.IntersectionObserver || !window.ResizeObserver) return;
    const ctx=canvas.getContext("2d");
    if(!ctx) return;
    let visible=false, frame=0, last=0, carry=0, width=0, height=0;
    let sweep=createHeartbeatSweep(1);

    function draw(){
      if(!ctx) return;
      ctx.clearRect(0,0,width,height);
      const palette=document.documentElement.classList.contains('dark') ? dark : light;
      const total=sweep.points.length;
      sweep.points.forEach((point,column)=>{
        if(!point) return;
        const age=(sweep.cursor+total-1-column)%total;
        ctx.globalAlpha=.9-.49*(age/total);
        ctx.fillStyle=palette[point.band];
        const mark=(x:number,offset:number)=>{
          ctx.beginPath();
          ctx.arc(x,baseline-offset*step,1.95,0,Math.PI*2);
          ctx.fill();
        };
        const prior=sweep.points[column-1];
        if(prior?.band===point.band && column!==sweep.cursor){
          const delta=point.offset-prior.offset;
          const count=Math.abs(delta);
          for(let i=1;i<count;i++) mark((column-1+i/count)*step+3,prior.offset+Math.sign(delta)*i);
        }
        mark(column*step+3,point.offset);
      });
      ctx.globalAlpha=1;
    }
    function tick(now:number){
      frame=0;
      if(!visible || document.hidden || width<step) return;
      const interval=3400*((latest.current.period??1.4)/1.4)/sweep.points.length;
      carry+=last ? Math.min(now-last,100) : 0;
      last=now;
      if(carry>=interval){
        for(let n=Math.floor(carry/interval);n>0;n--) sweep.write(latest.current);
        carry%=interval;
        draw();
      }
      frame=requestAnimationFrame(tick);
    }
    function sync(){
      if(frame) cancelAnimationFrame(frame);
      frame=0;last=0;carry=0;
      if(visible && !document.hidden && width>=step) frame=requestAnimationFrame(tick);
    }
    const size=new ResizeObserver(([entry])=>{
      const w=Math.floor(entry.contentRect.width), h=Math.floor(entry.contentRect.height);
      if(w===width && h===height) return;
      width=w;height=h;
      const scale=Math.min(2,window.devicePixelRatio||1);
      canvas.width=Math.floor(w*scale);canvas.height=Math.floor(h*scale);
      ctx.setTransform(scale,0,0,scale,0,0);
      sweep=createHeartbeatSweep(Math.max(1,Math.floor(w/step)));
      sync();
    });
    const view=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});
    size.observe(canvas);view.observe(canvas);
    document.addEventListener('visibilitychange',sync);
    return ()=>{
      if(frame) cancelAnimationFrame(frame);
      size.disconnect();view.disconnect();
      document.removeEventListener('visibilitychange',sync);
    };
  },[]);
  return <div className={`status-ecg status-ecg-${beat.band}`}>
    <div className="status-ecg-label" style={{justifyContent:"flex-end"}}><span>{source} · {beat.label}</span></div>
    <canvas ref={plot} className="status-ecg-plot" width="0" height="0" aria-hidden="true" />
  </div>;
});
