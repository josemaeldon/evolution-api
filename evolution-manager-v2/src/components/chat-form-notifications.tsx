import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";

import { useInstance } from "@/contexts/InstanceContext";
import { api } from "@/lib/queries/api";

type FormNotification = { id: string; formId: string; formTitle: string; submittedAt: string };

export function ChatFormNotifications() {
  const { instance } = useInstance();
  const { data = [] } = useQuery<FormNotification[]>({
    queryKey: ["chatFormNotifications", instance?.name],
    queryFn: async () => (await api.get(`/forms/${instance?.name}/notifications`)).data,
    enabled: !!instance?.name && localStorage.getItem("managerSaas") === "company",
    refetchInterval: 15000,
  });

  useEffect(() => {
    if (!instance?.id || !data.length) return;
    for (const notification of [...data].reverse()) {
      const storageKey = `chat-form-submission-notified:${notification.id}`;
      if (localStorage.getItem(storageKey)) continue;
      localStorage.setItem(storageKey, "1");
      toast.info(
        <div>
          <p className="font-medium">Formulário preenchido</p>
          <p className="text-sm">“{notification.formTitle}” foi respondido e está disponível.</p>
          <Link
            className="mt-2 inline-block font-semibold underline"
            to={`/manager/instance/${encodeURIComponent(instance.id)}/forms?formId=${encodeURIComponent(notification.formId)}`}>
            Abrir formulário e respostas
          </Link>
        </div>,
        { autoClose: 12000 },
      );
    }
  }, [data, instance?.id]);

  return null;
}
