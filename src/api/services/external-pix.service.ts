import { prismaRepository, sendMessageController } from '@api/server.module';
import { pixPaymentAction } from '@api/services/cloudbr-interactive.logic';
import { ExternalPixAccount, PixPaymentLink } from '@prisma/client';
import axios from 'axios';
import { randomBytes } from 'crypto';

import { decryptSicoobSecret, SicoobError } from './sicoob-pix.service';

export const externalProviders = ['stripe', 'mercadopago'];
export function externalLabel(provider: string) {
  return provider === 'stripe' ? 'Stripe' : 'Mercado Pago';
}
function client(account: ExternalPixAccount) {
  return axios.create({
    baseURL: account.provider === 'stripe' ? 'https://api.stripe.com/v1' : 'https://api.mercadopago.com',
    headers: { Authorization: 'Bearer ' + decryptSicoobSecret(account.credential) },
    timeout: 15000,
    maxRedirects: 0,
  });
}
export async function testExternal(account: ExternalPixAccount) {
  await client(account).get(account.provider === 'stripe' ? '/account' : '/users/me');
}
export async function createExternalCharge(
  instance: { id: string; name: string },
  provider: string,
  remoteJid: string,
  amount: string,
  description: string,
  baseUrl: string,
  payerEmail: unknown,
  title = 'Cobrança Pix',
  sendToWhatsapp = true,
  accountId?: string,
) {
  if (
    !/^\d{1,8}\.\d{2}$/.test(amount) ||
    Number(amount) <= 0 ||
    (sendToWhatsapp ? !/^\d{8,20}@s\.whatsapp\.net$/.test(remoteJid) : remoteJid !== 'form@public') ||
    description.length > 140
  )
    throw new SicoobError('Dados da cobrança inválidos');
  if (typeof payerEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payerEmail) || payerEmail.length > 254)
    throw new SicoobError('Informe o e-mail válido do pagador');
  const host = new URL(baseUrl);
  if (host.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(host.hostname))
    throw new SicoobError('Configure SERVER_URL com HTTPS');
  const account = await prismaRepository.externalPixAccount.findFirst({
    where: { instanceId: instance.id, provider, ...(accountId ? { id: accountId } : { selected: true }) },
  });
  if (!account) throw new SicoobError('Selecione uma conta para gerar Pix');
  const id = randomBytes(16).toString('base64url');
  const cents = Math.round(Number(amount) * 100);
  let txid: string, code: string, expiresAt: string;
  try {
    if (provider === 'stripe') {
      const form = new URLSearchParams({
        amount: String(cents),
        currency: 'brl',
        'payment_method_types[]': 'pix',
        'payment_method_data[type]': 'pix',
        'payment_method_data[billing_details][email]': payerEmail,
        confirm: 'true',
        'payment_method_options[pix][expires_after_seconds]': '3600',
        'metadata[cloudbr_id]': id,
      });
      if (description) form.set('description', description);
      const { data } = await client(account).post('/payment_intents', form.toString(), {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': id },
      });
      txid = String(data.id || '');
      code = data.next_action?.pix_display_qr_code?.data;
      expiresAt = new Date(
        (data.next_action?.pix_display_qr_code?.expires_at || Math.floor(Date.now() / 1000) + 3600) * 1000,
      ).toISOString();
    } else {
      expiresAt = new Date(Date.now() + 3600000).toISOString();
      const { data } = await client(account).post(
        '/v1/payments',
        {
          transaction_amount: Number(amount),
          payment_method_id: 'pix',
          payer: { email: payerEmail },
          description: description || 'Cobrança Pix',
          external_reference: id,
          date_of_expiration: expiresAt,
        },
        { headers: { 'X-Idempotency-Key': id } },
      );
      txid = String(data.id || '');
      code = data.point_of_interaction?.transaction_data?.qr_code;
    }
  } catch {
    throw new SicoobError('Não foi possível gerar Pix em ' + externalLabel(provider), 502);
  }
  if (!txid || txid.length > 35 || !code) throw new SicoobError('O provedor retornou uma cobrança incompleta', 502);
  const paymentUrl = new URL('/manager/payment/' + instance.id + '/' + id, host).toString();
  const charge = {
    key: '',
    code,
    amount,
    merchantName: account.merchantName,
    merchantCity: '',
    description,
    txid,
    expiresAt,
  };
  await prismaRepository.pixPaymentLink.create({
    data: { id, instanceId: instance.id, provider, accountId: account.id, txid, remoteJid, charge },
  });
  if (sendToWhatsapp)
    await sendMessageController.sendButtons(
      { instanceName: instance.name },
      {
        number: remoteJid.split('@')[0],
        title,
        description: ['Valor: R$ ' + amount.replace('.', ','), description].filter(Boolean).join('\n'),
        buttons: pixPaymentAction(paymentUrl),
      },
    );
  return { id, txid, paymentUrl, amount, code };
}
export async function reconcileExternal(payment: PixPaymentLink) {
  if (!payment.accountId || !payment.txid || payment.notifiedAt) return;
  const account = await prismaRepository.externalPixAccount.findFirst({
    where: { id: payment.accountId, instanceId: payment.instanceId, provider: payment.provider },
  });
  if (!account) return;
  const charge = payment.charge as { amount: string };
  const { data } = await client(account).get(
    (payment.provider === 'stripe' ? '/payment_intents/' : '/v1/payments/') + encodeURIComponent(payment.txid),
  );
  const paid =
    payment.provider === 'stripe'
      ? data.status === 'succeeded' &&
        data.currency === 'brl' &&
        data.amount_received === Math.round(Number(charge.amount) * 100) &&
        data.metadata?.cloudbr_id === payment.id
      : data.status === 'approved' &&
        data.currency_id === 'BRL' &&
        Number(data.transaction_amount) === Number(charge.amount) &&
        data.external_reference === payment.id;
  if (!paid || String(data.id) !== payment.txid) return;
  await prismaRepository.pixPaymentLink.updateMany({
    where: { id: payment.id, instanceId: payment.instanceId, status: 'pending' },
    data: { status: 'paid', paidAt: new Date() },
  });
}
