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
      select: { id: true },
      orderBy: { runAt: 'asc' },
      take: 20,
    });
    for (const job of jobs) {
      const claimedAt = new Date();
      const claim = await prismaRepository.chatFormPdfSchedule.updateMany({
        where: { id: job.id, status: 'queued', runAt: { lte: claimedAt } },
        data: { status: 'sending', claimAt: claimedAt },
      });
      if (!claim.count) continue;
      try {
        const currentJob = await prismaRepository.chatFormPdfSchedule.findUniqueOrThrow({
          where: { id: job.id },
          include: {
            form: { include: { Instance: { select: { name: true, Setting: { select: { officeTimezone: true } } } } } },
          },
        });
        const parsedOptions = parseChatFormPdfOptions(
          currentJob.form.fields,
          currentJob.form.sections,
          currentJob.options,
        );
        if (!parsedOptions) throw new Error('Os campos ou filtros do PDF programado não estão mais disponíveis');
        const options = chatFormPdfOptionsForRun(
          currentJob.form.fields as { id: string; label: string; type: string }[],
          parsedOptions,
          currentJob.recurrence as ChatFormRecurrence,
          currentJob.runAt,
          currentJob.form.Instance.Setting?.officeTimezone || 'America/Belem',
        );
        const pdf = await renderChatFormPdf(currentJob.form, options);
        await sendMessageController.sendMedia(
          { instanceName: currentJob.form.Instance.name },
          {
            number: currentJob.remoteJid.split('@')[0],
            mediatype: 'document',
            mimetype: 'application/pdf',
            fileName: `respostas-${currentJob.form.id}.pdf`,
            caption: `Respostas: ${currentJob.form.title}`,
            media: pdf.toString('base64'),
          },
        );
        const nextRunAt = nextChatFormRunAt(
          currentJob.runAt,
          currentJob.recurrence as ChatFormRecurrence,
          new Date(),
          currentJob.anchorDay || undefined,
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
