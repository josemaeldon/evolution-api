// Shared by the legacy and the VoIP-capable socket. Keep the validated CloudBR
// native flow envelope and exactly one biz node on the raw relay path.
export function nativeButtonParameters(button: {
  type: string;
  displayText?: string;
  id?: string;
  url?: string;
  copyCode?: string;
}) {
  switch (button.type) {
    case 'url':
      return JSON.stringify({ display_text: button.displayText, url: button.url, merchant_url: button.url });
    case 'reply':
      return JSON.stringify({ display_text: button.displayText, id: button.id });
    case 'copy':
      return JSON.stringify({ display_text: button.displayText, copy_code: button.copyCode });
    default:
      throw new Error('Unsupported native button');
  }
}

type RelayNode = { tag: string; attrs: Record<string, string>; content?: RelayNode[] };
export function nativeInteractiveRelayNodes(includeBotNode = false, flowName = 'mixed'): RelayNode[] {
  const attrs: Record<string, string> = {};
  const result: RelayNode[] = [];
  const content: RelayNode[] = [
    {
      tag: 'interactive',
      attrs: { type: 'native_flow', v: '1' },
      content: [{ tag: 'native_flow', attrs: { v: '9', name: flowName } }],
    },
  ];
  if (includeBotNode) {
    result.push({ tag: 'bot', attrs: { biz_bot: '1' } });
    Object.assign(attrs, {
      actual_actors: '2',
      host_storage: '2',
      privacy_mode_ts: (Math.floor(Date.now() / 1000) - 77980457).toString(),
    });
    content.push({ tag: 'quality_control', attrs: { source_type: 'third_party' } });
  }
  result.push({ tag: 'biz', attrs, content });
  return result;
}

export function diagnosticRelayAttributes(modern: boolean, wireType: string, mediaType: string) {
  // RC14 uses the local diagnostic patch; 7.2.4 exposes the actual encMediaType option.
  // Never pass the legacy private marker to the WhatsApp service on the newer socket.
  return {
    additionalAttributes: {
      type: wireType,
      ...(!modern && mediaType === 'native_flow' ? { cloudbr_diag_mediatype: 'native_flow' } : {}),
    },
    ...(modern && mediaType === 'native_flow' ? { encMediaType: 'native_flow' } : {}),
  };
}

export function pixPaymentAction(paymentUrl: string) {
  return [{ type: 'url' as const, displayText: 'Abrir e Pagar', url: paymentUrl }];
}

type NativeButton = { name: string; buttonParamsJson: string };
export function nativeFlowPayload(input: {
  title: string;
  description?: string;
  footer?: string;
  header?: any;
  buttons: NativeButton[];
  params: string;
  version?: number;
}) {
  return {
    interactiveMessage: {
      body: { text: '*' + input.title + '*' + (input.description ? '\n\n' + input.description + '\n' : '') },
      footer: { text: input.footer },
      header: input.header,
      nativeFlowMessage: { buttons: input.buttons, messageParamsJson: input.params, messageVersion: input.version },
    },
  };
}
export function nativeFlowEnvelope<T extends object>(message: T, wrapped: boolean) {
  return wrapped
    ? {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
            ...message,
          },
        },
      }
    : message;
}
