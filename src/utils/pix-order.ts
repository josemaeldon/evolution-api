type PixOrder = { referenceId: string; amount: string; merchantName: string; key?: string };

// Do not fabricate a Pix key when the provider only returns a dynamic EMV payload.
function keyType(key: string) {
  if (/^\+\d{10,15}$/.test(key)) return 'PHONE';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key)) return 'EMAIL';
  if (/^\d{11}$/.test(key)) return 'CPF';
  if (/^\d{14}$/.test(key)) return 'CNPJ';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) return 'EVP';
  return undefined;
}

export function buildPixOrderParameters(charge: PixOrder, title: string, code: string, paymentUrl: string) {
  if (!/^\d{1,8}\.\d{2}$/.test(charge.amount) || Number(charge.amount) <= 0 || !code)
    throw new Error('Dados da cobrança Pix inválidos');
  const amount = { value: Math.round(Number(charge.amount) * 100), offset: 100 };
  const type = charge.key ? keyType(charge.key) : undefined;
  return {
    reference_id: charge.referenceId,
    type: 'digital-goods',
    payment_type: 'br',
    currency: 'BRL',
    total_amount: amount,
    payment_settings: [
      { type: 'pix_dynamic_code', pix_dynamic_code: {
        code, merchant_name: charge.merchantName,
        ...(type ? { key: charge.key, key_type: type } : {}),
      } },
      { type: 'payment_link', payment_link: { uri: paymentUrl } },
    ],
    order: {
      status: 'pending',
      subtotal: amount,
      items: [{ retailer_id: charge.referenceId, name: title, amount, quantity: 1 }],
    },
  };
}
