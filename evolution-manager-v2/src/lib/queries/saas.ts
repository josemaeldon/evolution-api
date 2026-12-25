import { useQuery } from "@tanstack/react-query";
import axios from "axios";

import { getToken, TOKEN_ID } from "./token";
import { getProvider } from "./token";

export type ManagerAccount = {
  id?: string;
  companyId?: string;
  name: string;
  email?: string;
  role: "superadmin" | "admin" | "user";
  signMessages?: boolean;
  voipAllowed?: boolean;
  company?: { id: string; name: string; logo?: string | null };
};

export type ManagerCompany = {
  id: string;
  name: string;
  logo: string | null;
  maxInstances: number;
  instanceCount: number;
  storageQuotaMb: number;
  storageBackend: "local" | "minio" | null;
  storageBucket: string | null;
  storageUsedBytes: number;
  active: boolean;
  voipEnabled: boolean | null;
  voipVoice: boolean;
  voipVideo: boolean;
  voipIncoming: boolean;
  voipOutgoing: boolean;
  maxVoipInstances: number;
  _count: { users: number; instances: number };
};

export type ManagerUser = {
  id: string;
  companyId: string;
  name: string;
  email: string;
  role: "admin" | "user";
  active: boolean;
  signMessages: boolean;
  voipAllowed: boolean;
};

export type UnassignedInstance = { id: string; name: string; connectionStatus: string; integration?: string; voipEnabled?: boolean | null; voipEffective?: boolean; voipReady?: boolean };

export const saasApi = axios.create({ withCredentials: true, timeout: 30000 });
saasApi.interceptors.request.use((config) => {
  config.baseURL = localStorage.getItem("managerSaas") === "company" || config.url === "/saas/login"
    ? window.location.origin
    : getToken(TOKEN_ID.API_URL) || window.location.origin;
  if (localStorage.getItem("managerSaas") === "company") {
    config.headers.delete("apikey");
  } else if (getToken(TOKEN_ID.TOKEN) && !config.headers.has("apikey")) {
    config.headers.set("apikey", getToken(TOKEN_ID.TOKEN));
  }
  return config;
});

export const useManagerAccount = () =>
  useQuery<ManagerAccount>({
    queryKey: ["saas", "me"],
    queryFn: async () => (await saasApi.get("/saas/me")).data,
    retry: false,
    staleTime: 30000,
    enabled: getProvider() === "api" && (!!getToken(TOKEN_ID.TOKEN) || localStorage.getItem("managerSaas") === "company"),
  });

export const signOutManager = async () => {
  try {
    await saasApi.post("/saas/logout");
  } finally {
    localStorage.removeItem("managerSaas");
  }
};
