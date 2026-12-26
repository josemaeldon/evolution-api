import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('form invites retain their authenticated sender and notices are sender scoped', () => {
  const route = read('src/api/routes/chat-form.router.ts');
  assert.match(route, /getManagerPrincipal\(req\)/);
  assert.match(route, /senderUserId: principal\?\.userId \|\| null/);
  assert.match(route, /where: \{ senderUserId: principal\.userId, form: \{ instanceId: instance\.id \}/);
  assert.match(route, /formTitle: invite\.form\.title/);
  const notifications = route.split("this.router.get('/:instanceName/notifications'")[1].split("this.router.post('/:instanceName'")[0];
  assert.doesNotMatch(notifications, /answers/);
});

test('a private completion notice links to the selected reusable form', () => {
  const ui = read('evolution-manager-v2/src/components/chat-form-notifications.tsx');
  const page = read('evolution-manager-v2/src/pages/instance/ChatForms/index.tsx');
  assert.match(ui, /refetchInterval: 15000/);
  assert.match(ui, /chat-form-submission-notified:/);
  assert.match(ui, /\?formId=/);
  assert.match(page, /searchParams\.get\("formId"\)/);
});

test('both database providers persist the invite sender relationship', () => {
  for (const provider of ['postgresql', 'psql_bouncer']) {
    const schema = read(`prisma/${provider}-schema.prisma`);
    const migration = read(`prisma/${provider}-migrations/20261222190000_chat_form_invite_sender/migration.sql`);
    assert.match(schema, /senderUserId String\?/);
    assert.match(schema, /sentChatFormInvites ChatFormInvite\[\]/);
    assert.match(migration, /ChatFormInvite_senderUserId_fkey/);
    assert.match(migration, /ON DELETE SET NULL/);
  }
});

test('form links retain opaque tokens with readable slugs and distinct response modes', () => {
  const route = read('src/api/routes/chat-form.router.ts');
  const publicPage = read('evolution-manager-v2/src/pages/PublicChatForm.tsx');
  const composer = read('evolution-manager-v2/src/components/chat-interactive-composer.tsx');
  assert.match(route, /const slug =/);
  assert.match(route, /formToken =/);
  assert.match(route, /mode === 'permanent'/);
  assert.match(route, /chatFormSubmission\.create/);
  assert.match(publicPage, /submissionKey/);
  assert.match(composer, /selectedForm\?\.mode === "permanent"/);
});

test('form PDF scheduling, header, contribution and QR are persisted and exposed', () => {
  const route = read('src/api/routes/chat-form.router.ts');
  const worker = read('src/api/services/chat-form-pdf.service.ts');
  const page = read('evolution-manager-v2/src/pages/instance/ChatForms/index.tsx');
  for (const provider of ['postgresql', 'psql_bouncer']) {
    const schema = read(`prisma/${provider}-schema.prisma`);
    const migration = read(`prisma/${provider}-migrations/20261225000000_chat_form_features/migration.sql`);
    for (const name of ['ChatFormHeader', 'ChatFormPdfSchedule', 'publicToken', 'paymentId']) {
      assert.match(schema, new RegExp(name));
      assert.match(migration, new RegExp(name));
    }
  }
  assert.match(route, /renderChatFormPdf\(form, options\)/);
  assert.match(route, /createSicoobCharge\(/);
  assert.match(worker, /status: 'uncertain'/);
  assert.match(page, /Configurar Cabeçalho/);
  assert.match(page, /<QRCode value=\{sharingUrl\}/);
  assert.match(page, /downloadQr/);
});

test('Pix contribution uses the account chosen for the form and displays the provider code', () => {
  const route = read('src/api/routes/chat-form.router.ts');
  const manager = read('evolution-manager-v2/src/pages/instance/ChatForms/index.tsx');
  const publicPage = read('evolution-manager-v2/src/pages/PublicChatForm.tsx');
  const sicoob = read('src/api/services/sicoob-pix.service.ts');
  const external = read('src/api/services/external-pix.service.ts');
  const paymentPage = read('evolution-manager-v2/src/pages/PaymentPix.tsx');
  assert.match(route, /validContributionAccount\(instance\.id, contribution\)/);
  assert.match(route, /where: \{ id: contribution\.accountId, instanceId, provider: contribution\.provider \}/);
  assert.match(route, /:instanceName\/payment-accounts/);
  assert.match(route, /contribution\.provider \|\| preference\?\.provider \|\| 'sicoob'/);
  assert.match(route, /paymentCode = payment\.code/);
  assert.match(route, /contribution: contribution\s*\? \{ enabled: contribution\.enabled, amounts: contribution\.amounts, allowCustom: contribution\.allowCustom \}/);
  assert.match(route, /'Escolha se deseja colaborar via Pix'/);
  assert.match(manager, /Selecione a conta Pix deste formulário/);
  assert.match(manager, /accountId: account\.id/);
  assert.match(publicPage, /contributionChoice === "yes"/);
  assert.match(publicPage, /setContributionChoice\(data\.contribution\?\.enabled \? "yes" : ""\)/);
  assert.match(publicPage, /checked=\{contributionChoice === "no"\}/);
  assert.match(publicPage, /required value=\{contributionAmount\}/);
  assert.match(publicPage, /<QRCode value=\{paymentCode\}/);
  assert.match(publicPage, /navigator\.clipboard\.writeText\(paymentCode\)/);
  assert.match(sicoob, /accountId \? \{ id: accountId \} : \{ selected: true \}/);
  assert.match(external, /accountId \? \{ id: accountId \} : \{ selected: true \}/);
  assert.match(paymentPage, /charge\.isFormContribution \? "Sua colaboração foi confirmada pelo provedor\."/);
});

test('form confirmation accepts a custom plain message and keeps Pix in the first confirmation view', async () => {
  const source = read('src/api/services/chat-form-confirmation.logic.ts');
  const { parseChatFormConfirmationMessage, DEFAULT_CHAT_FORM_CONFIRMATION_MESSAGE } = await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(source))}`);
  assert.equal(parseChatFormConfirmationMessage(undefined), DEFAULT_CHAT_FORM_CONFIRMATION_MESSAGE);
  assert.equal(parseChatFormConfirmationMessage('  Obrigado por participar!  '), 'Obrigado por participar!');
  for (const invalid of ['', '   ', 'a'.repeat(501), null, 3, {}]) assert.equal(parseChatFormConfirmationMessage(invalid), null);

  const route = read('src/api/routes/chat-form.router.ts');
  const manager = read('evolution-manager-v2/src/pages/instance/ChatForms/index.tsx');
  const publicPage = read('evolution-manager-v2/src/pages/PublicChatForm.tsx');
  assert.match(route, /confirmationMessage: form\.confirmationMessage/);
  assert.match(route, /parseChatFormConfirmationMessage\(req\.body\?\.confirmationMessage\)/);
  assert.match(manager, /confirmationMessage: confirmationMessage\.trim\(\)/);
  assert.match(manager, /Mensagem de confirmação após o envio/);
  assert.match(publicPage, /mainRef\.current\?\.scrollTo\(0, 0\)/);
  assert.match(publicPage, /form\.confirmationMessage/);
  assert.ok(publicPage.indexOf('<QRCode value={paymentCode}') < publicPage.indexOf('Copiar código Pix'));
  assert.ok(publicPage.indexOf('Copiar código Pix') < publicPage.indexOf('Acompanhar confirmação do Pix'));
  for (const provider of ['postgresql', 'psql_bouncer']) {
    const schema = read(`prisma/${provider}-schema.prisma`);
    const migration = read(`prisma/${provider}-migrations/20261225190000_chat_form_confirmation_message/migration.sql`);
    assert.match(schema, /confirmationMessage String/);
    assert.match(migration, /ADD COLUMN "confirmationMessage" VARCHAR\(500\) NOT NULL DEFAULT/);
  }
});

test('PDF title spans the page and omits response count and generation time', () => {
  const source = read('src/api/services/chat-form-pdf.logic.ts');
  assert.match(source, /\.text\(form\.title, 44, doc\.y, \{/);
  assert.match(source, /width: 507,\s*align: 'center'/);
  assert.doesNotMatch(source, /resposta\(s\)|Gerado em/);
});

test('sections and PDF selections reject invalid values and build scoped filters', async () => {
  const source = read('src/api/services/chat-form-pdf-options.logic.ts');
  const { parseChatFormSections, parseChatFormPdfOptions, chatFormSubmissionWhere } = await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(source))}`);
  const fields = [{ id: 'name', type: 'text' }, { id: 'approved', type: 'checkbox' }];
  assert.deepEqual(parseChatFormSections([' Centro ', 'Interior']), ['Centro', 'Interior']);
  assert.equal(parseChatFormSections(['Centro', 'Centro']), null);
  assert.equal(parseChatFormSections([]), null);
  assert.equal(parseChatFormPdfOptions(fields, ['Centro'], { fieldIds: ['other'] }), null);
  assert.equal(parseChatFormPdfOptions(fields, ['Centro'], { filters: { section: 'Outra' } }), null);
  assert.equal(parseChatFormPdfOptions(fields, ['Centro'], { filters: { answers: { approved: 'sim' } } }), null);
  const options = parseChatFormPdfOptions(fields, ['Centro'], {
    fieldIds: ['name'], filters: { section: 'Centro', answers: { name: 'Ana', approved: true } },
  });
  assert.deepEqual(options, { fieldIds: ['name'], filters: { section: 'Centro', answers: { name: 'Ana', approved: true } } });
  assert.deepEqual(chatFormSubmissionWhere(options), {
    section: 'Centro', AND: [{ answers: { path: ['name'], equals: 'Ana' } }, { answers: { path: ['approved'], equals: true } }],
  });
});

test('recurring PDF dates skip missed runs and retain the monthly day', async () => {
  const source = read('src/api/services/chat-form-schedule.logic.ts');
  const { chatFormPdfOptionsForRun, nextChatFormRunAt } = await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(source))}`);
  const first = new Date('2026-01-31T12:00:00Z');
  assert.equal(nextChatFormRunAt(first, 'once', new Date('2026-02-01T00:00:00Z')), null);
  assert.equal(nextChatFormRunAt(first, 'daily', new Date('2026-02-03T13:00:00Z')).toISOString(), '2026-02-04T12:00:00.000Z');
  assert.equal(nextChatFormRunAt(first, 'weekly', new Date('2026-02-07T13:00:00Z')).toISOString(), '2026-02-14T12:00:00.000Z');
  const february = nextChatFormRunAt(first, 'monthly', new Date('2026-02-01T00:00:00Z'), 31);
  assert.equal(february.toISOString(), '2026-02-28T12:00:00.000Z');
  assert.equal(nextChatFormRunAt(february, 'monthly', new Date('2026-02-28T13:00:00Z'), 31).toISOString(), '2026-03-31T12:00:00.000Z');
  const fields = [{ id: 'eventDate', label: 'Data', type: 'date' }, { id: 'birthDate', label: 'Nascimento', type: 'date' }];
  const options = { fieldIds: ['eventDate', 'birthDate'], filters: { answers: { birthDate: '01/01/2000' } } };
  assert.deepEqual(chatFormPdfOptionsForRun(fields, options, 'daily', new Date('2026-12-26T02:00:00Z')), {
    fieldIds: ['eventDate', 'birthDate'],
    filters: { answers: { birthDate: '01/01/2000', eventDate: '25/12/2026' } },
  });
  assert.deepEqual(chatFormPdfOptionsForRun(fields, options, 'weekly', new Date('2026-12-26T02:00:00Z')), options);
});

test('section choice, filtered PDFs and multi-contact recurring schedules are wired end to end', () => {
  const route = read('src/api/routes/chat-form.router.ts');
  const worker = read('src/api/services/chat-form-pdf.service.ts');
  const manager = read('evolution-manager-v2/src/pages/instance/ChatForms/index.tsx');
  const publicPage = read('evolution-manager-v2/src/pages/PublicChatForm.tsx');
  const renderer = read('src/api/services/chat-form-pdf.logic.ts');
  const schedule = read('src/api/services/chat-form-schedule.logic.ts');
  const guard = read('src/api/services/desk.service.ts');
  for (const provider of ['postgresql', 'psql_bouncer']) {
    const schema = read(`prisma/${provider}-schema.prisma`);
    const migration = read(`prisma/${provider}-migrations/20261225180000_chat_form_sections_pdf_options/migration.sql`);
    for (const name of ['sections', 'section', 'options', 'recurrence', 'anchorDay']) {
      assert.match(schema, new RegExp(name));
      assert.match(migration, new RegExp(name));
    }
  }
  assert.match(publicPage, /sectionConfirmed/);
  assert.match(publicPage, /section, submissionKey/);
  assert.match(route, /'Selecione uma seção válida'/);
  assert.match(route, /chatFormSubmissionWhere\(options\)/);
  assert.match(route, /skip: page \* 20,[\s\S]*take: 21/);
  assert.match(route, /const pageInvites = invites\.slice\(0, 20\)/);
  assert.match(route, /hasMore: invites\.length > 20/);
  assert.match(route, /remoteJids\.map/);
  assert.match(guard, /rawJids = Array\.isArray\(req\.body\?\.remoteJids\)/);
  assert.match(route, /!remoteJids\.length/);
  assert.doesNotMatch(route, /remoteJids\.length\s*<\s*2/);
  assert.match(manager, /Informe um único contato ou vários/);
  assert.match(manager, /toast\.error\("Informe a data e o horário do envio"\)/);
  assert.match(manager, /<FormFilters form=\{selected\}/);
  assert.match(manager, /<PdfFieldPicker form=\{selected\}/);
  assert.match(manager, /recurrence: scheduleRecurrence/);
  assert.match(manager, /options: scheduledPdfOptions/);
  assert.match(manager, /scheduleDateValue/);
  assert.match(schedule, /chatFormDateFilterForRun/);
  assert.match(worker, /chatFormPdfOptionsForRun\(/);
  assert.match(worker, /nextChatFormRunAt\(/);
  assert.match(renderer, /const selectedFields = fields\.filter/);
  assert.match(renderer, /doc\.on\('pageAdded', \(\) => drawPageHeader\(activeSection\)\)/);
  assert.match(renderer, /fillSectionSpace\(targetY\)/);
  assert.match(renderer, /chatFormPdfSectionTargetY\(firstPageBodyStart, sectionIndex, groups\.length\)/);
  assert.doesNotMatch(renderer, /fillManualWritingLines/);
  assert.doesNotMatch(renderer, /Nenhuma resposta nesta categoria/);
  assert.doesNotMatch(renderer, /`\$\{field\.label\}:/);
});

test('PDF renderer produces a document with category sections and two logos', async () => {
  const source = read('src/api/services/chat-form-pdf.logic.ts');
  const javascript = stripTypeScriptTypes(source).replace("from 'pdfkit'", `from '${import.meta.resolve('pdfkit')}'`);
  const { createChatFormPdf, chatFormPdfSectionTargetY, chatFormPdfWritingLinePositions } = await import(`data:text/javascript,${encodeURIComponent(javascript)}`);
  assert.deepEqual(chatFormPdfWritingLinePositions(100, 180, 24), [100, 124, 148]);
  assert.deepEqual(chatFormPdfWritingLinePositions(732, 750, 24), []);
  assert.equal(chatFormPdfSectionTargetY(180, 0, 3), 370);
  assert.equal(chatFormPdfSectionTargetY(180, 1, 3), 560);
  assert.equal(chatFormPdfSectionTargetY(180, 2, 3), 750);
  const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Z9kAAAAASUVORK5CYII=';
  const pdf = await createChatFormPdf(
    { id: 'fixture', instanceId: 'instance', title: 'Formulário de teste', description: null, fields: [
      { id: 'category', label: 'Categoria', type: 'select', options: ['A', 'B'] },
      { id: 'name', label: 'Nome', type: 'text' },
    ] },
    { organization: 'Organização', leftLogo: logo, rightLogo: logo },
    [{ submission: { answers: { category: 'A', name: 'Pessoa de teste' } } }],
  );
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 1500);
  const withoutLogos = await createChatFormPdf(
    { id: 'fixture', instanceId: 'instance', title: 'Formulário de teste', description: null, fields: [
      { id: 'category', label: 'Categoria', type: 'select', options: ['A', 'B'] },
      { id: 'name', label: 'Nome', type: 'text' },
    ] },
    { organization: 'Organização' },
    [{ submission: { answers: { category: 'A', name: 'Pessoa de teste' } } }],
  );
  assert.ok(pdf.length > withoutLogos.length, 'Two logos must be embedded in the PDF');
});

test('PDF date filters use a calendar and company branding stays post-login', () => {
  const forms = read('evolution-manager-v2/src/pages/instance/ChatForms/index.tsx');
  const sidebar = read('evolution-manager-v2/src/components/sidebar.tsx');
  const companies = read('evolution-manager-v2/src/pages/Companies/index.tsx');
  assert.match(forms, /field\.type === "date" \? <Input type="date"/);
  assert.match(forms, /dateFilterToInput/);
  assert.match(forms, /dateFilterFromInput/);
  assert.match(forms, /scheduleFilterAnswers/);
  assert.match(forms, /PDFs programados \(\{schedules\.length\}\)/);
  assert.match(forms, /Excluir histórico/);
  assert.match(read('src/api/routes/chat-form.router.ts'), /schedules\/history/);
  assert.match(sidebar, /companyLogo/);
  assert.match(companies, /logo/);
  assert.match(read('src/api/routes/manager-saas.router.ts'), /normalizeCompanyLogo/);
  for (const provider of ['postgresql', 'psql_bouncer']) {
    assert.match(read(`prisma/${provider}-schema.prisma`), /logo\s+String\?\s+@db\.Text/);
    assert.match(read(`prisma/${provider}-migrations/20261225200000_manager_company_logo/migration.sql`), /ADD COLUMN "logo" TEXT/);
  }
  const login = read('evolution-manager-v2/src/pages/Login/index.tsx');
  assert.doesNotMatch(login, /companyLogo|company\.logo/);
});

test('individual PDF schedules can be edited or removed only within the instance and safe lifecycle', () => {
  const route = read('src/api/routes/chat-form.router.ts');
  const worker = read('src/api/services/chat-form-pdf.service.ts');
  const manager = read('evolution-manager-v2/src/pages/instance/ChatForms/index.tsx');
  const edit = route.split("this.router.put('/:instanceName/:formId/schedules/:scheduleId'")[1].split("this.router.delete('/:instanceName/:formId/schedules/:scheduleId/remove'")[0];
  const remove = route.split("this.router.delete('/:instanceName/:formId/schedules/:scheduleId/remove'")[1].split("this.router.delete('/:instanceName/:formId/schedules/history'")[0];
  assert.match(edit, /authGuard\.apikey/);
  assert.match(edit, /where: \{ id: req\.params\.formId, instanceId: instance\.id \}/);
  assert.match(edit, /parseChatFormPdfOptions\(form\.fields, form\.sections, req\.body\?\.options\)/);
  assert.match(edit, /anchorDay: runAt\.getUTCDate\(\)/);
  assert.match(edit, /where: \{ id: req\.params\.scheduleId, formId: form\.id, status: 'queued' \}/);
  assert.match(remove, /form: \{ instanceId: instance\.id \}/);
  assert.match(remove, /status: \{ in: \['queued', 'sent', 'failed', 'uncertain', 'cancelled'\] \}/);
  assert.doesNotMatch(remove, /'sending'/);
  assert.match(worker, /where: \{ id: job\.id, status: 'queued', runAt: \{ lte: claimedAt \} \}/);
  assert.match(worker, /const currentJob = await prismaRepository\.chatFormPdfSchedule\.findUniqueOrThrow/);
  assert.match(manager, /editSchedule\(job\)/);
  assert.match(manager, /removeSchedule\(job\)/);
  assert.match(manager, /scheduleFieldIds/);
  assert.match(manager, /scheduleAnswers/);
});

test('media upload limits are 100 MB in manager and API paths', () => {
  const limits = read('evolution-manager-v2/src/lib/upload-limits.ts');
  assert.match(limits, /100 \* 1024 \* 1024/);
  for (const path of [
    'evolution-manager-v2/src/pages/instance/Portal/index.tsx',
    'evolution-manager-v2/src/pages/instance/BulkMessaging/index.tsx',
    'evolution-manager-v2/src/pages/instance/ChatForms/index.tsx',
    'evolution-manager-v2/src/pages/instance/Statuses/index.tsx',
    'evolution-manager-v2/src/pages/instance/Automation/index.tsx',
  ]) assert.match(read(path), /MAX_UPLOAD_BYTES/);
  assert.match(read('src/api/routes/sendMessage.router.ts'), /fileSize: 100 \* 1024 \* 1024/);
  assert.match(read('src/api/routes/pix.router.ts'), /fileSize: 100 \* 1024 \* 1024/);
  assert.match(read('src/api/routes/portal.router.ts'), /100 \* 1024 \* 1024/);
  assert.match(read('src/main.ts'), /limit: '300mb'/);
});
