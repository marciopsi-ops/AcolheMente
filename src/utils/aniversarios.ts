import { isRegistroAtivoParaReajuste } from "./reajusteAnual";

export type ViaPacienteAniversario = "acessivel" | "corporativo" | "externo";
export type CollectionPacienteAniversario =
  | "acolhimentos"
  | "triagem_corporativa"
  | "pacientes";

export interface DataNascimentoParts {
  dia: number;
  mes: number; // 1..12
  ano: number | null;
  rawFmt: string; // DD/MM/AAAA ou DD/MM
}

export interface AniversarioCanaisRegistro {
  whatsapp?: boolean;
  email?: boolean;
  manual?: boolean;
  automatico?: boolean;
}

export interface AniversariantePaciente {
  id: string;
  collectionName: CollectionPacienteAniversario;
  via: ViaPacienteAniversario;
  viaLabel: string;
  nome: string;
  primeiroNome: string;
  telefone: string;
  email: string;
  dataNascimentoRaw: string;
  dataNascimentoFmt: string;
  dia: number;
  mes: number;
  anoNascimento: number | null;
  idadeAoCompletar: number | null;
  diasRestantes: number;
  mesmoMes: boolean;
  statusDia: "hoje" | "amanha" | "proximos_7_dias" | "este_mes" | "futuro";
  dataProximoAniversarioIso: string; // YYYY-MM-DD
  diaMesKey: string; // MM-DD
  profissionalId?: string;
  profissionalNome?: string;
  empresaNome?: string;
  aniversarioUltimoEnvioAno?: number;
  aniversarioUltimoEnvioEm?: string;
  aniversarioUltimoEnvioCanais?: AniversarioCanaisRegistro;
  enviadoEsteAno: boolean;
  rawDoc: any;
}

export const VIA_ANIVERSARIO_LABELS: Record<ViaPacienteAniversario, string> = {
  acessivel: "Acessível",
  corporativo: "Corporativo",
  externo: "Carteira Externa",
};

export const VIA_ANIVERSARIO_COLLECTIONS: Record<
  ViaPacienteAniversario,
  CollectionPacienteAniversario
> = {
  acessivel: "acolhimentos",
  corporativo: "triagem_corporativa",
  externo: "pacientes",
};

function validarDiaMes(dia: number, mes: number, ano: number | null): boolean {
  if (!Number.isInteger(dia) || !Number.isInteger(mes)) return false;
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
  const maxPorMes = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (dia > maxPorMes[mes - 1]) return false;
  if (ano !== null) {
    const currentYear = new Date().getFullYear();
    if (ano < 1900 || ano > currentYear) return false;
  }
  return true;
}

/**
 * Faz o parse de data de nascimento em fuso horário local, evitando deslocamento UTC (D-1).
 * Aceita YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DDMMYYYY, ISO timestamp, Date ou Firestore Timestamp.
 */
export function parseDataNascimentoParts(raw: any): DataNascimentoParts | null {
  if (!raw) return null;

  if (typeof raw?.toDate === "function") {
    try {
      const d: Date = raw.toDate();
      if (!isNaN(d.getTime())) {
        const dia = d.getDate();
        const mes = d.getMonth() + 1;
        const ano = d.getFullYear();
        if (!validarDiaMes(dia, mes, ano)) return null;
        return {
          dia,
          mes,
          ano,
          rawFmt: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`,
        };
      }
    } catch {
      return null;
    }
  }

  if (
    typeof raw === "object" &&
    (typeof raw.seconds === "number" || typeof raw._seconds === "number")
  ) {
    const sec = typeof raw.seconds === "number" ? raw.seconds : raw._seconds;
    const d = new Date(sec * 1000);
    if (!isNaN(d.getTime())) {
      const dia = d.getDate();
      const mes = d.getMonth() + 1;
      const ano = d.getFullYear();
      if (!validarDiaMes(dia, mes, ano)) return null;
      return {
        dia,
        mes,
        ano,
        rawFmt: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`,
      };
    }
  }

  if (raw instanceof Date && !isNaN(raw.getTime())) {
    const dia = raw.getDate();
    const mes = raw.getMonth() + 1;
    const ano = raw.getFullYear();
    if (!validarDiaMes(dia, mes, ano)) return null;
    return {
      dia,
      mes,
      ano,
      rawFmt: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`,
    };
  }

  const str = String(raw).trim();
  if (!str) return null;

  // YYYY-MM-DD ou YYYY-MM-DDTHH...
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const ano = parseInt(isoMatch[1], 10);
    const mes = parseInt(isoMatch[2], 10);
    const dia = parseInt(isoMatch[3], 10);
    if (!validarDiaMes(dia, mes, ano)) return null;
    return {
      dia,
      mes,
      ano,
      rawFmt: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`,
    };
  }

  // DD/MM/YYYY ou DD-MM-YYYY
  const brMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (brMatch) {
    const dia = parseInt(brMatch[1], 10);
    const mes = parseInt(brMatch[2], 10);
    let ano = parseInt(brMatch[3], 10);
    if (brMatch[3].length === 2) {
      const yy = new Date().getFullYear() % 100;
      ano = ano <= yy ? 2000 + ano : 1900 + ano;
    }
    if (!validarDiaMes(dia, mes, ano)) return null;
    return {
      dia,
      mes,
      ano,
      rawFmt: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`,
    };
  }

  // DD/MM (sem ano)
  const dmMatch = str.match(/^(\d{1,2})[/-](\d{1,2})$/);
  if (dmMatch) {
    const dia = parseInt(dmMatch[1], 10);
    const mes = parseInt(dmMatch[2], 10);
    if (!validarDiaMes(dia, mes, null)) return null;
    return {
      dia,
      mes,
      ano: null,
      rawFmt: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}`,
    };
  }

  // 8 dígitos DDMMYYYY ou YYYYMMDD
  const digits = str.replace(/\D/g, "");
  if (digits.length === 8) {
    const first4 = parseInt(digits.slice(0, 4), 10);
    const currentYear = new Date().getFullYear();
    if (first4 >= 1900 && first4 <= currentYear) {
      const ano = first4;
      const mes = parseInt(digits.slice(4, 6), 10);
      const dia = parseInt(digits.slice(6, 8), 10);
      if (validarDiaMes(dia, mes, ano)) {
        return {
          dia,
          mes,
          ano,
          rawFmt: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`,
        };
      }
    }
    const dia = parseInt(digits.slice(0, 2), 10);
    const mes = parseInt(digits.slice(2, 4), 10);
    const ano = parseInt(digits.slice(4, 8), 10);
    if (validarDiaMes(dia, mes, ano)) {
      return {
        dia,
        mes,
        ano,
        rawFmt: `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`,
      };
    }
  }

  return null;
}

export interface IdadePacienteAtual {
  idade: number;
  label: string;
  compactLabel: string;
  dataNascimentoFmt?: string;
}

/**
 * Calcula a idade atual exata (em anos completos, fuso local) a partir de
 * um documento de paciente (Acessível, Corporativo ou Externo) ou de uma string de data.
 * Faz fallback seguro para o campo numérico `idade` quando a data completa não está disponível.
 */
export function calcularIdadePacienteAtual(
  input: any,
  refDate: Date = new Date()
): IdadePacienteAtual | null {
  if (!input) return null;

  const isRawValue =
    typeof input === "string" ||
    typeof input === "number" ||
    input instanceof Date ||
    typeof input?.toDate === "function" ||
    (typeof input === "object" &&
      (typeof input.seconds === "number" || typeof input._seconds === "number"));

  const rawDob = isRawValue
    ? input
    : input.dataNascimento ||
      input.pacienteDataNascimento ||
      input.colaboradorDataNascimento ||
      input.nascimento ||
      input.dadosContrato?.pacienteDataNascimento ||
      input.dadosContrato?.dataNascimento ||
      "";

  const parts = parseDataNascimentoParts(rawDob);
  if (parts && parts.ano !== null) {
    const anoHoje = refDate.getFullYear();
    const mesHoje = refDate.getMonth() + 1;
    const diaHoje = refDate.getDate();

    let idade = anoHoje - parts.ano;
    if (mesHoje < parts.mes || (mesHoje === parts.mes && diaHoje < parts.dia)) {
      idade -= 1;
    }

    if (idade >= 0 && idade <= 125) {
      return {
        idade,
        label: idade === 1 ? "1 ano" : `${idade} anos`,
        compactLabel: `${idade}a`,
        dataNascimentoFmt: parts.rawFmt,
      };
    }
  }

  if (!isRawValue) {
    const rawIdade = input.idade ?? input.pacienteIdade ?? input.dadosContrato?.idade;
    if (rawIdade !== undefined && rawIdade !== null && String(rawIdade).trim() !== "") {
      const match = String(rawIdade).trim().match(/^\d{1,3}/);
      if (match) {
        const parsed = parseInt(match[0], 10);
        if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 125) {
          return {
            idade: parsed,
            label: parsed === 1 ? "1 ano" : `${parsed} anos`,
            compactLabel: `${parsed}a`,
          };
        }
      }
    }
  }

  return null;
}

function isAnoBissexto(ano: number): boolean {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

function diaAniversarioNoAno(dia: number, mes: number, ano: number): number {
  if (mes === 2 && dia === 29 && !isAnoBissexto(ano)) {
    return 28;
  }
  return dia;
}

export function isPacienteAtivoParaAniversario(
  via: ViaPacienteAniversario,
  registro: any,
  scope: "profissional" | "gestao" = "profissional"
): boolean {
  if (!registro) return false;
  if (registro.isPacienteTeste || registro.id === "paciente-teste-exemplo-padrao") {
    return false;
  }

  if (scope === "profissional") {
    return isRegistroAtivoParaReajuste(via, registro);
  }

  // Escopo Gestão: para acessíveis inclui pacientes em triagem/atendimento ativos
  if (via === "acessivel") {
    const st = String(registro.status || "").toLowerCase();
    if (
      registro.ativo === false ||
      registro.desligado === true ||
      st.includes("inativo") ||
      st.includes("alta") ||
      st.includes("rejeitad") ||
      st.includes("encerrad") ||
      st.includes("desist") ||
      st.includes("cancelad") ||
      st.includes("quebra") ||
      st.includes("devolvid") ||
      st.includes("standby")
    ) {
      return false;
    }
    if (
      registro.atribuicaoStatus === "Devolvido" ||
      registro.atribuicaoStatus === "Rejeitado" ||
      registro.atribuicaoStatus === "Recusado"
    ) {
      return false;
    }
    return true;
  }

  return isRegistroAtivoParaReajuste(via, registro);
}

export function extractPatientFieldsForVia(via: ViaPacienteAniversario, doc: any) {
  let nome = "";
  let telefone = "";
  let email = "";
  let empresaNome = "";

  if (via === "corporativo") {
    nome =
      doc.nomeDesejado ||
      doc.nomeSocial ||
      doc.nomeCivil ||
      doc.pacienteNomeCompleto ||
      (doc.beneficiarioTipo === "dependente" && doc.dependenteInfo
        ? doc.dependenteInfo
        : doc.colaboradorNome) ||
      doc.colaboradorNome ||
      doc.nome ||
      "Paciente Corporativo";
    telefone =
      doc.telefone ||
      doc.pacienteTelefone ||
      doc.colaboradorWhatsapp ||
      doc.colaboradorTelefone ||
      doc.whatsapp ||
      "";
    email = doc.email || doc.pacienteEmail || doc.colaboradorEmail || "";
    empresaNome = doc.empresaNome || doc.empresa || "";
  } else {
    nome =
      doc.nomeDesejado ||
      doc.nomeSocial ||
      doc.nomeCivil ||
      doc.nome ||
      doc.name ||
      "Paciente";
    telefone = doc.whatsapp || doc.telefone || "";
    email = doc.email || "";
    empresaNome = doc.empresa || doc.empresaNome || "";
  }

  const rawNasc =
    doc.dataNascimento ||
    doc.pacienteDataNascimento ||
    doc.colaboradorDataNascimento ||
    doc.nascimento ||
    "";

  const primeiroNome = String(nome).trim().split(/\s+/)[0] || "Paciente";

  return {
    nome: String(nome).trim(),
    primeiroNome,
    telefone: String(telefone).trim(),
    email: String(email).trim(),
    empresaNome: String(empresaNome).trim(),
    rawNasc,
  };
}

export function avaliarAniversarioPaciente(
  via: ViaPacienteAniversario,
  doc: any,
  refDate: Date = new Date(),
  options?: { onlyActive?: boolean; scope?: "profissional" | "gestao" }
): AniversariantePaciente | null {
  if (!doc || !doc.id) return null;
  const onlyActive = options?.onlyActive ?? true;
  const scope = options?.scope ?? "profissional";

  if (onlyActive && !isPacienteAtivoParaAniversario(via, doc, scope)) {
    return null;
  }

  const fields = extractPatientFieldsForVia(via, doc);
  const parts = parseDataNascimentoParts(fields.rawNasc);
  if (!parts) return null;

  const anoHoje = refDate.getFullYear();
  const mesHoje = refDate.getMonth() + 1;
  const diaHoje = refDate.getDate();
  const hojeNoon = new Date(anoHoje, mesHoje - 1, diaHoje, 12, 0, 0);

  const diaNesteAno = diaAniversarioNoAno(parts.dia, parts.mes, anoHoje);
  let alvoAno = anoHoje;
  let proximoAniversario = new Date(alvoAno, parts.mes - 1, diaNesteAno, 12, 0, 0);

  if (proximoAniversario.getTime() < hojeNoon.getTime()) {
    alvoAno = anoHoje + 1;
    const diaProxAno = diaAniversarioNoAno(parts.dia, parts.mes, alvoAno);
    proximoAniversario = new Date(alvoAno, parts.mes - 1, diaProxAno, 12, 0, 0);
  }

  const diasRestantes = Math.round(
    (proximoAniversario.getTime() - hojeNoon.getTime()) / 86400000
  );

  const mesmoMes = parts.mes === mesHoje;
  let statusDia: AniversariantePaciente["statusDia"] = "futuro";
  if (diasRestantes === 0) statusDia = "hoje";
  else if (diasRestantes === 1) statusDia = "amanha";
  else if (diasRestantes <= 7) statusDia = "proximos_7_dias";
  else if (mesmoMes) statusDia = "este_mes";

  const idadeAoCompletar =
    parts.ano !== null && alvoAno >= parts.ano ? alvoAno - parts.ano : null;

  const enviadoAno =
    typeof doc.aniversarioUltimoEnvioAno === "number"
      ? doc.aniversarioUltimoEnvioAno
      : undefined;

  const dataProximoAniversarioIso = `${alvoAno}-${String(parts.mes).padStart(
    2,
    "0"
  )}-${String(proximoAniversario.getDate()).padStart(2, "0")}`;

  const diaMesKey = `${String(parts.mes).padStart(2, "0")}-${String(
    parts.dia
  ).padStart(2, "0")}`;

  return {
    id: doc.id,
    collectionName: VIA_ANIVERSARIO_COLLECTIONS[via],
    via,
    viaLabel: VIA_ANIVERSARIO_LABELS[via],
    nome: fields.nome,
    primeiroNome: fields.primeiroNome,
    telefone: fields.telefone,
    email: fields.email,
    dataNascimentoRaw: String(fields.rawNasc || ""),
    dataNascimentoFmt: parts.rawFmt,
    dia: parts.dia,
    mes: parts.mes,
    anoNascimento: parts.ano,
    idadeAoCompletar,
    diasRestantes,
    mesmoMes,
    statusDia,
    dataProximoAniversarioIso,
    diaMesKey,
    profissionalId: doc.profissionalId,
    profissionalNome: doc.profissionalNome,
    empresaNome: fields.empresaNome || undefined,
    aniversarioUltimoEnvioAno: enviadoAno,
    aniversarioUltimoEnvioEm: doc.aniversarioUltimoEnvioEm,
    aniversarioUltimoEnvioCanais: doc.aniversarioUltimoEnvioCanais,
    enviadoEsteAno: enviadoAno === anoHoje,
    rawDoc: doc,
  };
}

export function coletarAniversariantesDasVias(params: {
  acolhimentos?: any[];
  fichasCorporativas?: any[];
  pacientesExternos?: any[];
  onlyActive?: boolean;
  scope?: "profissional" | "gestao";
  refDate?: Date;
}): AniversariantePaciente[] {
  const {
    acolhimentos = [],
    fichasCorporativas = [],
    pacientesExternos = [],
    onlyActive = true,
    scope = "profissional",
    refDate = new Date(),
  } = params;

  const seen = new Set<string>();
  const result: AniversariantePaciente[] = [];

  const pushIfValid = (via: ViaPacienteAniversario, item: any) => {
    if (!item?.id) return;
    const uniqueKey = `${VIA_ANIVERSARIO_COLLECTIONS[via]}:${item.id}`;
    if (seen.has(uniqueKey)) return;
    const avaliado = avaliarAniversarioPaciente(via, item, refDate, {
      onlyActive,
      scope,
    });
    if (avaliado) {
      seen.add(uniqueKey);
      result.push(avaliado);
    }
  };

  acolhimentos.forEach((a) => pushIfValid("acessivel", a));
  fichasCorporativas.forEach((f) => pushIfValid("corporativo", f));
  pacientesExternos.forEach((p) => pushIfValid("externo", p));

  result.sort((a, b) => {
    if (a.diasRestantes !== b.diasRestantes) {
      return a.diasRestantes - b.diasRestantes;
    }
    return a.nome.localeCompare(b.nome, "pt-BR");
  });

  return result;
}

export function buildAniversarioAlertItemId(
  via: ViaPacienteAniversario,
  entityId: string,
  ano: number
): string {
  return `bday-${via}-${entityId}-${ano}`;
}

export function getDiaMesKeyFromDate(d: Date): string {
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export function getDiaMesKeyFromIso(isoDate: string): string {
  const parts = String(isoDate || "").split("-");
  if (parts.length !== 3) return "";
  return `${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}`;
}

export function gerarMensagemAniversarioFallback(
  paciente: Pick<AniversariantePaciente, "primeiroNome" | "nome" | "profissionalNome">,
  profissionalNomeOverride?: string
): string {
  const prof = (profissionalNomeOverride || paciente.profissionalNome || "").trim();
  const assinatura = prof
    ? `\n\nCom carinho,\n*${prof}* · Equipe AcolheMente Saúde 🌿`
    : `\n\nCom carinho,\n*Equipe Projeto AcolheMente Saúde* 🌿`;

  return `Olá, *${paciente.primeiroNome}*! 🎂✨\n\nHoje é um dia muito especial e não poderíamos deixar de celebrar a sua vida!\n\nDesejamos um *Feliz Aniversário*, repleto de saúde emocional, leveza, paz, boas conexões e momentos significativos no seu novo ciclo.${assinatura}`;
}
