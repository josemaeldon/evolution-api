import { authGuard } from '@api/guards/auth.guard';
import { prismaRepository } from '@api/server.module';
import { parseAutomationDefinition } from '@api/services/automation.definition';
import { startAutomation } from '@api/services/automation.service';
import { Prisma } from '@prisma/client';
import { Router } from 'express';

const error = (message: string) => ({ error: message });

export class AutomationRouter {
  public readonly router = Router();

  constructor() {
    this.router.use('/:instanceName', authGuard.apikey);

    this.router.get('/:instanceName', async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const flows = await prismaRepository.automationFlow.findMany({
        where: { instanceId: instance.id },
        orderBy: [{ name: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, name: true, definition: true, updatedAt: true },
      });
      return res.json(flows);
    });

    this.router.post('/:instanceName', async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const definition = parseAutomationDefinition(req.body?.definition);
      if (!name || name.length > 120 || !definition)
        return res.status(400).json(error('Informe um nome e conecte todos os botões do fluxo'));
      if ((await prismaRepository.automationFlow.count({ where: { instanceId: instance.id } })) >= 100) {
        return res.status(400).json(error('Limite de 100 fluxos por instância'));
      }
      const flow = await prismaRepository.automationFlow.create({
        data: { instanceId: instance.id, name, definition: definition as unknown as Prisma.InputJsonValue },
      });
      return res.status(201).json(flow);
    });

    this.router.put('/:instanceName/:flowId', async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const definition = parseAutomationDefinition(req.body?.definition);
      if (!name || name.length > 120 || !definition)
        return res.status(400).json(error('Informe um nome e conecte todos os botões do fluxo'));
      const changed = await prismaRepository.automationFlow.updateMany({
        where: { id: req.params.flowId, instanceId: instance.id },
        data: { name, definition: definition as unknown as Prisma.InputJsonValue },
      });
      if (!changed.count) return res.status(404).json(error('Fluxo não encontrado'));
      const flow = await prismaRepository.automationFlow.findUnique({ where: { id: req.params.flowId } });
      return res.json(flow);
    });

    this.router.delete('/:instanceName/:flowId', async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const changed = await prismaRepository.automationFlow.deleteMany({
        where: { id: req.params.flowId, instanceId: instance.id },
      });
      if (!changed.count) return res.status(404).json(error('Fluxo não encontrado'));
      return res.status(204).send();
    });

    this.router.post('/:instanceName/:flowId/start', async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true, integration: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      if (!['WHATSAPP-BAILEYS', 'WHATSAPP-BUSINESS'].includes(instance.integration || '')) {
        return res.status(400).json(error('Automação indisponível para este canal'));
      }
      const remoteJid = typeof req.body?.remoteJid === 'string' ? req.body.remoteJid.trim() : '';
      if (!/^\d{8,20}@(s\.whatsapp\.net|lid)$/.test(remoteJid))
        return res.status(400).json(error('Selecione um contato válido'));
      const requestId = typeof req.body?.clientRequestId === 'string' ? req.body.clientRequestId : undefined;
      if (requestId && !/^[A-Za-z0-9_-]{1,64}$/.test(requestId))
        return res.status(400).json(error('Identificador de envio inválido'));
      try {
        const result = await startAutomation(
          req.params.instanceName,
          instance.id,
          req.params.flowId,
          remoteJid,
          instance.integration === 'WHATSAPP-BUSINESS',
          requestId,
        );
        if (!result) return res.status(404).json(error('Fluxo não encontrado'));
        return res.status(201).json(result);
      } catch (cause) {
        return res.status(502).json(error(cause instanceof Error ? cause.message : 'Não foi possível iniciar o fluxo'));
      }
    });
  }
}
