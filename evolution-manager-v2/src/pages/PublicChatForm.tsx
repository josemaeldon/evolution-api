import axios from "axios";
import { Check, Copy } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import QRCode from "react-qr-code";

import { Button } from "@evoapi/design-system/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Textarea } from "@/components/ui/textarea";
import { useTheme } from "@/components/theme-provider";
import { CLOUD_BR_CHAT_LOGO, CLOUD_BR_CHAT_LOGO_DARK } from "@/lib/branding";
import { FormField } from "@/types/chat-form";

type PublicForm = { title: string; description: string | null; confirmationMessage: string; fields: FormField[]; sections: string[]; submitted: boolean; contribution?: { enabled: boolean; amounts: number[]; allowCustom: boolean }; requiresPayerEmail?: boolean };

export default function PublicChatForm() {
  const { inviteId } = useParams<{ inviteId: string }>();
  const { theme } = useTheme();
  const mainRef = useRef<HTMLElement>(null);
  const pixCodeRef = useRef<HTMLTextAreaElement>(null);
  const [form, setForm] = useState<PublicForm | null>(null);
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({});
  const [section, setSection] = useState("");
  const [sectionConfirmed, setSectionConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [contributionChoice, setContributionChoice] = useState("");
  const [contributionAmount, setContributionAmount] = useState("");
  const [customContributionAmount, setCustomContributionAmount] = useState("");
  const [payerEmail, setPayerEmail] = useState("");
  const [paymentUrl, setPaymentUrl] = useState("");
  const [paymentCode, setPaymentCode] = useState("");
  const [pixCopied, setPixCopied] = useState(false);
  const [copyHelp, setCopyHelp] = useState(false);
  const [contributionError, setContributionError] = useState("");
  const [submissionKey] = useState(() => Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 32));
  const hasSubmitted = Boolean(form?.submitted || submitted);

  useLayoutEffect(() => {
    if (!hasSubmitted) return;
    mainRef.current?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [hasSubmitted]);

  useEffect(() => {
    if (!inviteId) return;
    let active = true;
    axios
      .get<PublicForm>(`/forms/public/${encodeURIComponent(inviteId)}`)
      .then(({ data }) => {
        if (active) {
          setForm(data);
          setContributionChoice(data.contribution?.enabled ? "yes" : "");
        }
      })
      .catch(() => {
        if (active) setError("Este formulário não está disponível.");
      });
    return () => {
      active = false;
    };
  }, [inviteId]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!inviteId || sending) return;
    if (form?.sections?.length && !form.sections.includes(section)) {
      setError("Selecione uma seção válida.");
      return;
    }
    const missingDate = form?.fields.find((field) => field.type === "date" && field.required && !String(answers[field.id] || ""));
    if (missingDate) {
      setError(`Selecione uma data para “${missingDate.label}”.`);
      return;
    }
    if (form?.contribution?.enabled && !contributionChoice) {
      setError("Escolha se deseja colaborar via Pix.");
      return;
    }
    const customAmount = customContributionAmount.trim();
    if (contributionChoice === "yes" && (contributionAmount === "other" ? !/^\d{1,8}(?:[,.]\d{1,2})?$/.test(customAmount) : !/^\d+$/.test(contributionAmount))) {
      setError("Selecione um valor Pix válido.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const amount = contributionAmount === "other" ? Number(customContributionAmount.replace(",", ".")) : Number(contributionAmount) / 100;
      const { data } = await axios.post(`/forms/public/${encodeURIComponent(inviteId)}`, {
        answers, section, submissionKey, contributionChoice,
        contributionAmountCents: contributionChoice === "yes" ? Math.round(amount * 100) : undefined,
        payerEmail: payerEmail.trim(),
      });
      setPaymentUrl(data.paymentUrl || "");
      setPaymentCode(data.paymentCode || "");
      setContributionError(data.contributionError || "");
      setSubmitted(true);
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Não foi possível enviar as respostas. Tente novamente.");
    } finally {
      setSending(false);
    }
  };

  const copyPixCode = async () => {
    if (!paymentCode) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard indisponível");
      await navigator.clipboard.writeText(paymentCode);
      setPixCopied(true);
      setCopyHelp(false);
    } catch {
      pixCodeRef.current?.focus();
      pixCodeRef.current?.select();
      let copied = false;
      try { copied = document.execCommand("copy"); } catch { copied = false; }
      setPixCopied(copied);
      setCopyHelp(!copied);
    }
  };

  return (
    <main ref={mainRef} className="h-[100dvh] overflow-y-auto bg-muted/30 px-3 py-3 text-foreground sm:px-6 sm:py-8">
      <div className="mx-auto w-full max-w-xl overflow-hidden rounded-2xl border bg-card shadow-sm sm:rounded-3xl">
        <div className="border-b px-5 py-5 sm:px-8">
          <img src={theme === "dark" ? CLOUD_BR_CHAT_LOGO_DARK : CLOUD_BR_CHAT_LOGO} alt="CloudBR Chat" className="h-9 max-w-full object-contain object-left" />
        </div>
        <div className="space-y-5 px-5 py-5 sm:px-8 sm:py-8">
          {!form && !error && <p>Carregando formulário...</p>}
          {form && (
            <>
              {!hasSubmitted && <div>
                <h1 className="text-2xl font-semibold sm:text-3xl">{form.title}</h1>
                {form.description && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{form.description}</p>}
              </div>}
              {hasSubmitted ? (
                <div className="space-y-4">
                  <h1 role="status" className="rounded-xl bg-primary/10 px-4 py-3 text-center text-base font-semibold text-primary">Respostas enviadas com sucesso</h1>
                  {paymentCode && <section aria-label="Colaboração Pix" className="flex flex-col items-center rounded-2xl border bg-card px-4 py-4 text-center shadow-sm sm:px-6">
                    <h2 className="text-xl font-semibold">Colabore com Pix agora</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Escaneie o QR Code ou copie o código no aplicativo do seu banco.</p>
                    <div className="mt-3 w-[min(48vw,196px)] rounded-xl border bg-white p-2 shadow-sm"><QRCode value={paymentCode} size={196} className="h-auto w-full" /></div>
                    <Button type="button" onClick={copyPixCode} className="mt-4 min-h-14 w-full max-w-sm gap-2 text-base font-bold shadow-md">{pixCopied ? <Check className="h-5 w-5" aria-hidden="true" /> : <Copy className="h-5 w-5" aria-hidden="true" />}{pixCopied ? "Código Pix copiado!" : "Copiar código Pix"}</Button>
                    <label htmlFor="form-pix-code" className="mt-4 block w-full text-left text-xs font-medium">Código Pix copia e cola</label>
                    <textarea ref={pixCodeRef} id="form-pix-code" readOnly value={paymentCode} onFocus={(event) => event.currentTarget.select()} className="mt-1 h-16 w-full resize-y rounded-md border bg-background p-2 text-xs font-normal break-all" />
                    {copyHelp && <p className="mt-2 text-xs text-muted-foreground">Selecione e copie o código acima para colar no aplicativo do banco.</p>}
                  </section>}
                  <p className="whitespace-pre-wrap rounded-xl bg-muted/50 px-4 py-3 text-center text-sm leading-relaxed">{form.confirmationMessage || "Respostas enviadas. Obrigado!"}</p>
                  {contributionError && <p role="alert" className="text-sm text-destructive">{contributionError}</p>}
                  {paymentUrl && paymentCode && <a className="block text-center text-xs text-muted-foreground underline" href={paymentUrl} target="_blank" rel="noopener noreferrer">Acompanhar confirmação do Pix</a>}
                </div>
              ) : form.sections?.length && !sectionConfirmed ? (
                <div className="space-y-4 rounded-xl border p-4">
                  <label htmlFor="form-section" className="block text-sm font-medium">Em qual seção deseja inserir os dados?</label>
                  <select id="form-section" value={section} onChange={(event) => setSection(event.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm" required>
                    <option value="">Selecione uma seção</option>
                    {form.sections.map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                  <Button type="button" disabled={!section} onClick={() => { setError(""); setSectionConfirmed(true); }}>Continuar</Button>
                </div>
              ) : (
                <form onSubmit={submit} className="space-y-5">
                  {form.sections?.length > 0 && <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2 text-sm"><span>Seção: <strong>{section}</strong></span><Button type="button" variant="ghost" size="sm" onClick={() => setSectionConfirmed(false)}>Alterar</Button></div>}
                  {form.fields.map((field) => (
                    <div key={field.id} className="space-y-2">
                      <label htmlFor={field.id} className="block text-sm font-medium">
                        {field.label}
                        {field.required && (
                          <span aria-hidden="true" className="ml-1 text-destructive">
                            *
                          </span>
                        )}
                      </label>
                      {field.type === "date" ? (
                        <DatePicker
                          id={field.id}
                          required={field.required}
                          value={String(answers[field.id] || "")}
                          onChange={(value) => setAnswers((current) => ({ ...current, [field.id]: value }))}
                        />
                      ) : field.type === "textarea" ? (
                        <Textarea
                          id={field.id}
                          required={field.required}
                          maxLength={4000}
                          value={String(answers[field.id] || "")}
                          onChange={(event) => setAnswers((current) => ({ ...current, [field.id]: event.target.value }))}
                        />
                      ) : field.type === "select" ? (
                        <select
                          id={field.id}
                          required={field.required}
                          value={String(answers[field.id] || "")}
                          onChange={(event) => setAnswers((current) => ({ ...current, [field.id]: event.target.value }))}
                          className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                          <option value="">Selecione</option>
                          {field.options?.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      ) : field.type === "checkbox" ? (
                        <input
                          id={field.id}
                          type="checkbox"
                          required={field.required}
                          checked={answers[field.id] === true}
                          onChange={(event) => setAnswers((current) => ({ ...current, [field.id]: event.target.checked }))}
                          className="h-5 w-5"
                        />
                      ) : (
                        <Input
                          id={field.id}
                          type={field.type === "phone" ? "tel" : field.type}
                          required={field.required}
                          maxLength={field.type === "phone" ? 30 : 4000}
                          value={String(answers[field.id] || "")}
                          onChange={(event) => setAnswers((current) => ({ ...current, [field.id]: event.target.value }))}
                        />
                      )}
                    </div>
                  ))}
                  {form.contribution?.enabled && <fieldset className="space-y-3 rounded-xl border p-4">
                    <legend className="px-1 font-medium">Deseja colaborar via Pix?</legend>
                    <div className="flex gap-5 text-sm">
                      <label><input type="radio" name="contributionChoice" required checked={contributionChoice === "no"} onChange={() => setContributionChoice("no")} /> Não</label>
                      <label><input type="radio" name="contributionChoice" required checked={contributionChoice === "yes"} onChange={() => setContributionChoice("yes")} /> Sim</label>
                    </div>
                    {contributionChoice === "yes" && <div className="space-y-3">
                      <label htmlFor="contribution-amount" className="block text-sm font-medium">Valor da colaboração</label>
                      <select id="contribution-amount" className="h-10 w-full rounded-md border bg-background px-3" required value={contributionAmount} onChange={(event) => setContributionAmount(event.target.value)}>
                        <option value="">Selecione um valor</option>
                        {form.contribution.amounts.map((cents) => <option key={cents} value={cents}>{(cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</option>)}
                        {form.contribution.allowCustom && <option value="other">Outro valor</option>}
                      </select>
                      {contributionAmount === "other" && <Input aria-label="Outro valor em reais" required inputMode="decimal" placeholder="Valor em reais" value={customContributionAmount} onChange={(event) => setCustomContributionAmount(event.target.value)} />}
                      {form.requiresPayerEmail && <Input aria-label="E-mail do pagador" type="email" required placeholder="E-mail do pagador" value={payerEmail} onChange={(event) => setPayerEmail(event.target.value)} />}
                    </div>}
                  </fieldset>}
                  <Button type="submit" disabled={sending} className="w-full">
                    {sending ? "Enviando..." : "Enviar respostas"}
                  </Button>
                </form>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
