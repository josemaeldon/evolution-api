import { authGuard } from '@api/guards/auth.guard';
import { prismaRepository } from '@api/server.module';
import { parseChatFormConfirmationMessage } from '@api/services/chat-form-confirmation.logic';
import { type FormHeader } from '@api/services/chat-form-pdf.logic';
import { renderChatFormPdf } from '@api/services/chat-form-pdf.service';
import {
  chatFormSubmissionWhere,
  parseChatFormPdfOptions,
  parseChatFormSections,
} from '@api/services/chat-form-pdf-options.logic';
import { chatFormPdfOptionsForRun } from '@api/services/chat-form-schedule.logic';
import { enforceDeskAssignment } from '@api/services/desk.service';
import { createExternalCharge } from '@api/services/external-pix.service';
import { getManagerPrincipal } from '@api/services/manager-saas.service';
import { publicCompanyBrand } from '@api/services/public-company-brand.service';
import { createSicoobCharge } from '@api/services/sicoob-pix.service';
import { configService } from '@config/env.config';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { Router } from 'express';
import sharp from 'sharp';

type FieldType = 'text' | 'textarea' | 'email' | 'phone' | 'number' | 'date' | 'select' | 'checkbox';
type FormField = { id: string; label: string; type: FieldType; required: boolean; options?: string[] };

const fieldTypes = new Set<FieldType>(['text', 'textarea', 'email', 'phone', 'number', 'date', 'select', 'checkbox']);
const formToken = (value: string) => /(?:^|-)([A-Za-z0-9_-]{32})$/.exec(value)?.[1] || null;
const error = (message: string) => ({ error: message });
const publicSubmissions = new Map<string, { count: number; expiresAt: number }>();
function allowPublicSubmission(key: string): boolean {
  const now = Date.now();
  if (publicSubmissions.size > 10000)
    for (const [item, state] of publicSubmissions) if (state.expiresAt < now) publicSubmissions.delete(item);
  if (publicSubmissions.size > 10000) publicSubmissions.delete(publicSubmissions.keys().next().value!);
  const state = publicSubmissions.get(key);
  if (state && state.expiresAt > now && state.count >= 30) return false;
  publicSubmissions.set(key, {
    count: state && state.expiresAt > now ? state.count + 1 : 1,
    expiresAt: state && state.expiresAt > now ? state.expiresAt : now + 10 * 60_000,
  });
  return true;
}
type Contribution = {
  enabled: boolean;
  amounts: number[];
  allowCustom: boolean;
  provider?: string;
  accountId?: string;
};

function parseContribution(value: unknown): Contribution | null {
  if (!value || typeof value !== 'object') return { enabled: false, amounts: [], allowCustom: false };
  const input = value as Record<string, unknown>;
  if (typeof input.enabled !== 'boolean' || typeof input.allowCustom !== 'boolean' || !Array.isArray(input.amounts))
    return null;
  if (
    input.amounts.length > 10 ||
    input.amounts.some((amount) => !Number.isInteger(amount) || amount < 1 || amount > 99999999999)
  )
    return null;
  if (input.enabled && !input.allowCustom && !input.amounts.length) return null;
  if (
    (input.provider !== undefined || input.accountId !== undefined) &&
    (!['sicoob', 'stripe', 'mercadopago'].includes(String(input.provider)) ||
      typeof input.accountId !== 'string' ||
      !input.accountId ||
      input.accountId.length > 100)
  )
    return null;
  return {
    enabled: input.enabled,
    amounts: input.amounts as number[],
    allowCustom: input.allowCustom,
    ...(input.enabled && input.provider && input.accountId
      ? { provider: input.provider as string, accountId: input.accountId as string }
      : {}),
  };
}

async function validContributionAccount(instanceId: string, contribution: Contribution): Promise<boolean> {
  if (!contribution.enabled) return true;
  if (!contribution.provider || !contribution.accountId) return false;
  if (contribution.provider === 'sicoob')
    return Boolean(
      await prismaRepository.sicoobPixConfig.findFirst({
        where: { id: contribution.accountId, instanceId },
        select: { id: true },
      }),
    );
  return Boolean(
    await prismaRepository.externalPixAccount.findFirst({
      where: { id: contribution.accountId, instanceId, provider: contribution.provider },
      select: { id: true },
    }),
  );
}

function parseHeader(value: unknown): FormHeader | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  for (const key of ['organization', 'subtitle', 'detail', 'contact'])
    if (typeof input[key] !== 'string' || (input[key] as string).length > 180) return null;
  for (const key of ['leftLogo', 'rightLogo']) {
    const logo = input[key];
    if (
      logo !== undefined &&
      (typeof logo !== 'string' ||
        !/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo) ||
        logo.length > 4 * Math.ceil((100 * 1024 * 1024) / 3) + 64)
    )
      return null;
  }
  return {
    organization: input.organization as string,
    subtitle: input.subtitle as string,
    detail: input.detail as string,
    contact: input.contact as string,
    ...(typeof input.leftLogo === 'string' ? { leftLogo: input.leftLogo } : {}),
    ...(typeof input.rightLogo === 'string' ? { rightLogo: input.rightLogo } : {}),
  };
}

async function validHeaderImages(header: FormHeader): Promise<boolean> {
  for (const logo of [header.leftLogo, header.rightLogo]) {
    if (!logo) continue;
    try {
      const bytes = Buffer.from(logo.split(',')[1], 'base64');
      const info = await sharp(bytes, { limitInputPixels: 64_000_000 }).metadata();
      if (
        !['png', 'jpeg'].includes(info.format || '') ||
        !info.width ||
        !info.height ||
        info.width > 8000 ||
        info.height > 8000
      )
        return false;
    } catch {
      return false;
    }
  }
  return true;
}

function publicUrl(
  req: { protocol: string; get(name: string): string | undefined },
  id: string,
  title: string,
): string | null {
  const base = configService.get('SERVER').URL || `${req.protocol}://${req.get('host')}`;
  const slug =
    title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'formulario';
  const url = new URL(`/manager/form/${slug}-${id}`, base);
  return url.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(url.hostname) ? url.toString() : null;
}

function parseFields(value: unknown): FormField[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) return null;
  const ids = new Set<string>();
  const fields: FormField[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return null;
    const field = raw as Record<string, unknown>;
    const id = String(field.id || '');
    const label = String(field.label || '').trim();
    const type = field.type as FieldType;
    if (
      !/^[A-Za-z0-9_-]{1,64}$/.test(id) ||
      ids.has(id) ||
      !label ||
      label.length > 120 ||
      !fieldTypes.has(type) ||
      typeof field.required !== 'boolean'
    )
      return null;
    ids.add(id);
    const options = type === 'select' ? field.options : undefined;
    if (
      type === 'select' &&
      (!Array.isArray(options) ||
        options.length < 2 ||
        options.length > 20 ||
        options.some((option) => typeof option !== 'string' || !option.trim() || option.length > 120) ||
        new Set(options).size !== options.length)
    )
      return null;
    fields.push({
      id,
      label,
      type,
      required: field.required,
      ...(type === 'select' ? { options: options as string[] } : {}),
    });
  }
  return fields;
}

function parseAnswers(fields: FormField[], value: unknown): Record<string, string | boolean> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !fields.some((field) => field.id === key))) return null;
  const answers: Record<string, string | boolean> = {};
  for (const field of fields) {
    const raw = input[field.id];
    if (field.type === 'checkbox') {
      if (raw !== undefined && typeof raw !== 'boolean') return null;
      if (field.required && raw !== true) return null;
      answers[field.id] = raw === true;
      continue;
    }
    if (raw !== undefined && typeof raw !== 'string') return null;
    const text = String(raw || '').trim();
    if (text.length > 4000 || (field.required && !text)) return null;
    if (field.type === 'email' && text && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return null;
    if (field.type === 'phone' && text && !/^\+?[\d\s().-]{8,30}$/.test(text)) return null;
    if (field.type === 'number' && text && !Number.isFinite(Number(text))) return null;
    if (field.type === 'date' && text && !isValidBrazilianDate(text)) return null;
    if (field.type === 'select' && text && !field.options?.includes(text)) return null;
    answers[field.id] = text;
  }
  return answers;
}

function isValidBrazilianDate(value: string): boolean {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) return false;
  const [, day, month, year] = match.map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export class ChatFormRouter {
  public readonly router = Router();

  constructor() {
    this.router.get('/public/:inviteId', async (req, res) => {
      const token = formToken(req.params.inviteId);
      if (!token) return res.status(404).json(error('Formulário não encontrado'));
      const invite = await prismaRepository.chatFormInvite.findUnique({
        where: { id: token },
        include: { form: true, submission: { select: { id: true } } },
      });
      const form = invite?.form || (await prismaRepository.chatForm.findUnique({ where: { publicToken: token } }));
      if (!form || (!invite && form.mode !== 'permanent'))
        return res.status(404).json(error('Formulário não encontrado'));
      const contribution = form.contribution as Contribution | null;
      const preference =
        contribution?.enabled && !contribution.provider
          ? await prismaRepository.pixProviderPreference.findUnique({ where: { instanceId: form.instanceId } })
          : null;
      res.set('Cache-Control', 'no-store');
      return res.json({
        companyBrand: await publicCompanyBrand(prismaRepository, form.instanceId),
        title: form.title,
        description: form.description,
        confirmationMessage: form.confirmationMessage,
        fields: form.fields,
        sections: form.sections || [],
        contribution: contribution
          ? { enabled: contribution.enabled, amounts: contribution.amounts, allowCustom: contribution.allowCustom }
          : null,
        requiresPayerEmail:
          contribution?.enabled && (contribution.provider || preference?.provider || 'sicoob') !== 'sicoob',
        submitted: !!invite?.submission,
      });
    });

    this.router.post('/public/:inviteId', async (req, res) => {
      const token = formToken(req.params.inviteId);
      if (!token) return res.status(404).json(error('Formulário não encontrado'));
      const invite = await prismaRepository.chatFormInvite.findUnique({
        where: { id: token },
        include: { form: true, submission: { select: { id: true } } },
      });
      const form = invite?.form || (await prismaRepository.chatForm.findUnique({ where: { publicToken: token } }));
      if (!form || (!invite && form.mode !== 'permanent'))
        return res.status(404).json(error('Formulário não encontrado'));
      if (invite?.submission) return res.status(409).json(error('Este formulário já foi respondido'));
      if (!allowPublicSubmission(`${form.id}:${req.ip}`))
        return res.status(429).json(error('Muitas tentativas. Tente novamente mais tarde'));
      if (!invite && !/^[A-Za-z0-9_-]{32}$/.test(String(req.body?.submissionKey || '')))
        return res.status(400).json(error('Identificador de envio inválido'));
      const answers = parseAnswers(form.fields as FormField[], req.body?.answers);
      if (!answers) return res.status(400).json(error('Confira os campos do formulário'));
      const sections = Array.isArray(form.sections) ? (form.sections as string[]) : [];
      const section = req.body?.section;
      if (sections.length && (typeof section !== 'string' || !sections.includes(section)))
        return res.status(400).json(error('Selecione uma seção válida'));
      const contribution = (form.contribution || { enabled: false, amounts: [], allowCustom: false }) as Contribution;
      const wantsPix = req.body?.contributionChoice === 'yes';
      const cents = req.body?.contributionAmountCents;
      if (contribution.enabled && !['yes', 'no'].includes(req.body?.contributionChoice))
        return res.status(400).json(error('Escolha se deseja colaborar via Pix'));
      if (
        wantsPix &&
        (!contribution.enabled ||
          !Number.isInteger(cents) ||
          cents < 1 ||
          cents > 99999999999 ||
          (!contribution.allowCustom && !contribution.amounts.includes(cents)))
      )
        return res.status(400).json(error('Valor da contribuição inválido'));
      if (wantsPix) {
        const provider = await prismaRepository.pixProviderPreference.findUnique({
          where: { instanceId: form.instanceId },
        });
        if (
          (contribution.provider || provider?.provider || 'sicoob') !== 'sicoob' &&
          (typeof req.body?.payerEmail !== 'string' ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.payerEmail) ||
            req.body.payerEmail.length > 254)
        )
          return res.status(400).json(error('Informe um e-mail válido para o Pix'));
      }
      try {
        const submission = await prismaRepository.$transaction(async (tx) => {
          const target =
            invite ||
            (await tx.chatFormInvite.create({
              data: { id: String(req.body?.submissionKey || ''), formId: form.id, remoteJid: 'manual' },
            }));
          return tx.chatFormSubmission.create({
            data: {
              inviteId: target.id,
              fields: form.fields as Prisma.InputJsonValue,
              answers,
              section: sections.length ? section : null,
            },
          });
        });
        let paymentUrl: string | undefined;
        let paymentCode: string | undefined;
        let contributionError: string | undefined;
        if (wantsPix) {
          try {
            const instance = await prismaRepository.instance.findUnique({
              where: { id: form.instanceId },
              select: { id: true, name: true, integration: true },
            });
            if (!instance || instance.integration !== 'WHATSAPP-BAILEYS')
              throw new Error('Pix indisponível para esta instância');
            const preference = await prismaRepository.pixProviderPreference.findUnique({
              where: { instanceId: instance.id },
            });
            const provider = contribution.provider || preference?.provider || 'sicoob';
            const amount = (cents / 100).toFixed(2);
            const baseUrl = configService.get('SERVER').URL || `${req.protocol}://${req.get('host')}`;
            const payment =
              provider !== 'sicoob'
                ? await createExternalCharge(
                    instance,
                    provider,
                    'form@public',
                    amount,
                    form.title.slice(0, 140),
                    baseUrl,
                    req.body?.payerEmail,
                    form.title.slice(0, 60),
                    false,
                    contribution.accountId,
                  )
                : await createSicoobCharge(
                    instance,
                    'form@public',
                    amount,
                    form.title.slice(0, 140),
                    baseUrl,
                    form.title.slice(0, 60),
                    false,
                    contribution.accountId,
                  );
            paymentUrl = payment.paymentUrl;
            paymentCode = payment.code;
            await prismaRepository.chatFormSubmission.update({
              where: { id: submission.id },
              data: { paymentId: payment.id },
            });
          } catch {
            contributionError =
              'Respostas salvas, mas não foi possível gerar o Pix. Contate o responsável pelo formulário.';
          }
        }
        return res.status(201).json({ submitted: true, paymentUrl, paymentCode, contributionError });
      } catch (cause: any) {
        if (cause?.code === 'P2002') return res.status(409).json(error('Este formulário já foi respondido'));
        throw cause;
      }
    });

    this.router.get('/:instanceName/payment-accounts', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const [sicoob, external] = await Promise.all([
        prismaRepository.sicoobPixConfig.findMany({
          where: { instanceId: instance.id },
          select: { id: true, accountName: true, selected: true },
        }),
        prismaRepository.externalPixAccount.findMany({
          where: { instanceId: instance.id },
          select: { id: true, provider: true, accountName: true, selected: true },
        }),
      ]);
      return res.json([...sicoob.map((account) => ({ ...account, provider: 'sicoob' })), ...external]);
    });

    this.router.get('/:instanceName', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const forms = await prismaRepository.chatForm.findMany({
        where: { instanceId: instance.id },
        include: { _count: { select: { invites: true } } },
        orderBy: { createdAt: 'desc' },
      });
      return res.json(forms);
    });

    this.router.get('/:instanceName/header', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const header = await prismaRepository.chatFormHeader.findUnique({ where: { instanceId: instance.id } });
      return res.json(header?.config || { organization: '', subtitle: '', detail: '', contact: '' });
    });

    this.router.put('/:instanceName/header', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const header = parseHeader(req.body);
      if (!header || !(await validHeaderImages(header)))
        return res.status(400).json(error('Confira o texto e os logotipos do cabeçalho'));
      const saved = await prismaRepository.chatFormHeader.upsert({
        where: { instanceId: instance.id },
        create: { instanceId: instance.id, config: header },
        update: { config: header },
      });
      return res.json(saved.config);
    });

    // Only the operator who sent each invite can see its completion notice.
    this.router.get('/:instanceName/notifications', authGuard.apikey, async (req, res) => {
      const principal = getManagerPrincipal(req);
      if (!principal?.userId) return res.json([]);
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const invites = await prismaRepository.chatFormInvite.findMany({
        where: { senderUserId: principal.userId, form: { instanceId: instance.id }, submission: { isNot: null } },
        include: { form: { select: { id: true, title: true } }, submission: { select: { id: true, createdAt: true } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return res.json(
        invites.map((invite) => ({
          id: invite.submission!.id,
          formId: invite.form.id,
          formTitle: invite.form.title,
          submittedAt: invite.submission!.createdAt,
        })),
      );
    });

    this.router.post('/:instanceName', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const title = String(req.body?.title || '').trim();
      const description = String(req.body?.description || '').trim();
      const confirmationMessage = parseChatFormConfirmationMessage(req.body?.confirmationMessage);
      const fields = parseFields(req.body?.fields);
      const sections = parseChatFormSections(req.body?.sections);
      const mode =
        req.body?.mode === 'permanent'
          ? 'permanent'
          : req.body?.mode === 'single' || req.body?.mode == null
            ? 'single'
            : null;
      const contribution = parseContribution(req.body?.contribution);
      if (!confirmationMessage)
        return res.status(400).json(error('Informe uma mensagem de confirmação com até 500 caracteres'));
      if (!title || title.length > 120 || description.length > 1000 || !fields || !sections || !mode || !contribution)
        return res.status(400).json(error('Informe título e campos válidos'));
      if (!(await validContributionAccount(instance.id, contribution)))
        return res.status(400).json(error('Selecione uma conta Pix válida para este formulário'));
      const form = await prismaRepository.chatForm.create({
        data: {
          instanceId: instance.id,
          title,
          description: description || null,
          confirmationMessage,
          fields,
          sections,
          mode,
          publicToken: mode === 'permanent' ? randomBytes(24).toString('base64url') : null,
          contribution,
        },
      });
      return res.status(201).json(form);
    });

    this.router.put('/:instanceName/:formId', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const form = await prismaRepository.chatForm.findFirst({
        where: { id: req.params.formId, instanceId: instance.id },
      });
      if (!form) return res.status(404).json(error('Formulário não encontrado'));
      const title = String(req.body?.title || '').trim();
      const description = String(req.body?.description || '').trim();
      const confirmationMessage = parseChatFormConfirmationMessage(
        req.body?.confirmationMessage === undefined ? form.confirmationMessage : req.body.confirmationMessage,
      );
      const fields = parseFields(req.body?.fields);
      const sections = parseChatFormSections(req.body?.sections);
      const mode =
        req.body?.mode === 'permanent'
          ? 'permanent'
          : req.body?.mode === 'single' || req.body?.mode == null
            ? 'single'
            : null;
      const contribution = parseContribution(req.body?.contribution);
      if (!confirmationMessage)
        return res.status(400).json(error('Informe uma mensagem de confirmação com até 500 caracteres'));
      if (!title || title.length > 120 || description.length > 1000 || !fields || !sections || !mode || !contribution)
        return res.status(400).json(error('Informe título e campos válidos'));
      if (!(await validContributionAccount(instance.id, contribution)))
        return res.status(400).json(error('Selecione uma conta Pix válida para este formulário'));
      const updated = await prismaRepository.chatForm.update({
        where: { id: form.id },
        data: {
          title,
          description: description || null,
          confirmationMessage,
          fields,
          sections,
          mode,
          publicToken: mode === 'permanent' ? form.publicToken || randomBytes(24).toString('base64url') : null,
          contribution,
        },
      });
      return res.json(updated);
    });

    this.router.delete('/:instanceName/:formId', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const form = await prismaRepository.chatForm.findFirst({
        where: { id: req.params.formId, instanceId: instance.id },
        select: { id: true },
      });
      if (!form) return res.status(404).json(error('Formulário não encontrado'));
      await prismaRepository.chatForm.delete({ where: { id: form.id } });
      return res.status(204).send();
    });

    this.router.get('/:instanceName/:formId/submissions', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const form = await prismaRepository.chatForm.findFirst({
        where: { id: req.params.formId, instanceId: instance.id },
      });
      if (!form) return res.status(404).json(error('Formulário não encontrado'));
      const page = Number(req.query.page || 0);
      if (!Number.isInteger(page) || page < 0 || page > 100000) return res.status(400).json(error('Página inválida'));
      let rawOptions: unknown;
      try {
        rawOptions = req.query.options ? JSON.parse(String(req.query.options)) : undefined;
      } catch {
        return res.status(400).json(error('Filtros inválidos'));
      }
      const options = parseChatFormPdfOptions(form.fields, form.sections, rawOptions);
      if (!options) return res.status(400).json(error('Filtros inválidos'));
      const invites = await prismaRepository.chatFormInvite.findMany({
        where: { formId: form.id, submission: { is: chatFormSubmissionWhere(options) } },
        include: { submission: true },
        orderBy: { createdAt: 'desc' },
        skip: page * 20,
        take: 21,
      });
      const pageInvites = invites.slice(0, 20);
      const contacts = await prismaRepository.contact.findMany({
        where: { instanceId: instance.id, remoteJid: { in: pageInvites.map((invite) => invite.remoteJid) } },
        select: { remoteJid: true, pushName: true },
      });
      const names = new Map(contacts.map((contact) => [contact.remoteJid, contact.pushName]));
      const payments = await prismaRepository.pixPaymentLink.findMany({
        where: {
          instanceId: instance.id,
          id: { in: pageInvites.map((invite) => invite.submission?.paymentId).filter((id): id is string => !!id) },
        },
        select: { id: true, status: true, charge: true },
      });
      const paymentById = new Map(payments.map((payment) => [payment.id, payment]));
      return res.json({
        items: pageInvites.map((invite) => ({
          id: invite.submission!.id,
          remoteJid: invite.remoteJid,
          contactName:
            names.get(invite.remoteJid) ||
            (invite.remoteJid === 'manual' ? 'Link compartilhado' : invite.remoteJid.split('@')[0]),
          answers: invite.submission!.answers,
          section: invite.submission!.section,
          fields: invite.submission!.fields,
          payment: invite.submission!.paymentId ? paymentById.get(invite.submission!.paymentId) || null : null,
          createdAt: invite.submission!.createdAt,
        })),
        hasMore: invites.length > 20,
      });
    });

    this.router.put('/:instanceName/:formId/submissions/:submissionId', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const submission = await prismaRepository.chatFormSubmission.findFirst({
        where: {
          id: req.params.submissionId,
          invite: { form: { id: req.params.formId, instanceId: instance.id } },
        },
        include: { invite: { include: { form: true } } },
      });
      if (!submission) return res.status(404).json(error('Resposta não encontrada'));
      const answers = parseAnswers(submission.fields as FormField[], req.body?.answers);
      if (!answers) return res.status(400).json(error('Confira os campos da resposta'));
      const updated = await prismaRepository.chatFormSubmission.update({
        where: { id: submission.id },
        data: { answers },
      });
      return res.json(updated);
    });

    this.router.delete('/:instanceName/:formId/submissions/:submissionId', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const submission = await prismaRepository.chatFormSubmission.findFirst({
        where: {
          id: req.params.submissionId,
          invite: { form: { id: req.params.formId, instanceId: instance.id } },
        },
        select: { id: true },
      });
      if (!submission) return res.status(404).json(error('Resposta não encontrada'));
      await prismaRepository.chatFormSubmission.delete({ where: { id: submission.id } });
      return res.status(204).send();
    });

    this.router.get('/:instanceName/:formId/pdf', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const form = await prismaRepository.chatForm.findFirst({
        where: { id: req.params.formId, instanceId: instance.id },
      });
      if (!form) return res.status(404).json(error('Formulário não encontrado'));
      let rawOptions: unknown;
      try {
        rawOptions = req.query.options ? JSON.parse(String(req.query.options)) : undefined;
      } catch {
        return res.status(400).json(error('Filtros do PDF inválidos'));
      }
      const options = parseChatFormPdfOptions(form.fields, form.sections, rawOptions);
      if (!options) return res.status(400).json(error('Filtros do PDF inválidos'));
      const pdf = await renderChatFormPdf(form, options);
      res.set('Content-Type', 'application/pdf');
      res.set('Content-Disposition', `attachment; filename="respostas-${form.id}.pdf"`);
      res.set('Cache-Control', 'no-store');
      return res.send(pdf);
    });

    this.router.post('/:instanceName/:formId/link', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const form = await prismaRepository.chatForm.findFirst({
        where: { id: req.params.formId, instanceId: instance.id },
      });
      if (!form) return res.status(404).json(error('Formulário não encontrado'));
      const id = form.mode === 'permanent' ? form.publicToken! : randomBytes(24).toString('base64url');
      const url = publicUrl(req, id, form.title);
      if (!url) return res.status(400).json(error('Configure SERVER_URL com HTTPS para compartilhar formulários'));
      if (form.mode !== 'permanent')
        await prismaRepository.chatFormInvite.create({ data: { id, formId: form.id, remoteJid: 'manual' } });
      return res.status(201).json({ url, permanent: form.mode === 'permanent' });
    });

    this.router.get('/:instanceName/:formId/schedules', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const form = await prismaRepository.chatForm.findFirst({
        where: { id: req.params.formId, instanceId: instance.id },
      });
      if (!form) return res.status(404).json(error('Formulário não encontrado'));
      return res.json(
        await prismaRepository.chatFormPdfSchedule.findMany({
          where: { formId: form.id },
          orderBy: { runAt: 'desc' },
          take: 100,
        }),
      );
    });

    this.router.post('/:instanceName/:formId/schedules', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const form = await prismaRepository.chatForm.findFirst({
        where: { id: req.params.formId, instanceId: instance.id },
      });
      if (!form) return res.status(404).json(error('Formulário não encontrado'));
      const remoteJids = Array.isArray(req.body?.remoteJids) ? req.body.remoteJids : [req.body?.remoteJid];
      const runAt = new Date(req.body?.runAt);
      const recurrence = req.body?.recurrence || 'once';
      if (
        !Array.isArray(remoteJids) ||
        !remoteJids.length ||
        remoteJids.length > 20 ||
        remoteJids.some((jid) => typeof jid !== 'string' || !/^\d{8,15}@s\.whatsapp\.net$/.test(jid)) ||
        new Set(remoteJids).size !== remoteJids.length ||
        !['once', 'daily', 'weekly', 'monthly'].includes(recurrence) ||
        !Number.isFinite(runAt.getTime()) ||
        runAt.getTime() < Date.now() + 60_000 ||
        runAt.getTime() > Date.now() + 365 * 24 * 3600_000
      )
        return res.status(400).json(error('Informe contato, data e horário futuros válidos'));
      const options = parseChatFormPdfOptions(form.fields, form.sections, req.body?.options);
      if (!options) return res.status(400).json(error('Filtros do PDF inválidos'));
      const setting = await prismaRepository.setting.findUnique({
        where: { instanceId: instance.id },
        select: { officeTimezone: true },
      });
      const scheduledOptions = chatFormPdfOptionsForRun(
        form.fields as FormField[],
        options,
        recurrence,
        runAt,
        setting?.officeTimezone || 'America/Belem',
      );
      const jobs = await prismaRepository.$transaction(
        remoteJids.map((remoteJid: string) =>
          prismaRepository.chatFormPdfSchedule.create({
            data: {
              formId: form.id,
              remoteJid,
              runAt,
              options: scheduledOptions,
              recurrence,
              anchorDay: runAt.getUTCDate(),
            },
          }),
        ),
      );
      return res.status(201).json({ jobs });
    });

    this.router.put('/:instanceName/:formId/schedules/:scheduleId', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const form = await prismaRepository.chatForm.findFirst({
        where: { id: req.params.formId, instanceId: instance.id },
      });
      if (!form) return res.status(404).json(error('Formulário não encontrado'));
      const remoteJid = req.body?.remoteJid;
      const runAt = new Date(req.body?.runAt);
      const recurrence = req.body?.recurrence;
      if (
        typeof remoteJid !== 'string' ||
        !/^\d{8,15}@s\.whatsapp\.net$/.test(remoteJid) ||
        !['once', 'daily', 'weekly', 'monthly'].includes(recurrence) ||
        !Number.isFinite(runAt.getTime()) ||
        runAt.getTime() < Date.now() + 60_000 ||
        runAt.getTime() > Date.now() + 365 * 24 * 3600_000
      )
        return res.status(400).json(error('Informe contato, data e horário futuros válidos'));
      const options = parseChatFormPdfOptions(form.fields, form.sections, req.body?.options);
      if (!options) return res.status(400).json(error('Filtros do PDF inválidos'));
      const setting = await prismaRepository.setting.findUnique({
        where: { instanceId: instance.id },
        select: { officeTimezone: true },
      });
      const scheduledOptions = chatFormPdfOptionsForRun(
        form.fields as FormField[],
        options,
        recurrence,
        runAt,
        setting?.officeTimezone || 'America/Belem',
      );
      const updated = await prismaRepository.chatFormPdfSchedule.updateMany({
        where: { id: req.params.scheduleId, formId: form.id, status: 'queued' },
        data: {
          remoteJid,
          runAt,
          recurrence,
          anchorDay: runAt.getUTCDate(),
          options: scheduledOptions,
        },
      });
      return updated.count
        ? res.status(204).send()
        : res.status(409).json(error('Programação não encontrada ou já iniciada'));
    });

    this.router.delete('/:instanceName/:formId/schedules/:scheduleId/remove', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const removed = await prismaRepository.chatFormPdfSchedule.deleteMany({
        where: {
          id: req.params.scheduleId,
          formId: req.params.formId,
          form: { instanceId: instance.id },
          status: { in: ['queued', 'sent', 'failed', 'uncertain', 'cancelled'] },
        },
      });
      return removed.count
        ? res.status(204).send()
        : res.status(409).json(error('Programação não encontrada ou em envio'));
    });

    this.router.delete('/:instanceName/:formId/schedules/history', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const form = await prismaRepository.chatForm.findFirst({
        where: { id: req.params.formId, instanceId: instance.id },
        select: { id: true },
      });
      if (!form) return res.status(404).json(error('Formulário não encontrado'));
      const deleted = await prismaRepository.chatFormPdfSchedule.deleteMany({
        where: { formId: form.id, status: { in: ['sent', 'failed', 'uncertain', 'cancelled'] } },
      });
      return res.json({ deleted: deleted.count });
    });

    this.router.delete('/:instanceName/:formId/schedules/:scheduleId', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const cancelled = await prismaRepository.chatFormPdfSchedule.updateMany({
        where: {
          id: req.params.scheduleId,
          formId: req.params.formId,
          form: { instanceId: instance.id },
          status: 'queued',
        },
        data: { status: 'cancelled' },
      });
      return cancelled.count
        ? res.status(204).send()
        : res.status(409).json(error('Agendamento não encontrado ou já iniciado'));
    });

    this.router.post('/:instanceName/:formId/invite', authGuard.apikey, enforceDeskAssignment, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const form = await prismaRepository.chatForm.findFirst({
        where: { id: req.params.formId, instanceId: instance.id },
      });
      if (!form) return res.status(404).json(error('Formulário não encontrado'));
      const remoteJid = String(req.body?.remoteJid || '');
      if (!/^\d{8,15}@s\.whatsapp\.net$/.test(remoteJid))
        return res.status(400).json(error('Selecione um contato válido'));
      const id = randomBytes(24).toString('base64url');
      const url = publicUrl(req, id, form.title);
      if (!url) return res.status(400).json(error('Configure SERVER_URL com HTTPS para enviar formulários'));
      const principal = getManagerPrincipal(req);
      await prismaRepository.chatFormInvite.create({
        data: { id, formId: form.id, remoteJid, senderUserId: principal?.userId || null },
      });
      return res.status(201).json({ url });
    });
  }
}
