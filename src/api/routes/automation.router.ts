import { authGuard } from '@api/guards/auth.guard';
import { prismaRepository } from '@api/server.module';
import { parseAutomationDefinition } from '@api/services/automation.definition';
import { startAutomation } from '@api/services/automation.service';
import { enforceDeskAssignment } from '@api/services/desk.service';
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

    this.router.get('/:instanceName/settings', async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { automationDefaultFlowId: true, automationTriggerMode: true, automationKeyword: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      return res.json({
        defaultFlowId: instance.automationDefaultFlowId,
        triggerMode: instance.automationTriggerMode,
        keyword: instance.automationKeyword,
      });
    });

    this.router.put('/:instanceName/settings', async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const triggerMode = req.body?.triggerMode;
      const defaultFlowId = req.body?.defaultFlowId;
      const keyword = typeof req.body?.keyword === 'string' ? req.body.keyword.trim() : '';
      if (!['off', 'new_conversation', 'keyword'].includes(triggerMode))
        return res.status(400).json(error('Selecione um gatilho válido'));
      if (triggerMode !== 'off' && (typeof defaultFlowId !== 'string' || !defaultFlowId))
        return res.status(400).json(error('Selecione o fluxo padrão'));
      if (triggerMode === 'keyword' && (!keyword || keyword.length > 100))
        return res.status(400).json(error('Informe uma palavra-chave de até 100 caracteres'));
      if (triggerMode !== 'off') {
        const flow = await prismaRepository.automationFlow.findFirst({
          where: { id: defaultFlowId, instanceId: instance.id },
          select: { id: true },
        });
        if (!flow) return res.status(400).json(error('Fluxo padrão não encontrado nesta instância'));
      }
      const updated = await prismaRepository.instance.update({
        where: { id: instance.id },
        data: {
          automationDefaultFlowId: triggerMode === 'off' ? null : defaultFlowId,
          automationTriggerMode: triggerMode,
          automationKeyword: triggerMode === 'keyword' ? keyword : null,
        },
        select: { automationDefaultFlowId: true, automationTriggerMode: true, automationKeyword: true },
      });
      return res.json({
        defaultFlowId: updated.automationDefaultFlowId,
        triggerMode: updated.automationTriggerMode,
        keyword: updated.automationKeyword,
      });
    });

    this.router.post('/:instanceName/validate-definition', async (req, res) => {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const definition = parseAutomationDefinition(req.body?.definition);
      if (!name || name.length > 120 || !definition) return res.status(400).json(error('Fluxo inválido'));
      return res.json({ name, definition });
    });

    this.router.get('/:instanceName/:flowId/revisions', async (req, res) => {
      const flow = await prismaRepository.automationFlow.findFirst({
        where: { id: req.params.flowId, Instance: { name: req.params.instanceName } },
        select: { id: true },
      });
      if (!flow) return res.status(404).json(error('Fluxo não encontrado'));
      return res.json(
        await prismaRepository.automationRevision.findMany({
          where: { flowId: flow.id },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
      );
    });

    this.router.get('/:instanceName/departments', async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      return res.json(
        await prismaRepository.deskDepartment.findMany({
          where: { instanceId: instance.id },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
      );
    });

    this.router.get('/:instanceName/:flowId/executions', async (req, res) => {
      const flow = await prismaRepository.automationFlow.findFirst({
        where: { id: req.params.flowId, Instance: { name: req.params.instanceName } },
        select: { id: true },
      });
      if (!flow) return res.status(404).json(error('Fluxo não encontrado'));
      return res.json(
        await prismaRepository.automationExecutionEvent.findMany({
          where: { flowId: flow.id },
          orderBy: { createdAt: 'desc' },
          take: 200,
        }),
      );
    });

    this.router.get('/:instanceName/:flowId/sessions', async (req, res) => {
      const flow = await prismaRepository.automationFlow.findFirst({
        where: { id: req.params.flowId, Instance: { name: req.params.instanceName } },
        select: { id: true, instanceId: true },
      });
      if (!flow) return res.status(404).json(error('Fluxo não encontrado'));
      return res.json(
        await prismaRepository.automationSession.findMany({
          where: { flowId: flow.id, instanceId: flow.instanceId },
          orderBy: { updatedAt: 'desc' },
          take: 100,
          select: { id: true, remoteJid: true, currentNodeId: true, step: true, status: true, updatedAt: true },
        }),
      );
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
        data: {
          instanceId: instance.id,
          name,
          definition: definition as unknown as Prisma.InputJsonValue,
          revisions: { create: { name, definition: definition as unknown as Prisma.InputJsonValue } },
        },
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
      const flow = await prismaRepository.$transaction(async (tx) => {
        const previous = await tx.automationFlow.findFirst({
          where: { id: req.params.flowId, instanceId: instance.id },
        });
        if (!previous) return null;
        const changed = await tx.automationFlow.updateMany({
          where: { id: previous.id, instanceId: instance.id, updatedAt: previous.updatedAt },
          data: { name, definition: definition as unknown as Prisma.InputJsonValue },
        });
        if (!changed.count) return null;
        if (!(await tx.automationRevision.count({ where: { flowId: previous.id } }))) {
          await tx.automationRevision.create({
            data: {
              flowId: previous.id,
              name: previous.name,
              definition: previous.definition as Prisma.InputJsonValue,
              createdAt: previous.updatedAt,
            },
          });
        }
        await tx.automationRevision.create({
          data: { flowId: previous.id, name, definition: definition as unknown as Prisma.InputJsonValue },
        });
        return tx.automationFlow.findUnique({ where: { id: previous.id } });
      });
      if (!flow) return res.status(409).json(error('Fluxo não encontrado ou alterado simultaneamente'));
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
      await prismaRepository.instance.updateMany({
        where: { id: instance.id, automationDefaultFlowId: req.params.flowId },
        data: { automationDefaultFlowId: null, automationTriggerMode: 'off', automationKeyword: null },
      });
      await prismaRepository.setting.updateMany({
        where: { instanceId: instance.id, officeFlowId: req.params.flowId },
        data: { officeEnabled: false, officeResponseMode: 'message', officeFlowId: null },
      });
      return res.status(204).send();
    });

    this.router.post('/:instanceName/:flowId/start', enforceDeskAssignment, async (req, res) => {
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
