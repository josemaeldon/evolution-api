import { authGuard } from '@api/guards/auth.guard';
import { prismaRepository } from '@api/server.module';
import { cloudbrCallJids, cloudbrCallStatus, acceptCloudbrCall, endCloudbrCall, placeCloudbrCall } from '@api/services/cloudbr-call.service';
import { isDirectCallJid } from '@api/services/cloudbr-call.logic';
import { getManagerPrincipal, globalManagerKey } from '@api/services/manager-saas.service';
import { createHash } from 'node:crypto';
import { Router, Request } from 'express';

export const cloudbrCallRouter = Router();
cloudbrCallRouter.use('/:instanceName',authGuard.apikey);
function actor(req: Request) {
  return getManagerPrincipal(req)?.userId || createHash('sha256').update(req.get('apikey') || '').digest('hex');
}
async function access(req: Request, jids: string[], instanceName: string, allowWaiting: boolean, claim = false) {
  const principal = getManagerPrincipal(req);
  if (!principal) return true;
  if (!principal.userId || !principal.companyId) return false;
  const tickets = await prismaRepository.deskTicket.findMany({
    where: { remoteJid: { in: jids }, instance: { name: instanceName, companyId: principal.companyId },
      status: { in: ['waiting','active'] } },
  });
  for (const ticket of tickets) {
    if (ticket.assigneeId === principal.userId) continue;
    if (!allowWaiting || ticket.assigneeId || ticket.status !== 'waiting') return false;
    if (ticket.departmentId && !await prismaRepository.deskDepartment.findFirst({
      where: { id: ticket.departmentId, instanceId: ticket.instanceId, members: { has: principal.userId } }, select: { id: true },
    })) return false;
  }
  if (claim) await prismaRepository.$transaction(async tx => {
    for (const ticket of tickets.filter(t => !t.assigneeId)) {
      const result = await tx.deskTicket.updateMany({
        where: { id: ticket.id, version: ticket.version, status: 'waiting', assigneeId: null },
        data: { status: 'active', assigneeId: principal.userId, assignedAt: new Date(), version: { increment: 1 } },
      });
      if (result.count !== 1) throw new Error('Atendimento assumido por outro usuário');
      await tx.deskEvent.create({ data: { ticketId: ticket.id, actorId: principal.userId, kind: 'call_claimed' } });
    }
  });
  return true;
}
const permitted = (req: Request, jid: string) => access(req, [jid], req.params.instanceName, false);
async function statusFor(req: Request, instanceName: string) {
  const status = cloudbrCallStatus(instanceName, actor(req));
  const allowed = await Promise.all(status.calls.map(async c =>
    await access(req, cloudbrCallJids(instanceName, c.id), instanceName, c.state === 'incoming') ? c : null));
  return { ...status, calls: allowed.filter(Boolean) };
}
cloudbrCallRouter.get('/', authGuard.apikey, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const names = (process.env.CLOUDBR_VOIP_INSTANCES || '').split(',').map(s=>s.trim()).filter(Boolean);
  if (!names.length) return res.json({ instances: [] });
  const principal = getManagerPrincipal(req);
  const globalKey = globalManagerKey(req);
  if (principal && !principal.companyId) return res.json({ instances: [] });
  if (!principal && !globalKey && !req.get('apikey')) return res.sendStatus(401);
  const scope = principal ? { companyId: principal.companyId } : globalKey ? {} : { token: req.get('apikey') };
  const instances = await prismaRepository.instance.findMany({
    where: { name: { in: names }, ...scope }, select: { name: true },
  });
  return res.json({ instances: await Promise.all(instances.map(async i => ({ instanceName: i.name, ...await statusFor(req, i.name).catch(() => ({ enabled: true, ready: false, calls: [] })) }))) });
});
cloudbrCallRouter.get('/:instanceName', async (req,res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await statusFor(req, req.params.instanceName));
});
cloudbrCallRouter.post('/:instanceName/start',async(req,res)=>{
  const {remoteJid,video}=req.body||{};
  if(!isDirectCallJid(remoteJid)||typeof video!=='boolean') return res.status(400).json({error:'Contato ou formato inválido'});
  if(!await permitted(req,remoteJid)) return res.status(403).json({error:'Assuma a conversa antes de ligar'});
  try {return res.json(await placeCloudbrCall(req.params.instanceName,actor(req),remoteJid,video));}
  catch {return res.status(409).json({error:'Não foi possível iniciar a chamada. Verifique a conexão e se já existe ligação ativa.'});}
});
cloudbrCallRouter.post('/:instanceName/:id/accept',async(req,res)=>{
  const jids=cloudbrCallJids(req.params.instanceName,req.params.id);
  if(!jids.length||!await access(req,jids,req.params.instanceName,true))return res.status(403).json({error:'Chamada indisponível para este atendente'});
  try {return res.json(await acceptCloudbrCall(req.params.instanceName,actor(req),req.params.id,async()=>{
    if(!await access(req,jids,req.params.instanceName,true,true))throw new Error('Atendimento indisponível');
  }));}
  catch{return res.status(409).json({error:'Não foi possível atender a ligação'});}
});
cloudbrCallRouter.post('/:instanceName/:id/end',async(req,res)=>{
  // Retained terminal calls still undergo the same instance and assignment checks.
  // A repeated hangup from the same authorized actor is a successful no-op.
  const jids=cloudbrCallJids(req.params.instanceName,req.params.id,true);
  if(!jids.length||!await access(req,jids,req.params.instanceName,true)||!endCloudbrCall(req.params.instanceName,actor(req),req.params.id))
    return res.status(409).json({error:'Chamada indisponível'});
  return res.sendStatus(204);
});
