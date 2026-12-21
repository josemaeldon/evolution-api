import { AvatarImage } from "@evoapi/design-system/avatar";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useInstance } from "@/contexts/InstanceContext";
import { api } from "@/lib/queries/api";
import { getToken, TOKEN_ID } from "@/lib/queries/token";

// Observe the avatar rather than starting a WhatsApp lookup for all contacts.
export function ProfileAvatarImage({ jid, alt }: { jid?: string; alt: string }) {
  const { instance } = useInstance();
  const marker = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [source, setSource] = useState<{ key: string; url: string }>();
  const normalized = jid?.replace(/:\d+(?=@)/, "").replace(/@hosted\.lid$/, "@lid").replace(/@hosted$/, "@s.whatsapp.net");
  const validJid = normalized && /^(?:\d{1,20}@(lid|s\.whatsapp\.net)|\d{1,24}(?:-\d{1,24})?@g\.us)$/.test(normalized) ? normalized : undefined;
  const key = (instance?.id || "") + "|" + (validJid || "");
  useEffect(() => {
    const target = marker.current;
    if (!target || typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "100px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  const { data: picture } = useQuery<Blob | null>({
    queryKey: ["profile-avatar", getToken(TOKEN_ID.API_URL), instance?.id, validJid],
    enabled: Boolean(visible && instance?.id && instance?.name && validJid),
    queryFn: async ({ signal }) => {
      const response = await api.post<Blob>(
        "/chat/fetchProfilePictureImage/" + encodeURIComponent(instance!.name),
        { number: validJid },
        { responseType: "blob", signal, headers: { apikey: instance!.token } },
      );
      return response.status === 204 || !response.data?.size ? null : response.data;
    },
    staleTime: query => query.state.data ? 20 * 60_000 : 3 * 60_000,
    gcTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(() => {
    if (!picture) { setSource(undefined); return; }
    const url = URL.createObjectURL(picture);
    setSource({ key, url });
    return () => URL.revokeObjectURL(url);
  }, [key, picture]);
  return <>
    <span ref={marker} aria-hidden="true" className="pointer-events-none absolute inset-0" />
    {source?.key === key && <AvatarImage src={source.url} alt={alt} />}
  </>;
}
