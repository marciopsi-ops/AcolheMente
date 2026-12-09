export function formatProfessionalName(name: string): string {
  if (!name) return "";
  return name.trim();
}

export function formatCnpj(val: string): string {
  if (!val) return "";
  const digits = val.replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  if (digits.length <= 12) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

export function isValidCnpj(cnpj: string): boolean {
  if (!cnpj) return false;
  const clean = cnpj.replace(/\D/g, "");
  return clean.length === 14;
}

export function getCnpjValidationError(cnpj: string, strict?: boolean): string {
  if (!cnpj) return strict ? "CNPJ é obrigatório." : "";
  if (!isValidCnpj(cnpj)) return "CNPJ inválido (deve conter 14 dígitos).";
  return "";
}

export function formatWhatsAppPhone(phone: string): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  return `55${digits}`;
}

export function buildWelcomeFirstContactMessage(params: Record<string, any>): string {
  const pName = (params.patientName || params.pacienteName || params.nome || "").trim() || "Paciente";
  const profName = (params.professionalName || params.profissionalNome || "").trim() || "Profissional";
  return `Olá, ${pName}! Aqui é o(a) Dr(a). ${profName}. Estou entrando em contato para conversarmos sobre o seu acolhimento e agendamento da nossa primeira sessão. Como você está?`;
}

export function formatFaixaSalarialPadrao(raw: string | number | undefined): string {
  if (raw === undefined || raw === null) return "";
  const str = String(raw).trim();
  if (!str) return "";

  const numericDirect = parseFloat(str.replace(/\./g, "").replace(",", "."));
  const isPureNumber = !isNaN(numericDirect) && !/[a-zA-Zá-úÁ-Ú]{3,}/.test(str.replace(/R\$/g, ""));

  if (isPureNumber) {
    try {
      return numericDirect.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    } catch {
      return `R$ ${numericDirect.toFixed(2).replace(".", ",")}`;
    }
  }

  return str;
}
