import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { PassThrough, Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import { Server, type Socket } from 'socket.io';
import { AUDIO_BYTES, CALL_FPS, CALL_HEIGHT, CALL_WIDTH, callsEnabled, canAccessCall, isDirectCallJid, incomingCallJids, validMedia } from './cloudbr-call.logic';

// Optional, isolated runtime: never replace the legacy patched Baileys dependency.
const runtimeRequire = createRequire('/opt/cloudbr-voip/package.json');
let runtime: Promise<{ baileys: any; voip: any }> | undefined;
const socketRuntimes = new WeakMap<object, any>();
export function registerCloudbrSocketRuntime(socket: object, baileys: any) {
  socketRuntimes.set(socket, baileys);
}
export function cloudbrSocketRuntime(socket: object) {
  return socketRuntimes.get(socket);
}
export function loadCallRuntime(instance: string) {
  if (!callsEnabled(instance, process.env.CLOUDBR_VOIP_INSTANCES)) return null;
  if (!runtime) {
    runtime = Promise.resolve().then(() => Promise.all([
      import(pathToFileURL(runtimeRequire.resolve('baileys')).href),
      import(pathToFileURL(runtimeRequire.resolve('baileys-voip')).href),
      import(pathToFileURL(runtimeRequire.resolve('node-datachannel')).href),
    ])).then(([baileys, voip]) => {
      if (typeof baileys.default !== 'function' || typeof baileys.generateWAMessageFromContent !== 'function' || typeof voip.createCallManager !== 'function')
        throw new Error('Runtime VoIP incompatível');
      return { baileys, voip };
    });
    runtime.catch(() => { runtime = undefined; });
  }
  return runtime;
}

type State = 'incoming' | 'offering' | 'ringing' | 'connecting' | 'active' | 'ended' | 'failed';
type Entry = {
  id: string; instance: string; jid: string; video: boolean; state: State; owner: string | null;
  direction: 'incoming' | 'outgoing'; createdAt: number; endedAt?: number; activeAt?: number;
  aliases?: string[]; callerName?: string; remoteId?: string; offer?: any; call?: any; token?: string; tokenExpires?: number;
  socket?: Socket; dispose?: () => void; timer?: NodeJS.Timeout;
};
type Engine = { manager: any; voip: any; ready: boolean };
const engines = new Map<string, Engine>();
const calls = new Map<string, Entry>();
const terminal = (c: Entry) => c.state === 'ended' || c.state === 'failed';
const view = (c: Entry) => ({ id: c.id, instanceName: c.instance, jid: c.jid, callerName: c.callerName, video: c.video, direction: c.direction, state: c.state,
  createdAt: c.createdAt, activeAt: c.activeAt, endedAt: c.endedAt });
const activeCalls = (instance: string) => [...calls.values()].filter(c => c.instance === instance && !terminal(c));
function notify(c: Entry) { c.socket?.emit('state', view(c)); }
function finish(c: Entry, failed = false) {
  if (terminal(c)) return;
  c.state = failed ? 'failed' : 'ended'; c.endedAt = Date.now(); c.token = undefined;
  clearTimeout(c.timer); notify(c);
  c.dispose?.(); c.dispose = undefined;
  c.socket?.disconnect(true); c.socket = undefined;
  const timer = setTimeout(() => calls.delete(c.id), 10 * 60_000); timer.unref();
}
function stop(c: Entry, failed = false) {
  const call = c.call; const offer = c.offer;
  finish(c, failed);
  if (call) void Promise.resolve(call.hangup()).catch(() => undefined);
  else if (offer) void Promise.resolve(offer.reject()).catch(() => undefined);
}
function timeout(c: Entry, ms: number) {
  clearTimeout(c.timer); c.timer = setTimeout(() => stop(c, true), ms); c.timer.unref();
}
export function attachCloudbrCalls(instance: string, socket: any, voip: any) {
  const previous = engines.get(instance);
  if (previous) { void Promise.resolve(previous.manager.destroy()).catch(() => undefined); activeCalls(instance).forEach(c => finish(c)); }
  const manager = voip.createCallManager(socket);
  const engine = { manager, voip, ready: false }; engines.set(instance, engine);
  socket.ev.on('connection.update', ({ connection }: {connection?: string}) => {
    if (engines.get(instance) !== engine) return;
    if (connection === 'open') engine.ready = true;
    if (connection === 'close') {
      engines.delete(instance); activeCalls(instance).forEach(c => finish(c)); void Promise.resolve(manager.destroy()).catch(() => undefined);
    }
  });
  manager.on('error', () => { /* Per-call failures are reported through state changes. */ });
  manager.on('incoming', (offer: any) => {
    if (engines.get(instance) !== engine || offer.isGroup) return;
    const aliases = incomingCallJids(offer);
    const jid = aliases[0];
    if (!jid || activeCalls(instance).some(c => c.remoteId === offer.id)) return;
    // Bound pending offers; do not reject on the user's other devices automatically.
    if (activeCalls(instance).length >= 8) return;
    const c: Entry = { id: randomUUID(), instance, jid, aliases, callerName: typeof offer.name === 'string' ? offer.name.slice(0, 100) : undefined, video: !!offer.isVideo, direction: 'incoming',
      state: 'incoming', owner: null, createdAt: Date.now(), remoteId: offer.id, offer };
    calls.set(c.id, c);
    c.timer = setTimeout(() => finish(c), 60_000); c.timer.unref();
  });
  const endOffer = (id: string) => {
    const entry = activeCalls(instance).find(c => c.remoteId === id && !c.call && c.direction === 'incoming');
    if (entry) finish(entry);
  };
  manager.on('missed', endOffer); manager.on('endedElsewhere', endOffer);
}
export function cloudbrCallStatus(instance: string, actor: string) {
  return { enabled: callsEnabled(instance, process.env.CLOUDBR_VOIP_INSTANCES),
    ready: engines.get(instance)?.ready === true,
    calls: activeCalls(instance).filter(c => canAccessCall(c.owner, actor)).map(view) };
}
function reserve(c: Entry, actor: string) {
  c.owner = actor; c.token = randomBytes(32).toString('hex'); c.tokenExpires = Date.now() + 30_000;
  timeout(c, 30_000);
  return { ...view(c), token: c.token };
}
function engineFor(instance: string) {
  const engine = engines.get(instance);
  if (!engine?.ready) throw new Error('Telefonia indisponível nesta instância');
  return engine;
}
function bind(c: Entry, call: any, engine: Engine) {
  if (terminal(c)) { void Promise.resolve(call.hangup()).catch(() => undefined); return; }
  c.call = call; c.offer = undefined;
  const state = () => {
    const status = call.status;
    if (status === engine.voip.CallStatus.Ended) { finish(c, call.state?.endReason?.by === 'media'); return; }
    if (status === engine.voip.CallStatus.Active) { c.state = 'active'; c.activeAt ||= Date.now(); if (c.socket) clearTimeout(c.timer); }
    else if (status === engine.voip.CallStatus.Ringing) c.state = 'ringing';
    else if (status === engine.voip.CallStatus.Connecting) c.state = 'connecting';
    else c.state = 'offering';
    notify(c);
  };
  call.on('stateChange', state); call.on('error', () => stop(c, true)); state();
}
export async function placeCloudbrCall(instance: string, actor: string, jid: string, video: boolean) {
  const engine = engineFor(instance);
  if ([...calls.values()].some(c => c.instance === instance && c.direction === 'outgoing' && Date.now() - c.createdAt < 3000)) throw new Error('Aguarde antes de discar novamente');
  if (!isDirectCallJid(jid)) throw new Error('Contato inválido');
  if (activeCalls(instance).some(c => c.owner !== null)) throw new Error('Já existe uma chamada em atendimento nesta instância');
  const c: Entry = { id: randomUUID(), instance, jid, video, direction: 'outgoing', state: 'offering', owner: actor, createdAt: Date.now() };
  calls.set(c.id,c); timeout(c, 60_000);
  try { bind(c, await engine.manager.place(jid,{video,fps:CALL_FPS}), engine); if (terminal(c)) throw new Error('Chamada encerrada'); return reserve(c,actor); }
  catch (error) { stop(c,true); throw error; }
}
export async function acceptCloudbrCall(instance: string, actor: string, id: string, authorize?: () => Promise<void>) {
  const engine = engineFor(instance); const c = calls.get(id);
  if (!c || c.instance !== instance || c.state !== 'incoming' || c.owner !== null) throw new Error('Chamada não está mais disponível');
  if (activeCalls(instance).some(other => other.owner !== null)) throw new Error('Já existe uma chamada em atendimento nesta instância');
  c.owner = actor; c.state = 'connecting';
  try { await authorize?.(); }
  catch (error) { if (!terminal(c)) { c.owner = null; c.state = 'incoming'; } throw error; }
  if (terminal(c)) throw new Error('Chamada encerrada');
  timeout(c,60_000);
  try { bind(c,await c.offer.accept({video:c.video,fps:CALL_FPS}),engine); if (terminal(c)) throw new Error('Chamada encerrada'); return reserve(c,actor); }
  catch (error) { stop(c,true); throw error; }
}
export function endCloudbrCall(instance: string, actor: string, id: string) {
  const c = calls.get(id);
  if (!c || c.instance !== instance || terminal(c) || !canAccessCall(c.owner, actor)) return false;
  stop(c); return true;
}
export function cloudbrCallJids(instance: string, id: string) {
  const c = calls.get(id); return c?.instance === instance && !terminal(c) ? c.aliases || [c.jid] : [];
}

// Live media is transient, bounded and attached only to the single-use claim token.
function connectMedia(c: Entry, socket: Socket, engine: Engine) {
  const call = c.call; if (!call) throw new Error('Chamada indisponível');
  const voip = engine.voip;
  const audioIn = new PassThrough({highWaterMark: AUDIO_BYTES * 5});
  const audio = voip.createAudioPlayer();
  let audioOut: Readable | undefined;
  let videoIn: PassThrough | undefined;
  let videoOut: Readable | undefined;
  let videoPlayer: any;
  let decoder: ChildProcessWithoutNullStreams | undefined;
  c.dispose = () => { audio.stop(); audioIn.destroy(); audioOut?.destroy(); videoPlayer?.stop(); videoIn?.destroy(); videoOut?.destroy(); decoder?.kill(); };
  call.subscribe(audio);
  audio.play(voip.createAudioResource(audioIn,{inputType:voip.StreamType.Raw}));
  audioOut = call.receiver.subscribe();
  audioOut!.on('data', (data: Buffer) => { socket.volatile.emit('audio',data); });
  audioOut!.on('error', () => stop(c,true));
  if (c.video) {
    videoIn = new PassThrough({highWaterMark: CALL_WIDTH * CALL_HEIGHT * 3});
    videoPlayer = voip.createVideoPlayer(); call.subscribe(videoPlayer);
    videoPlayer.play(voip.createVideoResource(videoIn,{width:CALL_WIDTH,height:CALL_HEIGHT,fps:CALL_FPS,inputType:voip.VideoStreamType.Raw,bitrate:300000}));
    decoder = spawn('ffmpeg',['-hide_banner','-loglevel','error','-flags','low_delay','-f','h264','-probesize','32768','-analyzeduration','0','-i','pipe:0',
      '-an','-vf',`scale=${CALL_WIDTH}:${CALL_HEIGHT}:force_original_aspect_ratio=decrease,pad=${CALL_WIDTH}:${CALL_HEIGHT}:(ow-iw)/2:(oh-ih)/2`,
      '-f','rawvideo','-pix_fmt','rgba','pipe:1']);
    decoder.stderr.resume(); decoder.stdin.on('error',() => undefined);
    decoder.on('error',() => stop(c,true));
    decoder.on('exit',() => { if (!terminal(c)) stop(c,true); });
    videoOut = call.receiver.video(); videoOut.on('error',()=>stop(c,true)); videoOut.pipe(decoder.stdin);
    const size = CALL_WIDTH*CALL_HEIGHT*4; let pending = Buffer.alloc(0);
    decoder.stdout.on('data',(chunk:Buffer) => {
      pending = Buffer.concat([pending,chunk]);
      while(pending.length >= size) { socket.volatile.emit('video',pending.subarray(0,size)); pending = pending.subarray(size); }
    });
  }
  let second = Date.now(), audioCount = 0, videoCount = 0;
  socket.on('media',(kind:string,data:unknown) => {
    if (c.state !== 'active' || !Buffer.isBuffer(data) || !validMedia(kind,data.byteLength,c.video)) return;
    if (Date.now()-second >= 1000) { second=Date.now(); audioCount=0;videoCount=0; }
    if(kind==='audio' && ++audioCount<=25 && !audioIn.writableNeedDrain) audioIn.write(data);
    if(kind==='video' && ++videoCount<=15 && videoIn && !videoIn.writableNeedDrain) videoIn.write(data);
  });
  socket.on('mute',(muted:unknown)=>{ if(typeof muted==='boolean') void Promise.resolve(call.setMuted(muted)).catch(()=>undefined); });
  socket.on('camera',(enabled:unknown)=>{ if(c.video && typeof enabled==='boolean') void Promise.resolve(enabled?call.resumeVideo({fps:CALL_FPS}):call.stopVideo()).catch(()=>undefined); });
  socket.on('hangup',()=>stop(c)); socket.on('disconnect',()=>stop(c));
}
export function initCloudbrCallMedia(server: HttpServer | HttpsServer) {
  if (!process.env.CLOUDBR_VOIP_INSTANCES?.trim()) return;
  const io = new Server(server, {path:'/cloudbr-call-media', transports:['websocket'], maxHttpBufferSize: 400_000, serveClient:false, destroyUpgrade:false});
  io.use((socket,next)=>{
    const token = socket.handshake.auth?.token;
    const c = typeof token==='string' && token.length===64 ? [...calls.values()].find(x=>x.token===token && (x.tokenExpires||0)>Date.now() && !terminal(x)) : undefined;
    if (!c || c.socket) return next(new Error('Chamada inválida ou expirada'));
    c.token=undefined; c.socket=socket; socket.data.callId=c.id; next();
  });
  io.on('connection',socket=>{
    const c=calls.get(socket.data.callId);
    if(!c || terminal(c)) {socket.disconnect(true);return;}
    try { connectMedia(c,socket,engineFor(c.instance)); timeout(c,60_000); if(c.state==='active') clearTimeout(c.timer); notify(c); }
    catch {stop(c,true);}
  });
}
