import type { PrismaRepository } from '@api/repository/repository.service';
import { sendMessageController } from '@api/server.module';
import { enforceDeskAssignment } from '@api/services/desk.service';
import { createExternalCharge, externalProviders, testExternal } from '@api/services/external-pix.service';
import { getManagerPrincipal } from '@api/services/manager-saas.service';
import { publicCompanyBrand } from '@api/services/public-company-brand.service';
import {
  clearSicoobToken,
  createSicoobCharge,
  decryptSicoobSecret,
  encryptSecret,
  reconcileSicoobPayment,
  registerSicoobWebhook,
  SicoobError,
  testSicoobConfiguration,
  validateCertificates,
  validateSicoobUrl,
} from '@api/services/sicoob-pix.service';
import { Auth, configService } from '@config/env.config';
import {
  addDiagnosticEvent,
  type DiagnosticCase,
  diagnosticCases,
  diagnosticTitle,
  getDiagnostic,
  parseDiagnosticOptions,
  startDiagnostic,
} from '@utils/interactive-diagnostics';
import { createPixCharge, PixCharge, PixRequestError } from '@utils/pix';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Router } from 'express';
import multer from 'multer';

type ChargeToken = PixCharge & { instanceName: string };

const sign = (payload: string, instanceToken: string) =>
  createHmac('sha256', `${configService.get<Auth>('AUTHENTICATION').API_KEY.KEY}:${instanceToken}`)
    .update(payload)
    .digest('base64url');

const certificateUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024, files: 3 },
});
const asyncRoute =
  (handler: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) =>
    handler(req, res).catch(next);

export class PixRouter {
  public readonly router = Router();

  constructor(
    private readonly repository: PrismaRepository,
    auth: RequestHandler,
  ) {
    const adminInstance = async (req: Request) => {
      const principal = getManagerPrincipal(req);
      if (!principal || principal.role === 'user') throw new SicoobError('Acesso restrito ao administrador', 403);
      const instance = await this.repository.instance.findFirst({
        where: { name: req.params.instanceName, companyId: principal.companyId },
      });
      if (!instance) throw new SicoobError('Instância não encontrada', 404);
      return instance;
    };
    this.router.post(
      '/diagnostics/:instanceName',
      auth,
      asyncRoute(async (req, res) => {
        const instance = await adminInstance(req);
        if (instance.integration !== 'WHATSAPP-BAILEYS')
          throw new SicoobError('Diagnóstico disponível apenas para Baileys');
        const { number, scenario, envelope } = req.body || {};
        if (
          typeof number !== 'string' ||
          !/^\d{8,15}$/.test(number) ||
          typeof scenario !== 'string' ||
          !Object.prototype.hasOwnProperty.call(diagnosticCases, scenario) ||
          !['wrapped', 'direct'].includes(envelope)
        )
          throw new SicoobError('Dados do teste inválidos');
        const options = parseDiagnosticOptions(req.body?.options);
        if (!options) throw new SicoobError('Parâmetros de diagnóstico inválidos');
        const run = startDiagnostic(instance.id, scenario as DiagnosticCase, envelope, options);
        if (!run) throw new SicoobError('Limite de testes atingido. Tente novamente mais tarde.', 429);
        try {
          await sendMessageController.sendButtons(
            { instanceName: instance.name },
            {
              number,
              title: diagnosticTitle(run.id),
              description: 'TESTE TÉCNICO — não é uma cobrança. Não realize pagamentos.',
              diagnosticId: run.id,
              buttons: diagnosticCases[scenario as DiagnosticCase].map((type) =>
                type === 'copy'
                  ? {
                      type: 'copy' as const,
                      displayText: 'Copiar código de teste',
                      copyCode:
                        options.copyPayload === 'emv'
                          ? createPixCharge({
                              key: 'diagnostico@example.invalid',
                              amount: '1.00',
                              merchantName: 'TESTE NAO PAGAR',
                              merchantCity: 'BELEM',
                            }).code
                          : 'CLOUDBR-TESTE-SEM-VALOR',
                    }
                  : { type: 'url' as const, displayText: 'Abrir link de teste', url: 'https://example.com/' },
              ),
            },
          );
        } catch {
          addDiagnosticEvent(run, 'send-error');
        }
        res.json(run);
      }),
    );
    this.router.get(
      '/diagnostics/:instanceName/:runId',
      auth,
      asyncRoute(async (req, res) => {
        const instance = await adminInstance(req);
        const run = getDiagnostic(instance.id, req.params.runId);
        if (!run) throw new SicoobError('Teste expirado ou não encontrado', 404);
        res.json(run);
      }),
    );
    this.router.get(
      '/providers/:instanceName',
      auth,
      asyncRoute(async (req, res) => {
        const instance = await adminInstance(req);
        const preference = await this.repository.pixProviderPreference.findUnique({
          where: { instanceId: instance.id },
        });
        const accounts = await this.repository.externalPixAccount.findMany({
          where: { instanceId: instance.id },
          select: { id: true, provider: true, accountName: true, merchantName: true, selected: true },
        });
        res.json({ provider: preference?.provider || 'sicoob', accounts });
      }),
    );
    this.router.post(
      '/providers/:instanceName',
      auth,
      asyncRoute(async (req, res) => {
        const instance = await adminInstance(req);
        const { provider } = req.body;
        if (!['sicoob', ...externalProviders].includes(provider)) throw new SicoobError('Provedor inválido');
        const ready =
          provider === 'sicoob'
            ? await this.repository.sicoobPixConfig.count({ where: { instanceId: instance.id, selected: true } })
            : await this.repository.externalPixAccount.count({
                where: { instanceId: instance.id, provider, selected: true },
              });
        if (!ready) throw new SicoobError('Configure uma conta primeiro');
        await this.repository.pixProviderPreference.upsert({
          where: { instanceId: instance.id },
          create: { instanceId: instance.id, provider },
          update: { provider },
        });
        res.json({ saved: true });
      }),
    );
    this.router.post(
      '/accounts/:instanceName',
      auth,
      asyncRoute(async (req, res) => {
        const instance = await adminInstance(req);
        const { id, provider, accountName, merchantName, credential } = req.body;
        if (
          !externalProviders.includes(provider) ||
          typeof accountName !== 'string' ||
          !accountName.trim() ||
          accountName.length > 100 ||
          typeof merchantName !== 'string' ||
          !merchantName.trim() ||
          merchantName.length > 100
        )
          throw new SicoobError('Dados da conta inválidos');
        const previous =
          typeof id === 'string'
            ? await this.repository.externalPixAccount.findFirst({ where: { id, instanceId: instance.id, provider } })
            : null;
        if (id && !previous) throw new SicoobError('Conta não encontrada', 404);
        if (previous && credential) throw new SicoobError('Para trocar credenciais, cadastre uma nova conta');
        if (!previous && (typeof credential !== 'string' || !credential.trim() || credential.length > 1000))
          throw new SicoobError('Informe a credencial');
        const selected = !(await this.repository.externalPixAccount.count({
          where: { instanceId: instance.id, provider, selected: true },
        }));
        const account = previous
          ? { ...previous, accountName, merchantName }
          : {
              id: randomBytes(16).toString('hex'),
              instanceId: instance.id,
              provider,
              accountName,
              merchantName,
              credential: encryptSecret(credential.trim()),
              selected,
            };
        try {
          await testExternal(account);
        } catch {
          throw new SicoobError('Falha na autenticação do provedor', 502);
        }
        await this.repository.externalPixAccount.upsert({
          where: { id: account.id },
          create: account,
          update: { accountName, merchantName },
        });
        res.json({ saved: true });
      }),
    );
    this.router.post(
      '/accounts/:instanceName/select',
      auth,
      asyncRoute(async (req, res) => {
        const instance = await adminInstance(req);
        const account = await this.repository.externalPixAccount.findFirst({
          where: { id: typeof req.body.id === 'string' ? req.body.id : '', instanceId: instance.id },
        });
        if (!account) throw new SicoobError('Conta não encontrada', 404);
        await this.repository.$transaction([
          this.repository.externalPixAccount.updateMany({
            where: { instanceId: instance.id, provider: account.provider, selected: true },
            data: { selected: false },
          }),
          this.repository.externalPixAccount.update({ where: { id: account.id }, data: { selected: true } }),
        ]);
        res.json({ selected: true });
      }),
    );
    this.router.post(
      '/accounts/:instanceName/test',
      auth,
      asyncRoute(async (req, res) => {
        const instance = await adminInstance(req);
        const account = await this.repository.externalPixAccount.findFirst({
          where: { id: typeof req.body.id === 'string' ? req.body.id : '', instanceId: instance.id },
        });
        if (!account) throw new SicoobError('Conta não encontrada', 404);
        try {
          await testExternal(account);
        } catch {
          throw new SicoobError('Falha na autenticação do provedor', 502);
        }
        res.json({ connected: true });
      }),
    );

    this.router.get(
      '/sicoob-settings/:instanceName',
      auth,
      asyncRoute(async (req, res) => {
        const principal = getManagerPrincipal(req);
        if (!principal || principal.role === 'user') throw new SicoobError('Acesso restrito ao administrador', 403);
        const instance = await this.repository.instance.findFirst({
          where: { name: req.params.instanceName, companyId: principal.companyId },
        });
        if (!instance) throw new SicoobError('Instância não encontrada', 404);
        const accounts = await this.repository.sicoobPixConfig.findMany({
          where: { instanceId: instance.id },
          orderBy: { id: 'asc' },
        });
        if (req.query.list === 'true') {
          res.json(accounts.map(({ id, accountName, selected }) => ({ id, accountName, selected })));
          return;
        }
        const settings = accounts.find((item) =>
          req.query.accountId ? item.id === req.query.accountId : item.selected,
        );
        res.json(
          settings
            ? {
                id: settings.id,
                accountName: settings.accountName,
                selected: settings.selected,
                clientId: settings.clientId,
                pixKey: settings.pixKey,
                merchantName: settings.merchantName,
                merchantCity: settings.merchantCity,
                tokenUrl: settings.tokenUrl,
                apiUrl: settings.apiUrl,
                sandboxMode: settings.sandboxMode,
                expiresIn: settings.expiresIn,
                hasCert: true,
                hasKey: true,
                hasCa: Boolean(settings.caPem),
                hasClientSecret: Boolean(settings.clientSecret),
              }
            : null,
        );
      }),
    );

    this.router.post(
      '/sicoob-settings/:instanceName',
      auth,
      certificateUpload.fields([
        { name: 'cert', maxCount: 1 },
        { name: 'key', maxCount: 1 },
        { name: 'ca', maxCount: 1 },
      ]),
      asyncRoute(async (req, res) => {
        const principal = getManagerPrincipal(req);
        if (!principal || principal.role === 'user') throw new SicoobError('Acesso restrito ao administrador', 403);
        const instance = await this.repository.instance.findFirst({
          where: { name: req.params.instanceName, companyId: principal.companyId },
        });
        if (!instance) throw new SicoobError('Instância não encontrada', 404);
        const accountId = typeof req.body.accountId === 'string' ? req.body.accountId : '';
        const previous =
          accountId === 'new'
            ? null
            : await this.repository.sicoobPixConfig.findFirst({
                where: { instanceId: instance.id, ...(accountId ? { id: accountId } : { selected: true }) },
              });
        if (accountId && accountId !== 'new' && !previous) throw new SicoobError('Conta não encontrada', 404);
        const value = (key: string, max: number) => {
          const field = req.body[key];
          if (typeof field !== 'string' || !field.trim() || field.length > max)
            throw new SicoobError(`Campo ${key} inválido`);
          return field.trim();
        };
        const clientId = value('clientId', 255);
        const pixKey = value('pixKey', 77);
        const merchantName = value('merchantName', 100);
        const merchantCity = value('merchantCity', 100);
        const tokenUrl = validateSicoobUrl(value('tokenUrl', 500));
        const apiUrl = validateSicoobUrl(value('apiUrl', 500));
        const sandboxMode = req.body.sandboxMode === 'true';
        const expiresIn = Number(req.body.expiresIn);
        if (!Number.isInteger(expiresIn) || expiresIn < 60 || expiresIn > 86400)
          throw new SicoobError('Prazo da cobrança inválido');
        const clientSecret = req.body.clientSecret
          ? encryptSecret(value('clientSecret', 500))
          : previous?.clientSecret || '';
        const files = (req as Request & { files?: Record<string, Array<{ buffer: Buffer }>> }).files;
        const pem = (key: 'cert' | 'key' | 'ca') => files?.[key]?.[0]?.buffer.toString('utf8').trim();
        const cert = pem('cert');
        const key = pem('key');
        const ca = pem('ca');
        const certPem = cert ? encryptSecret(cert) : previous?.certPem;
        const keyPem = key ? encryptSecret(key) : previous?.keyPem;
        const caPem = ca ? encryptSecret(ca) : previous?.caPem;
        if (!certPem || !keyPem) throw new SicoobError('Envie certificado PEM e chave privada PEM');
        if (cert || key || ca) {
          validateCertificates(
            cert || decryptSicoobSecret(certPem),
            key || decryptSicoobSecret(keyPem),
            ca || (caPem ? decryptSicoobSecret(caPem) : undefined),
          );
        }
        const accountName = req.body.accountName
          ? value('accountName', 100)
          : previous?.accountName || 'Conta principal';
        const id = previous?.id || randomBytes(16).toString('hex');
        const selected = !(await this.repository.sicoobPixConfig.count({
          where: { instanceId: instance.id, selected: true },
        }));
        const saved = await this.repository.sicoobPixConfig.upsert({
          where: { id },
          create: {
            id,
            accountName,
            selected,
            instanceId: instance.id,
            clientId,
            clientSecret,
            pixKey,
            merchantName,
            merchantCity,
            tokenUrl,
            apiUrl,
            sandboxMode,
            expiresIn,
            certPem,
            keyPem,
            caPem,
            webhookSecret: randomBytes(32).toString('hex'),
          },
          update: {
            accountName,
            clientId,
            clientSecret,
            pixKey,
            merchantName,
            merchantCity,
            tokenUrl,
            apiUrl,
            sandboxMode,
            expiresIn,
            certPem,
            keyPem,
            caPem,
          },
        });
        clearSicoobToken(saved.id);
        const baseUrl = configService.get('SERVER').URL || `${req.protocol}://${req.get('host')}`;
        let webhookRegistered = false;
        try {
          await registerSicoobWebhook(saved, baseUrl);
          webhookRegistered = true;
        } catch {
          // Reconciliation polling remains active when webhook registration is unavailable.
        }
        res.json({ saved: true, webhookRegistered, id: saved.id });
      }),
    );

    this.router.post(
      '/sicoob-settings/:instanceName/select',
      auth,
      asyncRoute(async (req, res) => {
        const principal = getManagerPrincipal(req);
        if (!principal || principal.role === 'user') throw new SicoobError('Acesso restrito ao administrador', 403);
        const instance = await this.repository.instance.findFirst({
          where: { name: req.params.instanceName, companyId: principal.companyId },
        });
        if (!instance) throw new SicoobError('Instância não encontrada', 404);
        const id = req.body?.accountId;
        if (typeof id !== 'string') throw new SicoobError('Conta inválida');
        const account = await this.repository.sicoobPixConfig.findFirst({ where: { id, instanceId: instance.id } });
        if (!account) throw new SicoobError('Conta não encontrada', 404);
        await this.repository.$transaction([
          this.repository.sicoobPixConfig.updateMany({
            where: { instanceId: instance.id, selected: true },
            data: { selected: false },
          }),
          this.repository.sicoobPixConfig.update({ where: { id }, data: { selected: true } }),
        ]);
        res.json({ selected: true });
      }),
    );

    this.router.post(
      '/sicoob-settings/:instanceName/test',
      auth,
      asyncRoute(async (req, res) => {
        const principal = getManagerPrincipal(req);
        if (!principal || principal.role === 'user') throw new SicoobError('Acesso restrito ao administrador', 403);
        const instance = await this.repository.instance.findFirst({
          where: { name: req.params.instanceName, companyId: principal.companyId },
        });
        if (!instance) throw new SicoobError('Instância não encontrada', 404);
        const config = await this.repository.sicoobPixConfig.findFirst({
          where: {
            instanceId: instance.id,
            ...(typeof req.body?.accountId === 'string' ? { id: req.body.accountId } : { selected: true }),
          },
        });
        if (!config) throw new SicoobError('Configure o Sicoob primeiro');
        try {
          await testSicoobConfiguration(config);
        } catch {
          throw new SicoobError('Falha na autenticação Sicoob. Verifique credenciais, certificados e URLs.', 502);
        }
        res.json({ connected: true });
      }),
    );

    this.router.post(
      '/sicoob-webhook/:instanceId/:secret',
      asyncRoute(async (req, res) => {
        const config = await this.repository.sicoobPixConfig.findFirst({
          where: { instanceId: req.params.instanceId, webhookSecret: req.params.secret },
        });
        if (!config || config.webhookSecret !== req.params.secret) throw new SicoobError('Webhook inválido', 404);
        const pix = Array.isArray(req.body?.pix) ? req.body.pix.slice(0, 20) : [];
        const txids = pix
          .map((item: { txid?: unknown }) => item.txid)
          .filter((value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9]{26,35}$/.test(value));
        const payments = await this.repository.pixPaymentLink.findMany({
          where: { instanceId: config.instanceId, provider: 'sicoob', txid: { in: txids }, notifiedAt: null },
        });
        await Promise.allSettled(payments.map(reconcileSicoobPayment));
        res.sendStatus(204);
      }),
    );

    this.router.post(
      '/create-sicoob/:instanceName',
      auth,
      enforceDeskAssignment,
      asyncRoute(async (req, res) => {
        const instance = await this.repository.instance.findUnique({ where: { name: req.params.instanceName } });
        if (!instance || instance.integration !== 'WHATSAPP-BAILEYS')
          throw new SicoobError('A cobrança Sicoob requer uma instância WhatsApp Baileys');
        const remoteJid = req.body?.remoteJid;
        const amount = req.body?.amount;
        const description = req.body?.description || '';
        const rawTitle = req.body?.title;
        if (
          rawTitle !== undefined &&
          (typeof rawTitle !== 'string' || !rawTitle.trim() || rawTitle.trim().length > 60 || /[\r\n]/.test(rawTitle))
        )
          throw new SicoobError('Informe um título válido de até 60 caracteres');
        const title = typeof rawTitle === 'string' ? rawTitle.trim() : 'Cobrança Pix';
        if (typeof remoteJid !== 'string' || typeof amount !== 'string' || typeof description !== 'string')
          throw new SicoobError('Dados da cobrança inválidos');
        const baseUrl = configService.get('SERVER').URL || `${req.protocol}://${req.get('host')}`;
        const preference = await this.repository.pixProviderPreference.findUnique({
          where: { instanceId: instance.id },
        });
        const provider = preference?.provider || 'sicoob';
        const result =
          provider === 'sicoob'
            ? await createSicoobCharge(instance, remoteJid, amount, description, baseUrl, title)
            : await createExternalCharge(
                instance,
                provider,
                remoteJid,
                amount,
                description,
                baseUrl,
                req.body.payerEmail,
                title,
              );
        res.status(201).json(result);
      }),
    );

    this.router.post('/create/:instanceName', auth, async (req, res) => {
      const instance = await this.repository.instance.findUnique({ where: { name: req.params.instanceName } });
      if (!instance?.token || instance.integration !== 'WHATSAPP-BAILEYS') {
        throw new PixRequestError('A cobrança Pix está disponível para instâncias WhatsApp Baileys');
      }
      const charge = createPixCharge(req.body);
      const baseUrl = configService.get('SERVER').URL || `${req.protocol}://${req.get('host')}`;
      const id = randomBytes(16).toString('base64url');
      const paymentUrl = new URL(`/manager/payment/${instance.id}/${id}`, baseUrl).toString();
      const paymentHost = new URL(paymentUrl);
      if (paymentHost.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(paymentHost.hostname)) {
        throw new PixRequestError('Configure SERVER_URL com HTTPS para enviar cobranças Pix');
      }
      await this.repository.pixPaymentLink.create({
        data: { id, instanceId: instance.id, charge },
      });
      res.status(201).json({ ...charge, paymentUrl });
    });

    this.router.get('/:instanceId/:id', async (req, res) => {
      if (!/^[A-Za-z0-9_-]{22}$/.test(req.params.id)) throw new PixRequestError('Link de pagamento inválido');
      const instance = await this.repository.instance.findUnique({ where: { id: req.params.instanceId } });
      if (!instance) throw new PixRequestError('Link de pagamento inválido');
      const payment = await this.repository.pixPaymentLink.findFirst({
        where: { id: req.params.id, instanceId: instance.id },
      });
      if (!payment) throw new PixRequestError('Link de pagamento inválido');
      res.set('Cache-Control', 'no-store');
      res.json({
        ...(payment.charge as object),
        companyBrand: await publicCompanyBrand(this.repository, instance.id),
        provider: payment.provider,
        status: payment.status,
        paidAt: payment.paidAt,
        endToEndId: payment.endToEndId,
        receiptSent: Boolean(payment.notifiedAt),
        isFormContribution: payment.remoteJid === 'form@public',
      });
    });

    this.router.get('/:token', async (req, res) => {
      const [payload, signature] = req.params.token.split('.');
      if (!payload || !signature || payload.length > 2000 || signature.length > 100) {
        throw new PixRequestError('Link de pagamento inválido');
      }
      let charge: ChargeToken;
      try {
        charge = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      } catch {
        throw new PixRequestError('Link de pagamento inválido');
      }
      if (
        typeof charge?.instanceName !== 'string' ||
        !charge.instanceName ||
        charge.instanceName.length > 100 ||
        typeof charge.code !== 'string'
      ) {
        throw new PixRequestError('Link de pagamento inválido');
      }
      const instance = await this.repository.instance.findUnique({ where: { name: charge.instanceName } });
      if (!instance?.token) throw new PixRequestError('Link de pagamento inválido');
      const expected = Buffer.from(sign(payload, instance.token));
      const received = Buffer.from(signature);
      if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
        throw new PixRequestError('Assinatura da cobrança inválida');
      }
      res.set('Cache-Control', 'no-store');
      res.json({
        companyBrand: await publicCompanyBrand(this.repository, instance.id),
        key: charge.key,
        code: charge.code,
        amount: charge.amount,
        merchantName: charge.merchantName,
        merchantCity: charge.merchantCity,
        description: charge.description,
        txid: charge.txid,
      });
    });
  }
}
