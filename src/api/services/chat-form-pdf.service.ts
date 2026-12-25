import { prismaRepository, sendMessageController } from '@api/server.module';

import { createChatFormPdf, type FormHeader, type PdfForm } from './chat-form-pdf.logic';

export async function renderChatFormPdf(form: PdfForm): Promise<Buffer> {
  const headerRecord = await prismaRepository.chatFormHeader.findUnique({ where: { instanceId: form.instanceId } });
  const header = (headerRecord?.config || {}) as Partial<FormHeader>;
  const invites = await prismaRepository.chatFormInvite.findMany({
    where: { formId: form.id, submission: { isNot: null } },
    include: { submission: true },
    orderBy: { createdAt: 'asc' },
    take: 1000,
  });
  return createChatFormPdf(form, header, invites);
}

let processing = false;
export async function processChatFormPdfSchedules(): Promise<void> {
  if (processing) return;
  processing = true;
  try {
    await prismaRepository.chatFormPdfSchedule.updateMany({
      where: { status: 'sending', claimAt: { lt: new Date(Date.now() - 10 * 60_000) } },
      data: { status: 'uncertain', error: 'Envio interrompido. Verifique a conversa antes de reagendar.' },
    });
    const jobs = await prismaRepository.chatFormPdfSchedule.findMany({
      where: { status: 'queued', runAt: { lte: new Date() } },
      include: { form: { include: { Instance: { select: { name: true } } } } },
      orderBy: { runAt: 'asc' },
      take: 10,
    });
    for (const job of jobs) {
      const claim = await prismaRepository.chatFormPdfSchedule.updateMany({
        where: { id: job.id, status: 'queued' },
        data: { status: 'sending', claimAt: new Date() },
      });
      if (!claim.count) continue;
      try {
        const pdf = await renderChatFormPdf(job.form);
        await sendMessageController.sendMedia(
          { instanceName: job.form.Instance.name },
          {
            number: job.remoteJid.split('@')[0],
            mediatype: 'document',
            mimetype: 'application/pdf',
            fileName: `respostas-${job.form.id}.pdf`,
            caption: `Respostas: ${job.form.title}`,
            media: pdf.toString('base64'),
          },
        );
        await prismaRepository.chatFormPdfSchedule.update({
          where: { id: job.id },
          data: { status: 'sent', sentAt: new Date() },
        });
      } catch (cause) {
        await prismaRepository.chatFormPdfSchedule.update({
          where: { id: job.id },
          data: { status: 'failed', error: String(cause).slice(0, 250) },
        });
      }
    }
  } finally {
    processing = false;
  }
}
