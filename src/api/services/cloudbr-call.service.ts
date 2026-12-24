import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import { createRequire } from 'node:module';
import { PassThrough, Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

import { Server, type Socket } from 'socket.io';

import {
  AUDIO_BYTES,
  CALL_FPS,
  CALL_HEIGHT,
  CALL_WIDTH,
  callsEnabled,
  canAccessCall,
  incomingCallJids,
  isDirectCallJid,
  permitsVoip,
  rawCallSignal,
  unrestrictedVoip,
  validMedia,
  type VoipPolicy,
} from './cloudbr-call.logic';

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
export function loadCallRuntime(
  instance: string,
  enabled = callsEnabled(instance, process.env.CLOUDBR_VOIP_INSTANCES),
) {
  if (!enabled) return null;
  if (!runtime) {
    runtime = Promise.resolve()
      .then(() =>
        Promise.all([
          import(pathToFileURL(runtimeRequire.resolve('baileys')).href),
          import(pathToFileURL(runtimeRequire.resolve('baileys-voip')).href),
          import(pathToFileURL(runtimeRequire.resolve('node-datachannel')).href),
        ]),
      )
      .then(([baileys, voip]) => {
        if (
          typeof baileys.default !== 'function' ||
          typeof baileys.generateWAMessageFromContent !== 'function' ||
          typeof voip.createCallManager !== 'function'
        )
          throw new Error('Runtime VoIP incompatível');
        return { baileys, voip };
      });
    runtime.catch(() => {
      runtime = undefined;
    });
  }
  return runtime;
}

type State = 'incoming' | 'offering' | 'ringing' | 'connecting' | 'active' | 'ended' | 'failed';
export type CallHistorySnapshot = {
  id: string;
  instanceName: string;
  jid: string;
  aliases: string[];
  direction: 'incoming' | 'outgoing';
  video: boolean;
  status: string;
  createdAt: number;
  acceptedAt?: number;
  activeAt?: number;
  endedAt?: number;
};
type HistoryWriter = (snapshot: CallHistorySnapshot) => Promise<void>;
type Entry = {
  id: string;
  instance: string;
  jid: string;
  video: boolean;
  state: State;
  owner: string | null;
  direction: 'incoming' | 'outgoing';
  createdAt: number;
  endedAt?: number;
  activeAt?: number;
  aliases?: string[];
  callerName?: string;
  remoteId?: string;
  offer?: any;
  signalOnly?: boolean;
  rejectSignal?: () => Promise<unknown>;
  call?: any;
  token?: string;
  tokenExpires?: number;
  acceptedAt?: number;
  declined?: boolean;
  history?: HistoryWriter;
  historyTail?: Promise<void>;
  historyError?: () => void;
  socket?: Socket;
  dispose?: () => void;
  timer?: NodeJS.Timeout;
};
type Engine = {
  policy: VoipPolicy;
  history?: HistoryWriter;
  historyError?: () => void;
  manager: any;
  voip: any;
  ready: boolean;
  reconcile: () => void;
  detach: () => void;
};
const engines = new Map<string, Engine>();
const calls = new Map<string, Entry>();
const terminal = (c: Entry) => c.state === 'ended' || c.state === 'failed';
const view = (c: Entry) => ({
  id: c.id,
  instanceName: c.instance,
  jid: c.jid,
  callerName: c.callerName,
  video: c.video,
  direction: c.direction,
  state: c.state,
  answerable: c.state === 'incoming' && !!c.offer,
  createdAt: c.createdAt,
  activeAt: c.activeAt,
  endedAt: c.endedAt,
});
const activeCalls = (instance: string) => [...calls.values()].filter((c) => c.instance === instance && !terminal(c));
function persistHistory(c: Entry) {
  if (!c.history) return;
  const status = c.declined
    ? 'declined'
    : c.state === 'failed'
      ? 'failed'
      : c.state === 'ended'
        ? c.acceptedAt
          ? 'ended'
          : c.direction === 'incoming'
            ? 'missed'
            : 'unanswered'
        : c.acceptedAt
          ? 'accepted'
          : c.state === 'incoming'
            ? 'ringing'
            : c.state;
  const snapshot: CallHistorySnapshot = {
    id: c.id,
    instanceName: c.instance,
    jid: c.jid,
    aliases: [...new Set([c.jid, ...(c.aliases || [])])],
    direction: c.direction,
    video: c.video,
    status,
    createdAt: c.createdAt,
    acceptedAt: c.acceptedAt,
    activeAt: c.activeAt,
    endedAt: c.endedAt,
  };
  c.historyTail = (c.historyTail || Promise.resolve())
    .then(() => c.history!(snapshot))
    .catch(() => {
      c.historyError?.();
    });
}
function notify(c: Entry) {
  persistHistory(c);
  c.socket?.emit('state', view(c));
}
function finish(c: Entry, failed = false) {
  if (terminal(c)) return;
  c.state = failed ? 'failed' : 'ended';
  c.endedAt = Date.now();
  c.token = undefined;
  clearTimeout(c.timer);
  notify(c);
  c.dispose?.();
  c.dispose = undefined;
  c.socket?.disconnect(true);
  c.socket = undefined;
  const timer = setTimeout(() => calls.delete(c.id), 10 * 60_000);
  timer.unref();
}
function stop(c: Entry, failed = false) {
  // A socket hangup and its disconnect/HTTP fallback can occur together.
  if (terminal(c)) return;
  const call = c.call;
  const offer = c.offer;
  finish(c, failed);
  if (call) void Promise.resolve(call.hangup()).catch(() => undefined);
  else if (offer) void Promise.resolve(offer.reject()).catch(() => undefined);
  else if (c.rejectSignal)
    void Promise.resolve()
      .then(c.rejectSignal)
      .catch(() => undefined);
}
function timeout(c: Entry, ms: number) {
  clearTimeout(c.timer);
  c.timer = setTimeout(() => stop(c, true), ms);
  c.timer.unref();
}
export function attachCloudbrCalls(
  instance: string,
  socket: any,
  voip: any,
  diagnostic: (message: string) => void = () => undefined,
  history?: HistoryWriter,
  policy: VoipPolicy = unrestrictedVoip,
) {
  const previous = engines.get(instance);
  if (previous) {
    previous.detach();
    void Promise.resolve(previous.manager.destroy()).catch(() => undefined);
    activeCalls(instance).forEach((c) => finish(c));
  }
  const manager = voip.createCallManager(socket);
  let lastError = 0;
  const engine: Engine = {
    policy,
    history,
    historyError: () => {
      try {
        diagnostic('call history persistence failed');
      } catch {
        // Diagnostic callbacks must not interrupt call signaling.
      }
    },
    manager,
    voip,
    ready: false,
    reconcile: () => undefined,
    detach: () => undefined,
  };
  engines.set(instance, engine);
  const current = () => engines.get(instance) === engine;
  const report = (message: string) => {
    try {
      diagnostic(message);
    } catch {
      /* diagnostics must not break signaling */
    }
  };
  const lookup = (id: string) => [...calls.values()].find((c) => c.instance === instance && c.remoteId === id);
  const register = (offer: any, native: boolean) => {
    if (!current() || offer.isGroup || typeof offer.id !== 'string' || !offer.id) return;
    if (!permitsVoip(engine.policy, 'incoming', !!offer.isVideo)) {
      const existing = lookup(offer.id);
      if (native && existing?.state === 'incoming') finish(existing);
      return;
    }
    const aliases = incomingCallJids(offer);
    if (!aliases.length) {
      if (native) report('incoming ignored: unsupported caller identifier');
      return;
    }
    const existing = lookup(offer.id);
    if (existing) {
      if (native && existing.state === 'incoming' && !existing.offer) {
        existing.offer = offer;
        existing.signalOnly = false;
        existing.rejectSignal = undefined;
        // Keep native aliases and the earlier signaling aliases for assignment checks.
        existing.aliases = [...new Set([...aliases, ...(existing.aliases || [])])];
        existing.jid = aliases[0];
        existing.video = !!offer.isVideo;
        if (typeof offer.name === 'string') existing.callerName = offer.name.slice(0, 100);
        persistHistory(existing);
        report('incoming ready: VoIP offer reconciled');
      }
      return;
    }
    if (activeCalls(instance).length >= 8) {
      report('incoming ignored: pending limit');
      return;
    }
    const c: Entry = {
      id: randomUUID(),
      instance,
      jid: aliases[0],
      aliases,
      callerName: typeof offer.name === 'string' ? offer.name.slice(0, 100) : undefined,
      video: !!offer.isVideo,
      direction: 'incoming',
      state: 'incoming',
      owner: null,
      createdAt: Date.now(),
      remoteId: offer.id,
      offer: native ? offer : undefined,
      signalOnly: !native,
      history,
      historyError: engine.historyError,
    };
    if (!native && typeof socket.rejectCall === 'function')
      c.rejectSignal = () => socket.rejectCall(offer.id, offer.from || offer.caller);
    calls.set(c.id, c);
    persistHistory(c);
    c.timer = setTimeout(() => finish(c), 60_000);
    c.timer.unref();
    report(native ? 'incoming ready: VoIP offer' : 'incoming signal: waiting for VoIP offer');
  };
  const incoming = (offer: any) => register(offer, true);
  engine.reconcile = () => {
    if (!current() || !manager.ringing?.values) return;
    for (const offer of manager.ringing.values()) register(offer, true);
  };
  const endOffer = (id: string, status?: string) => {
    const entry = lookup(id);
    if (!entry) return;
    // Preserve explicit rejection even if the provider's end event arrived first.
    if (status === 'reject' && !entry.acceptedAt) {
      entry.declined = true;
      persistHistory(entry);
    }
    if (!terminal(entry) && entry.state === 'incoming') finish(entry);
  };
  const raw = (packet: any) => {
    if (!current()) return;
    const signal = rawCallSignal(packet);
    if (!signal) return;
    if (signal.kind === 'offer') {
      register(signal.offer, false);
      engine.reconcile();
    } else endOffer(signal.offer.id, signal.endStatus);
  };
  const nativeEvents = (events: any[]) => {
    if (!current() || !Array.isArray(events)) return;
    for (const event of events) {
      if (event.offline) continue;
      if (event.status === 'offer') register(event, false);
      else if (['terminate', 'reject', 'accept', 'timeout'].includes(event.status)) endOffer(event.id, event.status);
    }
    engine.reconcile();
  };
  const onError = (error: any) => {
    // Error text may contain caller identifiers or raw signaling: log only a bounded classification.
    if (Date.now() - lastError < 5000) return;
    lastError = Date.now();
    const message = String(error?.message || error || '');
    const category = /decrypt|cipher|signal|session/i.test(message)
      ? 'signal/decryption'
      : /relay|transport|network|socket/i.test(message)
        ? 'relay/transport'
        : /wasm|engine/i.test(message)
          ? 'engine'
          : 'other';
    report('VoIP engine error: ' + category);
  };
  const connection = ({ connection }: { connection?: string }) => {
    if (!current()) return;
    if (connection === 'open') {
      engine.ready = true;
      report('VoIP socket ready');
      engine.reconcile();
    }
    if (connection === 'close') {
      engines.delete(instance);
      engine.detach();
      activeCalls(instance).forEach((c) => finish(c));
      void Promise.resolve(manager.destroy()).catch(() => undefined);
    }
  };
  engine.detach = () => {
    socket.ev.off?.('connection.update', connection);
    socket.ev.off?.('call', nativeEvents);
    socket.ws?.off?.('CB:call', raw);
    manager.off?.('incoming', incoming);
    manager.off?.('missed', endOffer);
    manager.off?.('endedElsewhere', endOffer);
    // Leave the error listener attached until destroy completes.
  };
  socket.ev.on('connection.update', connection);
  socket.ev.on('call', nativeEvents);
  socket.ws?.on?.('CB:call', raw);
  manager.on('error', onError);
  manager.on('incoming', incoming);
  manager.on('missed', endOffer);
  manager.on('endedElsewhere', endOffer);
  report('VoIP incoming listeners installed');
}
export function updateCloudbrCallPolicy(instance: string, policy: VoipPolicy) {
  const engine = engines.get(instance);
  if (engine) engine.policy = policy;
  for (const call of activeCalls(instance)) {
    if (!permitsVoip(policy, call.direction, call.video)) {
      // Do not reject an unanswered call on behalf of other linked devices.
      if (call.owner === null) finish(call);
      else stop(call);
    }
  }
}
export function revokeCloudbrActor(actor: string, instanceNames: string[]) {
  for (const call of calls.values())
    if (!terminal(call) && call.owner === actor && instanceNames.includes(call.instance)) stop(call);
}
export function cloudbrCallReady(instance: string) {
  return engines.get(instance)?.ready === true;
}
export function cloudbrCallStatus(instance: string, actor: string) {
  engines.get(instance)?.reconcile();
  return {
    enabled: engines.get(instance)?.policy.enabled ?? callsEnabled(instance, process.env.CLOUDBR_VOIP_INSTANCES),
    ready: engines.get(instance)?.ready === true,
    calls: activeCalls(instance)
      .filter((c) => canAccessCall(c.owner, actor))
      .map(view),
  };
}
function reserve(c: Entry, actor: string) {
  c.owner = actor;
  c.token = randomBytes(32).toString('hex');
  c.tokenExpires = Date.now() + 30_000;
  timeout(c, 30_000);
  return { ...view(c), token: c.token };
}
function engineFor(instance: string) {
  const engine = engines.get(instance);
  if (!engine?.ready) throw new Error('Telefonia indisponível nesta instância');
  return engine;
}
function bind(c: Entry, call: any, engine: Engine) {
  if (terminal(c)) {
    void Promise.resolve(call.hangup()).catch(() => undefined);
    return;
  }
  c.call = call;
  c.offer = undefined;
  if (!c.remoteId && typeof call.id === 'string') c.remoteId = call.id;
  const state = () => {
    if (terminal(c)) return;
    const status = call.status;
    if (status === engine.voip.CallStatus.Ended) {
      const reason = call.state?.endReason;
      if (
        !c.acceptedAt &&
        [reason, reason?.reason, reason?.type, reason?.code].some(
          (value) => typeof value === 'string' && /^(reject(ed)?|declin(e|ed))$/i.test(value),
        )
      )
        c.declined = true;
      finish(c, reason?.by === 'media');
      return;
    }
    if (status === engine.voip.CallStatus.Active) {
      c.state = 'active';
      c.activeAt ||= Date.now();
      c.acceptedAt ||= c.activeAt;
      if (c.socket) clearTimeout(c.timer);
    } else if (status === engine.voip.CallStatus.Ringing) c.state = 'ringing';
    else if (status === engine.voip.CallStatus.Connecting) c.state = 'connecting';
    else c.state = 'offering';
    notify(c);
  };
  call.on('stateChange', state);
  call.on('error', () => stop(c, true));
  state();
}
export async function placeCloudbrCall(instance: string, actor: string, jid: string, video: boolean) {
  const engine = engineFor(instance);
  if (!permitsVoip(engine.policy, 'outgoing', video)) throw new Error('Chamada não permitida');
  if (
    [...calls.values()].some(
      (c) => c.instance === instance && c.direction === 'outgoing' && Date.now() - c.createdAt < 3000,
    )
  )
    throw new Error('Aguarde antes de discar novamente');
  if (!isDirectCallJid(jid)) throw new Error('Contato inválido');
  if (activeCalls(instance).some((c) => c.owner !== null))
    throw new Error('Já existe uma chamada em atendimento nesta instância');
  const c: Entry = {
    id: randomUUID(),
    instance,
    jid,
    video,
    direction: 'outgoing',
    state: 'offering',
    owner: actor,
    createdAt: Date.now(),
    history: engine.history,
    historyError: engine.historyError,
  };
  calls.set(c.id, c);
  persistHistory(c);
  timeout(c, 60_000);
  try {
    bind(c, await engine.manager.place(jid, { video, fps: CALL_FPS }), engine);
    if (terminal(c)) throw new Error('Chamada encerrada');
    return reserve(c, actor);
  } catch (error) {
    stop(c, true);
    throw error;
  }
}
export async function acceptCloudbrCall(instance: string, actor: string, id: string, authorize?: () => Promise<void>) {
  const engine = engineFor(instance);
  engine.reconcile();
  const c = calls.get(id);
  if (!c || c.instance !== instance || c.state !== 'incoming' || c.owner !== null)
    throw new Error('Chamada não está mais disponível');
  if (!permitsVoip(engine.policy, 'incoming', c.video)) throw new Error('Chamada não permitida');
  if (!c.offer) throw new Error('O motor VoIP ainda não disponibilizou a chamada');
  if (activeCalls(instance).some((other) => other.owner !== null))
    throw new Error('Já existe uma chamada em atendimento nesta instância');
  c.owner = actor;
  c.state = 'connecting';
  try {
    await authorize?.();
  } catch (error) {
    if (!terminal(c)) {
      c.owner = null;
      c.state = 'incoming';
    }
    throw error;
  }
  if (terminal(c)) throw new Error('Chamada encerrada');
  timeout(c, 60_000);
  try {
    const accepted = await c.offer.accept({ video: c.video, fps: CALL_FPS });
    if (!terminal(c)) c.acceptedAt ||= Date.now();
    bind(c, accepted, engine);
    if (terminal(c)) throw new Error('Chamada encerrada');
    return reserve(c, actor);
  } catch (error) {
    stop(c, true);
    throw error;
  }
}
export function endCloudbrCall(instance: string, actor: string, id: string) {
  const c = calls.get(id);
  if (!c || c.instance !== instance || !canAccessCall(c.owner, actor)) return false;
  if (!terminal(c)) {
    if (c.direction === 'incoming' && c.state === 'incoming') c.declined = true;
    stop(c);
  }
  return true;
}
export function cloudbrCallJids(instance: string, id: string, includeTerminal = false) {
  const c = calls.get(id);
  return c?.instance === instance && (includeTerminal || !terminal(c)) ? c.aliases || [c.jid] : [];
}

// Live media is transient, bounded and attached only to the single-use claim token.
function connectMedia(c: Entry, socket: Socket, engine: Engine) {
  const call = c.call;
  if (!call) throw new Error('Chamada indisponível');
  const voip = engine.voip;
  const audioIn = new PassThrough({ highWaterMark: AUDIO_BYTES * 5 });
  const audio = voip.createAudioPlayer();
  const audioOut: { stream?: Readable } = {};
  let videoIn: PassThrough | undefined;
  let videoOut: Readable | undefined;
  let videoPlayer: any;
  let decoder: ChildProcessWithoutNullStreams | undefined;
  c.dispose = () => {
    audio.stop();
    audioIn.destroy();
    audioOut.stream?.destroy();
    videoPlayer?.stop();
    videoIn?.destroy();
    videoOut?.destroy();
    decoder?.kill();
  };
  call.subscribe(audio);
  audio.play(voip.createAudioResource(audioIn, { inputType: voip.StreamType.Raw }));
  audioOut.stream = call.receiver.subscribe();
  audioOut.stream.on('data', (data: Buffer) => {
    socket.volatile.emit('audio', data);
  });
  audioOut.stream.on('error', () => stop(c, true));
  if (c.video) {
    videoIn = new PassThrough({ highWaterMark: CALL_WIDTH * CALL_HEIGHT * 3 });
    videoPlayer = voip.createVideoPlayer();
    call.subscribe(videoPlayer);
    videoPlayer.play(
      voip.createVideoResource(videoIn, {
        width: CALL_WIDTH,
        height: CALL_HEIGHT,
        fps: CALL_FPS,
        inputType: voip.VideoStreamType.Raw,
        bitrate: 300000,
      }),
    );
    decoder = spawn('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-flags',
      'low_delay',
      '-f',
      'h264',
      '-probesize',
      '32768',
      '-analyzeduration',
      '0',
      '-i',
      'pipe:0',
      '-an',
      '-vf',
      `scale=${CALL_WIDTH}:${CALL_HEIGHT}:force_original_aspect_ratio=decrease,pad=${CALL_WIDTH}:${CALL_HEIGHT}:(ow-iw)/2:(oh-ih)/2`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      'pipe:1',
    ]);
    decoder.stderr.resume();
    decoder.stdin.on('error', () => undefined);
    decoder.on('error', () => stop(c, true));
    decoder.on('exit', () => {
      if (!terminal(c)) stop(c, true);
    });
    videoOut = call.receiver.video();
    videoOut.on('error', () => stop(c, true));
    videoOut.pipe(decoder.stdin);
    const size = CALL_WIDTH * CALL_HEIGHT * 4;
    let pending = Buffer.alloc(0);
    decoder.stdout.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= size) {
        socket.volatile.emit('video', pending.subarray(0, size));
        pending = pending.subarray(size);
      }
    });
  }
  let second = Date.now(),
    audioCount = 0,
    videoCount = 0;
  socket.on('media', (kind: string, data: unknown) => {
    if (c.state !== 'active' || !Buffer.isBuffer(data) || !validMedia(kind, data.byteLength, c.video)) return;
    if (Date.now() - second >= 1000) {
      second = Date.now();
      audioCount = 0;
      videoCount = 0;
    }
    if (kind === 'audio' && ++audioCount <= 25 && !audioIn.writableNeedDrain) audioIn.write(data);
    if (kind === 'video' && ++videoCount <= 15 && videoIn && !videoIn.writableNeedDrain) videoIn.write(data);
  });
  socket.on('mute', (muted: unknown) => {
    if (typeof muted === 'boolean') void Promise.resolve(call.setMuted(muted)).catch(() => undefined);
  });
  socket.on('camera', (enabled: unknown) => {
    if (c.video && typeof enabled === 'boolean')
      void Promise.resolve(enabled ? call.resumeVideo({ fps: CALL_FPS }) : call.stopVideo()).catch(() => undefined);
  });
  socket.on('hangup', () => stop(c));
  socket.on('disconnect', () => stop(c));
}
export function initCloudbrCallMedia(server: HttpServer | HttpsServer) {
  const io = new Server(server, {
    path: '/cloudbr-call-media',
    transports: ['websocket'],
    maxHttpBufferSize: 400_000,
    serveClient: false,
    destroyUpgrade: false,
  });
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    const c =
      typeof token === 'string' && token.length === 64
        ? [...calls.values()].find((x) => x.token === token && (x.tokenExpires || 0) > Date.now() && !terminal(x))
        : undefined;
    if (!c || c.socket) return next(new Error('Chamada inválida ou expirada'));
    c.token = undefined;
    c.socket = socket;
    socket.data.callId = c.id;
    next();
  });
  io.on('connection', (socket) => {
    const c = calls.get(socket.data.callId);
    if (!c || terminal(c)) {
      socket.disconnect(true);
      return;
    }
    try {
      connectMedia(c, socket, engineFor(c.instance));
      timeout(c, 60_000);
      if (c.state === 'active') clearTimeout(c.timer);
      notify(c);
    } catch {
      stop(c, true);
    }
  });
}
