import { prismaRepository, sendMessageController } from '@api/server.module';

import { createChatFormPdf, type FormHeader, type PdfForm } from './chat-form-pdf.logic';
import {
  type ChatFormPdfOptions,
  chatFormSubmissionWhere,
  parseChatFormPdfOptions,
} from './chat-form-pdf-options.logic';
import { chatFormPdfOptionsForRun, type ChatFormRecurrence, nextChatFormRunAt } from './chat-form-schedule.logic';

export async function renderChatFormPdf(form: PdfForm, options?: ChatFormPdfOptions): Promise<Buffer> {
  const resolved = options || parseChatFormPdfOptions(form.fields, form.sections, undefined)!;
  const headerRecord = await prismaRepository.chatFormHeader.findUnique({ where: { instanceId: form.instanceId } });
  const header = (headerRecord?.config || {}) as Partial<FormHeader>;
  const invites = await prismaRepository.chatFormInvite.findMany({
    where: { formId: form.id, submission: { is: chatFormSubmissionWhere(resolved) } },
    include: { submission: true },
    orderBy: { createdAt: 'asc' },
    take: 1000,
  });
  return createChatFormPdf(form, header, invites, resolved);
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
      include: {
        form: { include: { Instance: { select: { name: true, Setting: { select: { officeTimezone: true } } } } } },
      },
      orderBy: { runAt: 'asc' },
      take: 20,
    });
    for (const job of jobs) {
      const claimedAt = new Date();
      const claim = await prismaRepository.chatFormPdfSchedule.updateMany({
        where: { id: job.id, status: 'queued' },
        data: { status: 'sending', claimAt: claimedAt },
      });
      if (!claim.count) continue;
      try {
        const parsedOptions = parseChatFormPdfOptions(job.form.fields, job.form.sections, job.options);
        if (!parsedOptions) throw new Error('Os campos ou filtros do PDF programado não estão mais disponíveis');
        const options = chatFormPdfOptionsForRun(
          job.form.fields as { id: string; label: string; type: string }[],
          parsedOptions,
          job.recurrence as ChatFormRecurrence,
          job.runAt,
          job.form.Instance.Setting?.officeTimezone || 'America/Belem',
        );
        const pdf = await renderChatFormPdf(job.form, options);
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
        const nextRunAt = nextChatFormRunAt(
          job.runAt,
          job.recurrence as ChatFormRecurrence,
          new Date(),
          job.anchorDay || undefined,
        );
        await prismaRepository.chatFormPdfSchedule.updateMany({
          where: { id: job.id, status: 'sending', claimAt: claimedAt },
          data: nextRunAt
            ? { status: 'queued', runAt: nextRunAt, sentAt: new Date(), claimAt: null, error: null }
            : { status: 'sent', sentAt: new Date() },
        });
      } catch (cause) {
        await prismaRepository.chatFormPdfSchedule.updateMany({
          where: { id: job.id, status: 'sending', claimAt: claimedAt },
          data: { status: 'failed', error: String(cause).slice(0, 250) },
        });
      }
    }
  } finally {
    processing = false;
  }
}
