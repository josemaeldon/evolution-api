import PDFDocument from 'pdfkit';

import type { ChatFormPdfOptions } from './chat-form-pdf-options.logic';

export type FormHeader = {
  organization: string;
  subtitle: string;
  detail: string;
  contact: string;
  leftLogo?: string;
  rightLogo?: string;
};

export type PdfForm = {
  id: string;
  instanceId: string;
  title: string;
  description: string | null;
  fields: unknown;
  sections?: unknown;
};
type Field = { id: string; label: string; type: string; options?: string[] };

export function chatFormPdfWritingLinePositions(startY: number, bottom = 750, spacing = 24): number[] {
  const positions: number[] = [];
  for (let y = startY; y + spacing <= bottom; y += spacing) positions.push(y);
  return positions;
}

export function chatFormPdfSectionTargetY(
  startY: number,
  sectionIndex: number,
  sectionCount: number,
  bottom = 750,
): number {
  if (sectionCount <= 0) return bottom;
  return startY + ((sectionIndex + 1) * (bottom - startY)) / sectionCount;
}

function imageBuffer(value?: string): Buffer | null {
  const match = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(value || '');
  return match ? Buffer.from(match[1], 'base64') : null;
}

export function createChatFormPdf(
  form: PdfForm,
  header: Partial<FormHeader>,
  invites: { submission: { answers: unknown; section?: string | null } | null }[],
  options?: ChatFormPdfOptions,
): Promise<Buffer> {
  const fields = form.fields as Field[];
  const sections = Array.isArray(form.sections) ? (form.sections as string[]) : [];
  const category = sections.length ? undefined : fields.find((field) => field.type === 'select');
  const groups = options?.filters.section
    ? [options.filters.section]
    : sections.length
      ? [...sections]
      : category?.options?.length
        ? [...category.options]
        : ['Respostas'];
  if (
    (sections.length || category) &&
    invites.some(
      ({ submission }) =>
        !groups.includes(
          sections.length
            ? String(submission?.section || '')
            : String((submission?.answers as Record<string, unknown>)?.[category!.id] || ''),
        ),
    )
  )
    groups.push(sections.length ? 'Sem seção' : 'Sem categoria');
  const selectedFields = fields.filter((field) => !options || options.fieldIds.includes(field.id));
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    const center = (text: string, size: number, bold = false) => {
      if (!text) return;
      doc
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(size)
        .fillColor('#475569')
        .text(text, 125, doc.y, { width: 345, align: 'center' });
    };
    const drawRule = (y: number) => {
      doc.moveTo(44, y).lineTo(551, y).lineWidth(0.4).strokeColor('#94a3b8').stroke();
    };
    const drawSectionHeading = (group: string) => {
      doc.font('Helvetica-BoldOblique').fontSize(12).fillColor('#172033').text(group, 44, doc.y, { width: 507 });
      doc
        .moveTo(44, doc.y + 3)
        .lineTo(551, doc.y + 3)
        .lineWidth(1)
        .strokeColor('#172033')
        .stroke();
      doc.moveDown(0.8);
    };
    const drawPageHeader = (section?: string) => {
      const left = imageBuffer(header.leftLogo);
      const right = imageBuffer(header.rightLogo);
      if (left) {
        try {
          doc.image(left, 44, 38, { fit: [75, 75] });
        } catch {
          /* Invalid image is omitted. */
        }
      }
      if (right) {
        try {
          doc.image(right, 476, 38, { fit: [75, 75] });
        } catch {
          /* Invalid image is omitted. */
        }
      }
      doc.y = 40;
      center(header.organization || '', 12, true);
      center(header.subtitle || '', 10, true);
      center(header.detail || '', 8, true);
      center(header.contact || '', 7);
      doc.y = Math.max(doc.y + 18, 130);
      doc.fillColor('#172033').font('Helvetica-Bold').fontSize(17).text(form.title, 44, doc.y, {
        width: 507,
        align: 'center',
      });
      if (form.description)
        doc.font('Helvetica').fontSize(9).fillColor('#475569').text(form.description, 44, doc.y, {
          width: 507,
          align: 'center',
        });
      doc.moveDown(2);
      if (section) drawSectionHeading(section);
    };
    let activeSection: string | undefined;
    drawPageHeader();
    const firstPageBodyStart = doc.y;
    doc.on('pageAdded', () => drawPageHeader(activeSection));
    const fillSectionSpace = (targetY: number) => {
      // Keep the same amount of printable vertical space available to each section.
      // Existing responses consume their section's share; spare space stays directly
      // below that section as blank writing lines.
      while (doc.y + 24 <= targetY && doc.y + 24 <= 750) {
        drawRule(doc.y);
        doc.y += 24;
      }
    };
    for (const [sectionIndex, group] of groups.entries()) {
      activeSection = group;
      if (doc.y > 690) doc.addPage();
      else drawSectionHeading(group);
      const items = invites.filter(({ submission }) => {
        if (!sections.length && !category) return true;
        const value = sections.length
          ? String(submission?.section || '')
          : String((submission?.answers as Record<string, unknown>)?.[category!.id] || '');
        return group === 'Sem seção' || group === 'Sem categoria'
          ? !groups.slice(0, -1).includes(value)
          : value === group;
      });
      if (!items.length)
        doc
          .font('Helvetica-Oblique')
          .fontSize(9)
          .fillColor('#64748b')
          .text('Nenhuma resposta nesta categoria.', 44, doc.y, { width: 507 });
      for (const invite of items) {
        if (doc.y > 710) {
          doc.addPage();
        }
        const answers = invite.submission?.answers as Record<string, unknown>;
        const detail = selectedFields
          .filter((field) => sections.length || field.id !== category?.id)
          .map((field) =>
            answers?.[field.id] === true
              ? 'Sim'
              : answers?.[field.id] === false
                ? 'Não'
                : String(answers?.[field.id] || '—'),
          )
          .join('  ·  ');
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor('#172033')
          .text(detail || 'Resposta recebida', 44, doc.y, { width: 505 });
        doc.moveDown(0.35);
        drawRule(doc.y);
        doc.moveDown(0.5);
      }
      doc.moveDown(1.2);
      const targetY = chatFormPdfSectionTargetY(firstPageBodyStart, sectionIndex, groups.length);
      fillSectionSpace(targetY);
    }
    const count = doc.bufferedPageRange().count;
    for (let index = 0; index < count; index++) {
      doc.switchToPage(index);
      doc
        .font('Helvetica')
        .fontSize(7)
        .fillColor('#64748b')
        .text(`${header.organization || form.title} · Página ${index + 1}/${count}`, 44, 780, {
          width: 507,
          align: 'right',
        });
    }
    doc.end();
  });
}
