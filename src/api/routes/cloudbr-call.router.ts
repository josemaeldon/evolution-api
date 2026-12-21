import { authGuard } from '@api/guards/auth.guard';
import { prismaRepository } from '@api/server.module';
import { cloudbrCallJid, cloudbrCallStatus, acceptCloudbrCall, endCloudbrCall, placeCloudbrCall } from '@api/services/cloudbr-call.service';
import { isDirectCallJid } from '@api/services/cloudbr-call.logic';
import { getManagerPrincipal } from '@api/services/manager-saas.service';
import { createHash } from 'node:crypto';
import { Router, Request } from 'express';

export const cloudbrCallRouter = Router();
cloudbrCallRouter.use('/:instanceName',authGuard.apikey);
function actor(req: Request) {
  return getManagerPrincipal(req)?.userId || createHash('sha256').update(req.get('apikey') || '').digest('hex');
}
async function permitted(req: Request, jid: string) {
  const principal = getManagerPrincipal(req);
  if (!principal?.userId) return true;
  const ticket = await prismaRepository.deskTicket.findFirst({
    where: { remoteJid: jid, instance: { name: req.params.instanceName, companyId: principal.companyId },
      status: { in: ['waiting','active'] } }, select: { assigneeId: true },
  });
  return !ticket || ticket.assigneeId === principal.userId;
}
cloudbrCallRouter.get('/:instanceName', async (req,res) => {
  const status=cloudbrCallStatus(req.params.instanceName,actor(req));
  const allowed=await Promise.all(status.calls.map(async c=>await permitted(req,c.jid)?c:null));
  res.json({...status,calls:allowed.filter(Boolean)});
});
cloudbrCallRouter.post('/:instanceName/start',async(req,res)=>{
  const {remoteJid,video}=req.body||{};
  if(!isDirectCallJid(remoteJid)||typeof video!=='boolean') return res.status(400).json({error:'Contato ou formato inválido'});
  if(!await permitted(req,remoteJid)) return res.status(403).json({error:'Assuma a conversa antes de ligar'});
  try {return res.json(await placeCloudbrCall(req.params.instanceName,actor(req),remoteJid,video));}
  catch {return res.status(409).json({error:'Não foi possível iniciar a chamada. Verifique a conexão e se já existe ligação ativa.'});}
});
cloudbrCallRouter.post('/:instanceName/:id/accept',async(req,res)=>{
  const jid=cloudbrCallJid(req.params.instanceName,req.params.id);
  if(!jid||!await permitted(req,jid))return res.status(403).json({error:'Chamada indisponível para este atendente'});
  try {return res.json(await acceptCloudbrCall(req.params.instanceName,actor(req),req.params.id));}
  catch{return res.status(409).json({error:'Não foi possível atender a ligação'});}
});
cloudbrCallRouter.post('/:instanceName/:id/end',async(req,res)=>{
  const jid=cloudbrCallJid(req.params.instanceName,req.params.id);
  if(!jid||!await permitted(req,jid)||!endCloudbrCall(req.params.instanceName,actor(req),req.params.id))
    return res.status(409).json({error:'Chamada indisponível'});
  return res.sendStatus(204);
});
