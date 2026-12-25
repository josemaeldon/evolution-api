export type FormFieldType = "text" | "textarea" | "email" | "phone" | "number" | "date" | "select" | "checkbox";

export type FormField = {
  id: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  options?: string[];
};

export type ChatForm = {
  id: string;
  title: string;
  description: string | null;
  confirmationMessage: string;
  fields: FormField[];
  sections: string[] | null;
  mode: "single" | "permanent";
  publicToken: string | null;
  contribution: { enabled: boolean; amounts: number[]; allowCustom: boolean; provider?: string; accountId?: string } | null;
  createdAt: string;
};

export type FormSubmission = {
  id: string;
  remoteJid: string;
  contactName: string;
  answers: Record<string, string | boolean>;
  section: string | null;
  fields: FormField[];
  createdAt: string;
  payment?: { id: string; status: string; charge: { amount?: string } } | null;
};
