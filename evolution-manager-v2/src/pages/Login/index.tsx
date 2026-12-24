import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, AlertDescription, AlertTitle } from "@evoapi/design-system/alert";
import { Button } from "@evoapi/design-system/button";
import { Input } from "@/components/ui/input";
import { Label } from "@evoapi/design-system/label";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { useState } from "react";
import { SubmitHandler, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";

import { Form, FormSelect } from "@/components/ui/form";
import { useTheme } from "@/components/theme-provider";
import { CLOUD_BR_CHAT_LOGO, CLOUD_BR_CHAT_LOGO_DARK } from "@/lib/branding";

import { verifyCreds } from "@/lib/queries/auth/verifyCreds";
import { verifyGoServer } from "@/lib/queries/auth/verifyGoServer";
import { verifyServer } from "@/lib/queries/auth/verifyServer";
import { checkLicenseStatus, initRegister } from "@/lib/queries/license/license";
import { DEFAULT_PROVIDER, logout, saveToken } from "@/lib/queries/token";
import { saasApi } from "@/lib/queries/saas";

const loginSchema = z.object({
  provider: z.enum(["api", "go"]).default(DEFAULT_PROVIDER),
  serverUrl: z.string({ required_error: "serverUrl is required" }).url("URL inválida"),
  apiKey: z.string({ required_error: "ApiKey is required" }).min(1, "API Key é obrigatória"),
});
type LoginSchema = z.infer<typeof loginSchema>;

function Login() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { theme } = useTheme();
  const [loginError, setLoginError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [mode, setMode] = useState<"company" | "superadmin">("company");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const logoSrc = theme === "dark" ? CLOUD_BR_CHAT_LOGO_DARK : CLOUD_BR_CHAT_LOGO;

  const loginForm = useForm<LoginSchema>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      provider: DEFAULT_PROVIDER,
      serverUrl: window.location.protocol + "//" + window.location.host,
      apiKey: "",
    },
  });

  const handleLogin: SubmitHandler<LoginSchema> = async (data) => {
    setSubmitting(true);
    setLoginError("");
    localStorage.removeItem("managerSaas");
    try {
      const cleanUrl = data.serverUrl.replace(/\/+$/, "");

      // 1. License gate FIRST — same flow evolution-go-manager uses.
      // Only attempts the check on the API provider; the GO branch keeps its own flow.
      if (data.provider === "api") {
        try {
          const lic = await checkLicenseStatus(cleanUrl, data.apiKey);
          if (lic.status !== "active") {
            const callbackUrl = `${window.location.origin}/manager/license/callback`;
            const reg = await initRegister(callbackUrl, cleanUrl, data.apiKey);

            if (!reg.register_url) {
              const msg = reg.message || t("license.registerFailed");
              setLoginError(msg);
              return;
            }

            // Save credentials so the callback page knows where to call /license/activate.
            saveToken({ url: cleanUrl, token: data.apiKey, provider: "api" });
            window.location.href = reg.register_url;
            return;
          }
        } catch (err) {
          // If /license/* itself is unreachable, fall through to the normal login flow —
          // Older server builds without the licensing module behave this way.
          console.warn("[license] status check skipped:", err);
        }
      }

      if (data.provider === "go") {
        const ok = await verifyGoServer({ url: cleanUrl, token: data.apiKey });
        if (!ok) {
          logout();
          const msg = t("login.message.invalidCredentials");
          loginForm.setError("apiKey", { type: "manual", message: msg });
          setLoginError(msg);
          return;
        }
        saveToken({ url: cleanUrl, token: data.apiKey, provider: "go" });
        navigate("/manager/");
        return;
      }

      const server = await verifyServer({ url: data.serverUrl });
      if (!server || !server.version) {
        logout();
        const msg = t("login.message.invalidServer");
        loginForm.setError("serverUrl", { type: "manual", message: msg });
        setLoginError(msg);
        return;
      }

      const verify = await verifyCreds({ token: data.apiKey, url: data.serverUrl });
      if (!verify) {
        const msg = t("login.message.invalidCredentials");
        loginForm.setError("apiKey", { type: "manual", message: msg });
        setLoginError(msg);
        return;
      }

      saveToken({
        version: server.version,
        clientName: server.clientName,
        url: data.serverUrl,
        token: data.apiKey,
        provider: "api",
      });
      navigate("/manager/");
    } finally {
      setSubmitting(false);
    }
  };

  const errors = loginForm.formState.errors;

  const handleCompanyLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setLoginError("");
    try {
      await saasApi.post("/saas/login", { email, password });
      logout();
      saveToken({ url: window.location.origin, provider: "api" });
      localStorage.setItem("managerSaas", "company");
      window.location.assign("/manager/");
    } catch {
      setLoginError("E-mail ou senha inválidos, ou empresa inativa.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-gradient-to-t from-primary/20 via-background/95 to-background p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <img src={logoSrc} alt="CloudBR Chat" className="mb-3 h-12 w-auto" />
          <p className="text-sm text-muted-foreground">{t("login.description")}</p>
        </div>

        <div className="rounded-lg border bg-background/80 p-6 shadow-lg backdrop-blur-sm">
          <div className="mb-5 grid grid-cols-2 gap-2">
            <Button type="button" variant={mode === "company" ? "default" : "outline"} onClick={() => setMode("company")}>Empresa</Button>
            <Button type="button" variant={mode === "superadmin" ? "default" : "outline"} onClick={() => setMode("superadmin")}>Superadministrador</Button>
          </div>
          <div className="mb-6 space-y-2">
            <h2 className="text-2xl font-bold">{t("login.title")}</h2>
            <p className="text-sm text-muted-foreground">
              {t("login.subtitle", { defaultValue: "Digite suas credenciais para acessar o sistema" })}
            </p>
          </div>

          {loginError && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Erro</AlertTitle>
              <AlertDescription>{loginError}</AlertDescription>
            </Alert>
          )}

          {mode === "company" ? (
            <form onSubmit={handleCompanyLogin} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="manager-email">E-mail</Label>
                <Input id="manager-email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} disabled={submitting} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="manager-password">Senha</Label>
                <Input id="manager-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} disabled={submitting} />
              </div>
              <Button type="submit" disabled={submitting} className="w-full">{submitting ? "Entrando..." : "Entrar"}</Button>
            </form>
          ) : <Form {...loginForm}>
            <form onSubmit={loginForm.handleSubmit(handleLogin)} className="space-y-4">
              {/* Provider selector kept in the tree but hidden — defaults to "api". */}
              <div className="hidden" aria-hidden="true">
                <FormSelect
                  required
                  name="provider"
                  label="Provider"
                  options={[
                    { value: "api", label: "API WhatsApp" },
                    { value: "go", label: "Evolution GO" },
                  ]}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="login-serverUrl">
                  {t("login.form.serverUrl")} <span className="text-rose-600">*</span>
                </Label>
                <Input
                  id="login-serverUrl"
                  type="text"
                  placeholder={window.location.origin}
                  disabled={submitting}
                  {...loginForm.register("serverUrl")}
                />
                {errors.serverUrl && <p className="text-sm text-destructive">{errors.serverUrl.message}</p>}
              </div>

              <div className="space-y-2">
                <Label htmlFor="login-apiKey">
                  {t("login.form.apiKey")} <span className="text-rose-600">*</span>
                </Label>
                <Input
                  id="login-apiKey"
                  type="password"
                  placeholder="Sua chave de API"
                  disabled={submitting}
                  {...loginForm.register("apiKey")}
                />
                {errors.apiKey && <p className="text-sm text-destructive">{errors.apiKey.message}</p>}
              </div>

              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t("login.button.connecting", { defaultValue: "Conectando..." })}
                  </>
                ) : (
                  t("login.button.login")
                )}
              </Button>
            </form>
          </Form>}
          <Link
            to="/"
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-md border border-primary/25 bg-primary/10 px-4 py-2.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar para Página Inicial
          </Link>
        </div>

        <div className="text-center text-xs text-muted-foreground">
          <p>
            © {new Date().getFullYear()} CloudBR Chat ·{" "}
            <a href="/manager/docs" className="underline hover:text-primary">
              Documentação
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}

export default Login;
