import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { io, Socket } from "socket.io-client";
import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff, Video, VideoOff } from "lucide-react";
import { Button } from "@evoapi/design-system/button";
import { apiGlobal } from "@/lib/queries/api";
import { toast } from "react-toastify";
import { createPortal } from "react-dom";
import { Outlet, useLocation } from "react-router-dom";
import { getProvider, getToken, TOKEN_ID } from "@/lib/queries/token";
import { useManagerAccount } from "@/lib/queries/saas";

const WIDTH=320, HEIGHT=240, FPS=10, RATE=16000, SAMPLES=960;
type Call = {id:string; instanceName:string; createdAt:number; jid:string; callerName?:string; video:boolean; state:string; direction:string; answerable?:boolean; token?:string; activeAt?:number};
type Status = {instanceName:string;enabled:boolean;voice:boolean;video:boolean;incoming:boolean;outgoing:boolean;ready:boolean;calls:Call[]};
const routeFor = (instanceName:string) => "/cloudbr-calls/"+encodeURIComponent(instanceName);
type Media = {stream:MediaStream; context:AudioContext; socket?:Socket; processor?:ScriptProcessorNode;
  timer?:ReturnType<typeof setInterval>; source?:MediaStreamAudioSourceNode; video?:HTMLVideoElement; nextAt:number;
  scheduled:Set<AudioBufferSourceNode>; muted:boolean; camera:boolean};
const labels:Record<string,string>={incoming:"Chamada recebida",offering:"Chamando…",ringing:"Chamando…",
  connecting:"Conectando…",active:"Em chamada",ended:"Chamada encerrada",failed:"Falha na chamada"};

// Low-resolution YUV420 for the optional server's H.264 encoder.
function yuvFrame(rgba:Uint8ClampedArray) {
  const pixels=WIDTH*HEIGHT, out=new Uint8Array(pixels*3/2);
  const clamp=(n:number)=>Math.max(0,Math.min(255,Math.round(n)));
  for(let y=0;y<HEIGHT;y+=2)for(let x=0;x<WIDTH;x+=2){
    let r=0,g=0,b=0;
    for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
      const i=(y+dy)*WIDTH+x+dx,j=i*4, rr=rgba[j],gg=rgba[j+1],bb=rgba[j+2];
      out[i]=clamp(16+.257*rr+.504*gg+.098*bb);r+=rr;g+=gg;b+=bb;
    }
    const i=(y/2)*WIDTH/2+x/2;
    out[pixels+i]=clamp(128+(-.148*r-.291*g+.439*b)/4);
    out[pixels+pixels/4+i]=clamp(128+(.439*r-.368*g-.071*b)/4);
  }return out;
}

function useGlobalCloudbrCalls(scope:string) {
  const [call,setCall]=useState<Call|null>(null);
  const [busy,setBusy]=useState(false);
  const [muted,setMuted]=useState(false);
  const [camera,setCamera]=useState(true);
  const [elapsed,setElapsed]=useState(0);
  const media=useRef<Media|null>(null);
  const live=useRef<Call|null>(null);
  const pending=useRef(false);
  const generation=useRef(0);
  const remoteCanvas=useRef<HTMLCanvasElement>(null);
  const localPreview=useRef<HTMLVideoElement>(null);
  const status=useQuery<{instances:Status[]}>({queryKey:["cloudbr-calls-global",scope],
    queryFn:async()=>(await apiGlobal.get("/cloudbr-calls")).data,
    retry:false,refetchInterval:q=>q.state.data?.instances?.some(i=>i.enabled)?1000:5000,refetchIntervalInBackground:true,
    refetchOnWindowFocus:true,
    gcTime:0});
  const ringing=(status.data?.instances||[]).flatMap(i=>i.calls).filter(c=>c.state==="incoming").sort((a,b)=>a.createdAt-b.createdAt);
  const incoming=ringing[0];
  const display=call||incoming;

  function cleanup() {
    const m=media.current;media.current=null;
    if(!m)return;
    if(m.timer)clearInterval(m.timer);
    m.processor?.disconnect();m.source?.disconnect();
    m.scheduled.forEach(s=>{try{s.stop();}catch{/* ended */}});
    m.stream.getTracks().forEach(t=>t.stop());
    m.video?.pause();if(m.video)m.video.srcObject=null;
    m.socket?.disconnect();
    void m.context.close().catch(()=>undefined);
  }
  function terminate(notify=false) {
    const old=live.current;live.current=null;generation.current++;
    if(notify&&old){media.current?.socket?.emit("hangup");void apiGlobal.post(routeFor(old.instanceName)+"/"+old.id+"/end").catch(()=>undefined);}
    cleanup();setCall(null);setBusy(false);pending.current=false;
    void status.refetch();
  }
  useEffect(()=>()=>{generation.current++;const old=live.current;live.current=null;
    if(old){media.current?.socket?.emit("hangup");void apiGlobal.post(routeFor(old.instanceName)+"/"+old.id+"/end").catch(()=>undefined);}cleanup();},[]);
  useEffect(()=>{
    if(!call?.activeAt)return;
    const update=()=>setElapsed(Math.max(0,Math.floor((Date.now()-call.activeAt!)/1000)));
    update();const timer=setInterval(update,1000);return()=>clearInterval(timer);
  },[call?.activeAt]);
  useEffect(()=>{
    if(call?.video&&localPreview.current&&media.current){localPreview.current.srcObject=media.current.stream;
      void localPreview.current.play().catch(()=>undefined);}
  },[call?.id,call?.video]);

  function attach(m:Media,next:Call,baseURL?:string) {
    if(!next.token)throw new Error("Autorização de mídia ausente");
    const origin=new URL(baseURL||window.location.origin,window.location.origin).origin;
    const socket=io(origin,{path:"/cloudbr-call-media",transports:["websocket"],auth:{token:next.token},reconnection:false,forceNew:true});
    m.socket=socket;
    socket.on("state",(updated:Call)=>{
      if(live.current?.id!==updated.id)return;
      if(updated.state==="ended"||updated.state==="failed"){
        toast.info(labels[updated.state]);terminate();return;
      }
      live.current=updated;setCall(updated);
    });
    socket.on("connect_error",()=>{if(live.current?.id===next.id){toast.error("Não foi possível conectar a mídia.");terminate(true);}});
    socket.on("disconnect",()=>{if(live.current?.id===next.id){toast.info("Ligação desconectada.");terminate();}});
    socket.on("audio",(data:ArrayBuffer)=>{
      if(media.current!==m||m.context.state==="closed")return;
      const bytes=new Int16Array(data);if(!bytes.length||bytes.length>16000)return;
      const audio=m.context.createBuffer(1,bytes.length,RATE);
      const samples=audio.getChannelData(0);for(let i=0;i<bytes.length;i++)samples[i]=bytes[i]/32768;
      const now=m.context.currentTime;
      if(m.nextAt>now+.35)return;
      const start=Math.max(now+.025,m.nextAt);
      const source=m.context.createBufferSource();source.buffer=audio;source.connect(m.context.destination);
      m.scheduled.add(source);source.onended=()=>m.scheduled.delete(source);source.start(start);m.nextAt=start+audio.duration;
    });
    socket.on("video",(data:ArrayBuffer)=>{
      if(media.current!==m||data.byteLength!==WIDTH*HEIGHT*4)return;
      const ctx=remoteCanvas.current?.getContext("2d");if(ctx)ctx.putImageData(new ImageData(new Uint8ClampedArray(data),WIDTH,HEIGHT),0,0);
    });
    // Browser input is resampled without transmitting encoded microphone data to any third party.
    const source=m.context.createMediaStreamSource(m.stream);
    const processor=m.context.createScriptProcessor(4096,1,1);
    m.source=source;m.processor=processor;
    const silent=m.context.createGain();silent.gain.value=0;
    source.connect(processor);processor.connect(silent);silent.connect(m.context.destination);
    const ratio=m.context.sampleRate/RATE;let pos=0;let frame=new Int16Array(SAMPLES);let count=0;
    processor.onaudioprocess=e=>{
      if(media.current!==m||!socket.connected)return;
      const input=e.inputBuffer.getChannelData(0);
      for(;pos<input.length;pos+=ratio){
        const value=m.muted?0:input[Math.floor(pos)];
        frame[count++]=Math.max(-32768,Math.min(32767,Math.round(value*32767)));
        if(count===SAMPLES){socket.volatile.emit("media","audio",frame.buffer);frame=new Int16Array(SAMPLES);count=0;}
      }pos-=input.length;
    };
    if(next.video){
      const video=document.createElement("video");video.muted=true;video.playsInline=true;video.autoplay=true;
      video.srcObject=m.stream;m.video=video;void video.play().catch(()=>undefined);
      const canvas=document.createElement("canvas");canvas.width=WIDTH;canvas.height=HEIGHT;
      const ctx=canvas.getContext("2d",{willReadFrequently:true});
      m.timer=setInterval(()=>{
        if(!ctx||!socket.connected||!m.camera||video.readyState<2)return;
        // Preserve camera aspect ratio; letterbox instead of distorting people.
        const scale=Math.min(WIDTH/video.videoWidth,HEIGHT/video.videoHeight);
        const w=video.videoWidth*scale,h=video.videoHeight*scale;
        ctx.fillStyle="#000";ctx.fillRect(0,0,WIDTH,HEIGHT);ctx.drawImage(video,(WIDTH-w)/2,(HEIGHT-h)/2,w,h);
        socket.volatile.emit("media","video",yuvFrame(ctx.getImageData(0,0,WIDTH,HEIGHT).data).buffer);
      },1000/FPS);
    }
  }
  async function begin(instanceName:string,video:boolean,jid?:string,offer?:Call) {
    const route=routeFor(instanceName);
    if(pending.current||live.current||!instanceName||(!offer&&!jid)||offer?.answerable===false)return;
    if(!navigator.mediaDevices?.getUserMedia){toast.error("Use HTTPS e permita acesso ao microfone e câmera.");return;}
    pending.current=true;setBusy(true);const attempt=++generation.current;
    let stream:MediaStream|undefined;let context:AudioContext|undefined;
    try{
      context=new AudioContext();await context.resume();
      stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},
        video:video?{width:{ideal:WIDTH},height:{ideal:HEIGHT},frameRate:{ideal:FPS}}:false});
      if(attempt!==generation.current){stream.getTracks().forEach(t=>t.stop());void context.close();return;}
      const m:Media={stream,context,nextAt:0,scheduled:new Set(),muted:false,camera:true};media.current=m;
      const response=offer?await apiGlobal.post<Call>(route+"/"+offer.id+"/accept"):await apiGlobal.post<Call>(route+"/start",{remoteJid:jid,video});
      const next=response.data;
      if(attempt!==generation.current){void apiGlobal.post(route+"/"+next.id+"/end").catch(()=>undefined);return;}
      live.current=next;setCall(next);setMuted(false);setCamera(true);setElapsed(0);
      attach(m,next,response.config.baseURL);
    }catch(error){
      if(attempt===generation.current){
        if(stream&&!media.current)stream.getTracks().forEach(t=>t.stop());
        if(context&&!media.current)void context.close().catch(()=>undefined);
        toast.error(offer?"Não foi possível atender a ligação. Verifique se ela ainda está tocando e se a mídia está permitida.":"Não foi possível iniciar a ligação. Verifique o acesso à mídia e a conexão.");
        terminate(true);
      }
    }finally{if(attempt===generation.current){pending.current=false;setBusy(false);}}
  }
  function controls(instanceName?:string,jid?:string) {
  const instance=status.data?.instances?.find(i=>i.instanceName===instanceName);
  const direct=!!instanceName&&!!jid&&/^\d{8,20}@(s\.whatsapp\.net|lid)$/.test(jid);
  return instance?.enabled&&instance.outgoing&&direct?<div className="flex shrink-0 items-center gap-0.5">
    {instance.voice&&<Button type="button" size="icon" variant="ghost" disabled={!instance.ready||busy||!!call} aria-label="Ligar por voz" title={instance.ready?"Ligar por voz":"Telefonia indisponível"} onClick={()=>void begin(instanceName!,false,jid)}><Phone className="h-4 w-4"/></Button>}
    {instance.video&&<Button type="button" size="icon" variant="ghost" disabled={!instance.ready||busy||!!call} aria-label="Ligar por vídeo" title={instance.ready?"Ligar por vídeo":"Telefonia indisponível"} onClick={()=>void begin(instanceName!,true,jid)}><Video className="h-4 w-4"/></Button>}
  </div>:null;
  }
  const panel=display?<section role="dialog" aria-label="Ligação WhatsApp" aria-live="polite" style={{zIndex:2147483647,bottom:"max(1rem,env(safe-area-inset-bottom))"}} className="fixed pointer-events-auto left-3 right-3 sm:left-auto sm:right-5 sm:w-96 rounded-2xl border bg-card text-card-foreground shadow-2xl p-4 space-y-3">
    <div className="flex items-center gap-3"><div className="rounded-full bg-primary/10 text-primary p-3">{display.video?<Video/>:<PhoneIncoming/>}</div><div className="min-w-0"><strong>{labels[display.state]||display.state}</strong><p className="text-sm text-muted-foreground truncate">{display.callerName ? display.callerName+" · " : ""}{display.jid.split("@")[0]} · {display.instanceName} · {display.video?"Vídeo":"Voz"}{display.activeAt?" · "+Math.floor(elapsed/60)+":"+String(elapsed%60).padStart(2,"0"):""}</p></div></div>
    {call?.video&&<div className="relative aspect-[4/3] bg-black rounded-lg overflow-hidden"><canvas ref={remoteCanvas} width={WIDTH} height={HEIGHT} className="w-full h-full object-contain" aria-label="Vídeo remoto"/><video ref={localPreview} autoPlay muted playsInline className="absolute right-2 bottom-2 w-24 rounded border border-white/30" aria-label="Sua câmera"/></div>}
    {display.state==="incoming"&&!call&&display.answerable===false&&<p role="status" className="text-sm text-muted-foreground">{Date.now()-display.createdAt>5000?"O WhatsApp notificou a chamada, mas o motor de telefonia ainda não liberou o atendimento.":"Preparando atendimento…"}</p>}
    {display.state==="incoming"&&!call?<div className="flex gap-2">
      <Button className="flex-1" disabled={busy||display.answerable===false} onClick={()=>void begin(display.instanceName,display.video,undefined,display)}><Phone className="mr-2 h-4 w-4"/>Abrir conversa e atender</Button>
      <Button variant="outline" className="text-destructive border-destructive/40" disabled={busy} onClick={()=>void apiGlobal.post(routeFor(display.instanceName)+"/"+display.id+"/end").then(()=>status.refetch()).catch(()=>toast.error("Chamada indisponível"))}><PhoneOff className="mr-2 h-4 w-4"/>Recusar</Button>
    </div>:<div className="flex gap-2 justify-center">
      <Button size="icon" variant="outline" aria-label={muted?"Ativar microfone":"Silenciar microfone"} onClick={()=>{const m=media.current;if(!m)return;m.muted=!m.muted;m.stream.getAudioTracks().forEach(t=>t.enabled=!m.muted);m.socket?.emit("mute",m.muted);setMuted(m.muted)}}>{muted?<MicOff/>:<Mic/>}</Button>
      {call?.video&&<Button size="icon" variant="outline" aria-label={camera?"Desligar câmera":"Ligar câmera"} onClick={()=>{const m=media.current;if(!m)return;m.camera=!m.camera;m.stream.getVideoTracks().forEach(t=>t.enabled=m.camera);m.socket?.emit("camera",m.camera);setCamera(m.camera)}}>{camera?<Video/>:<VideoOff/>}</Button>}
      <Button variant="outline" className="text-destructive border-destructive/40" onClick={()=>terminate(true)}><PhoneOff className="mr-2 h-4 w-4"/>Desligar</Button>
    </div>}
    {ringing.filter(c=>c.id!==display.id).length>0&&<div className="text-sm border-t pt-2 space-y-2">
      {ringing.filter(c=>c.id!==display.id).map(c=><div key={c.id} className="flex items-center gap-2"><span className="flex-1 truncate">Outra chamada: {c.jid.split("@")[0]} · {c.instanceName}</span><Button size="sm" variant="outline" disabled={busy} onClick={()=>void apiGlobal.post(routeFor(c.instanceName)+"/"+c.id+"/end").then(()=>status.refetch()).catch(()=>toast.error("Chamada indisponível"))}>Recusar</Button></div>)}
    </div>}
  </section>:null;
  return {controls,panel};
}

const CallContext = createContext<ReturnType<typeof useGlobalCloudbrCalls>["controls"] | null>(null);
function CallProvider({scope}:{scope:string}) {
  const {controls,panel}=useGlobalCloudbrCalls(scope);
  return <CallContext.Provider value={controls}><Outlet/>{panel&&createPortal(panel,document.body)}</CallContext.Provider>;
}
export function useCloudbrCalls(instanceName?:string,jid?:string) {
  const controls=useContext(CallContext);
  return {controls:controls?.(instanceName,jid)||null};
}
export function CloudbrCallBoundary() {
  const {pathname}=useLocation();
  const apiUrl=getToken(TOKEN_ID.API_URL);
  const company=localStorage.getItem("managerSaas")==="company";
  const {data:account,isError}=useManagerAccount();
  const privatePage=pathname==="/"||/^\/manager\/?$/.test(pathname)||/^\/manager\/(?:companies(?:\/|$)|instance\/)/.test(pathname);
  const authenticated=company?!!account&&!isError:!!getToken(TOKEN_ID.TOKEN)&&!!getToken(TOKEN_ID.VERSION);
  if(!privatePage||!apiUrl||getProvider()!=="api"||!authenticated)return <Outlet/>;
  const scope=apiUrl+"|"+(company?account?.companyId+"|"+account?.id:"global");
  return <CallProvider key={scope} scope={scope}/>;
}
