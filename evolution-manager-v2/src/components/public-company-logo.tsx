import { useTheme } from "@/components/theme-provider";
import { CLOUD_BR_CHAT_LOGO, CLOUD_BR_CHAT_LOGO_DARK } from "@/lib/branding";

export type PublicCompanyBrand = { name: string; logo: string | null } | null;

export function PublicCompanyLogo({ brand }: { brand?: PublicCompanyBrand }) {
  const { theme } = useTheme();
  const logo = brand?.logo || (theme === "dark" ? CLOUD_BR_CHAT_LOGO_DARK : CLOUD_BR_CHAT_LOGO);
  return <img src={logo} alt={brand?.logo ? `Logo de ${brand.name}` : "CloudBR Chat"} className="h-9 max-w-full object-contain object-left" />;
}
