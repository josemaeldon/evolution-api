export function parseAutomationButtonId(replyId: string): { sessionId: string; step: number; buttonId: string } | null {
  const match = /^af_([a-z0-9]+)_(\d+)_([A-Za-z0-9_-]{1,64})$/.exec(replyId);
  if (!match) return null;
  const step = Number(match[2]);
  if (!Number.isSafeInteger(step) || step < 0) return null;
  return { sessionId: match[1], step, buttonId: match[3] };
}

export function baileysAutomationReply(message: any): { replyId?: string; contextMessageId?: string } {
  let content = message?.message;
  for (let depth = 0; depth < 5; depth++) {
    const nested =
      content?.ephemeralMessage?.message || content?.viewOnceMessage?.message || content?.viewOnceMessageV2?.message;
    if (!nested) break;
    content = nested;
  }
  const native = content?.interactiveResponseMessage?.nativeFlowResponseMessage;
  let replyId = content?.buttonsResponseMessage?.selectedButtonId || content?.templateButtonReplyMessage?.selectedId;
  if (native?.paramsJson) {
    try {
      const params = JSON.parse(native.paramsJson);
      if (typeof params?.id === 'string') replyId = params.id;
    } catch {
      return {};
    }
  }
  return {
    replyId: typeof replyId === 'string' ? replyId : undefined,
    contextMessageId:
      content?.buttonsResponseMessage?.contextInfo?.stanzaId ||
      content?.interactiveResponseMessage?.contextInfo?.stanzaId ||
      content?.templateButtonReplyMessage?.contextInfo?.stanzaId,
  };
}
