import axios from "axios";
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { Button } from "@evoapi/design-system/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Textarea } from "@/components/ui/textarea";
import { useTheme } from "@/components/theme-provider";
import { CLOUD_BR_CHAT_LOGO, CLOUD_BR_CHAT_LOGO_DARK } from "@/lib/branding";
import { FormField } from "@/types/chat-form";

type PublicForm = { title: string; description: string | null; fields: FormField[]; submitted: boolean; contribution?: { enabled: boolean; amounts: number[]; allowCustom: boolean }; requiresPayerEmail?: boolean };

export default function PublicChatForm() {
  const { inviteId } = useParams<{ inviteId: string }>();
  const { theme } = useTheme();
  const [form, setForm] = useState<PublicForm | null>(null);
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({});
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [contributionChoice, setContributionChoice] = useState("no");
  const [contributionAmount, setContributionAmount] = useState("");
  const [customContributionAmount, setCustomContributionAmount] = useState("");
  const [payerEmail, setPayerEmail] = useState("");
  const [paymentUrl, setPaymentUrl] = useState("");
  const [contributionError, setContributionError] = useState("");
  const [submissionKey] = useState(() => Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 32));

  useEffect(() => {
    if (!inviteId) return;
    let active = true;
    axios
      .get<PublicForm>(`/forms/public/${encodeURIComponent(inviteId)}`)
      .then(({ data }) => {
        if (active) setForm(data);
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
    const missingDate = form?.fields.find((field) => field.type === "date" && field.required && !String(answers[field.id] || ""));
    if (missingDate) {
      setError(`Selecione uma data para “${missingDate.label}”.`);
      return;
    }
    setSending(true);
    setError("");
    try {
      const amount = contributionAmount === "other" ? Number(customContributionAmount.replace(",", ".")) : Number(contributionAmount) / 100;
      const { data } = await axios.post(`/forms/public/${encodeURIComponent(inviteId)}`, {
        answers, submissionKey, contributionChoice,
        contributionAmountCents: contributionChoice === "yes" ? Math.round(amount * 100) : undefined,
        payerEmail: payerEmail.trim(),
      });
      setPaymentUrl(data.paymentUrl || "");
      setContributionError(data.contributionError || "");
      setSubmitted(true);
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Não foi possível enviar as respostas. Tente novamente.");
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="h-[100dvh] overflow-y-auto bg-muted/30 px-3 py-5 text-foreground sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-xl overflow-hidden rounded-2xl border bg-card shadow-sm sm:rounded-3xl">
        <div className="border-b px-5 py-5 sm:px-8">
          <img src={theme === "dark" ? CLOUD_BR_CHAT_LOGO_DARK : CLOUD_BR_CHAT_LOGO} alt="CloudBR Chat" className="h-9 max-w-full object-contain object-left" />
        </div>
        <div className="space-y-5 px-5 py-6 sm:px-8 sm:py-8">
          {!form && !error && <p>Carregando formulário...</p>}
          {form && (
            <>
              <div>
                <h1 className="text-2xl font-semibold sm:text-3xl">{form.title}</h1>
                {form.description && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{form.description}</p>}
              </div>
              {form.submitted || submitted ? (
                <div role="status" className="space-y-3 rounded-xl bg-primary/10 p-4 text-sm font-medium text-primary">
                  <p>Respostas enviadas. Obrigado!</p>
                  {paymentUrl && <a className="inline-flex rounded-md bg-primary px-4 py-2 text-primary-foreground" href={paymentUrl} target="_blank" rel="noopener noreferrer">Abrir e pagar Pix</a>}
                  {contributionError && <p className="text-destructive">{contributionError}</p>}
                </div>
              ) : (
                <form onSubmit={submit} className="space-y-5">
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
                      <label><input type="radio" name="contributionChoice" checked={contributionChoice === "no"} onChange={() => setContributionChoice("no")} /> Não</label>
                      <label><input type="radio" name="contributionChoice" checked={contributionChoice === "yes"} onChange={() => setContributionChoice("yes")} /> Sim</label>
                    </div>
                    {contributionChoice === "yes" && <div className="space-y-3">
                      <label className="block text-sm font-medium">Valor da colaboração</label>
                      <select className="h-10 w-full rounded-md border bg-background px-3" required value={contributionAmount} onChange={(event) => setContributionAmount(event.target.value)}>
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
