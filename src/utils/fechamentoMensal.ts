import type { SessaoFaturamentoItem } from "../components/PacienteFaturamentoSpreadsheet";
import { isSessaoCobravel } from "../components/PacienteFaturamentoSpreadsheet";

export type OrigemEnvioFechamento = "dashboard" | "ficha";
export type CanalEnvioFechamento = "whatsapp" | "copiado" | "manual";

export interface FechamentoEnviadoRegistro {
  competencia: string; // "YYYY-MM"
  enviadoEmIso: string; // ISO string
  canal: CanalEnvioFechamento;
  origem: OrigemEnvioFechamento;
  qtdSessoes: number;
  valorTotal: number;
  valorPendente: number;
}

export type StatusEnvioFechamento =
  | "enviado"
  | "desatualizado"
  | "pendente_envio"
  | "neutro";

export interface AvaliacaoStatusEnvioFechamento {
  status: StatusEnvioFechamento;
  competenciaAlvo?: string;
  registro?: FechamentoEnviadoRegistro;
  labelCurto: string;
  tooltip: string;
  competenciasPendentes?: string[];
}

export function isValidCompetenciaMes(comp?: string | null): comp is string {
  return Boolean(comp && /^\d{4}-\d{2}$/.test(comp));
}

export function formatCompetenciaCurta(comp?: string): string {
  if (!isValidCompetenciaMes(comp)) return comp || "—";
  const [ano, mes] = comp.split("-");
  const mesesCurtos = [
    "Jan",
    "Fev",
    "Mar",
    "Abr",
    "Mai",
    "Jun",
    "Jul",
    "Ago",
    "Set",
    "Out",
    "Nov",
    "Dez",
  ];
  const idx = parseInt(mes, 10) - 1;
  return `${mesesCurtos[idx] || mes}/${ano}`;
}

export function formatDataHoraBrIso(iso?: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const dia = String(d.getDate()).padStart(2, "0");
    const mes = String(d.getMonth() + 1).padStart(2, "0");
    const ano = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${dia}/${mes}/${ano} às ${hh}:${mm}`;
  } catch {
    return iso;
  }
}

export function formatOrigemCanalFechamento(reg?: FechamentoEnviadoRegistro): string {
  if (!reg) return "";
  const canalTxt =
    reg.canal === "whatsapp"
      ? "WhatsApp"
      : reg.canal === "copiado"
      ? "Texto copiado"
      : "Marcação manual";
  const origemTxt = reg.origem === "dashboard" ? "Dashboard" : "Ficha de Bordo";
  return `${canalTxt} · ${origemTxt}`;
}

export function sanitizeFechamentosEnviadosMap(
  raw?: Record<string, FechamentoEnviadoRegistro> | null
): Record<string, FechamentoEnviadoRegistro> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, FechamentoEnviadoRegistro> = {};
  Object.entries(raw).forEach(([k, v]) => {
    if (!isValidCompetenciaMes(k) || !v || typeof v !== "object") return;
    out[k] = {
      competencia: v.competencia || k,
      enviadoEmIso: String(v.enviadoEmIso || new Date().toISOString()),
      canal:
        v.canal === "whatsapp" || v.canal === "copiado" || v.canal === "manual"
          ? v.canal
          : "whatsapp",
      origem: v.origem === "dashboard" || v.origem === "ficha" ? v.origem : "dashboard",
      qtdSessoes: Number(v.qtdSessoes) || 0,
      valorTotal: Number(v.valorTotal) || 0,
      valorPendente: Number(v.valorPendente) || 0,
    };
  });
  return out;
}

/**
 * Avalia o status da sinalização de fechamento mensal ("bolinha"):
 * - 🟢 enviado: registro presente para a competência sem divergência pendente (ou já quitado)
 * - 🟠 desatualizado: registro presente, há pendência > 0 e houve alteração na quantidade/valores cobráveis
 * - 🔴 pendente_envio: sem envio, há sessões cobráveis com saldo pendente > 0, e:
 *      competencia < mesAtualStr OU (competencia === mesAtualStr && diaHoje >= 25)
 * - ⚪ neutro: antes do dia 25 do mês vigente, competência futura, sem sessões cobráveis ou sem saldo pendente
 */
export function avaliarStatusEnvioFechamento(params: {
  competencia: string;
  fechamentosEnviados?: Record<string, FechamentoEnviadoRegistro> | null;
  qtdSessoesCobraveis: number;
  totalFaturado: number;
  totalPendente: number;
  dataRef?: Date;
}): AvaliacaoStatusEnvioFechamento {
  const {
    competencia,
    fechamentosEnviados,
    qtdSessoesCobraveis,
    totalFaturado,
    totalPendente,
    dataRef = new Date(),
  } = params;

  if (!isValidCompetenciaMes(competencia)) {
    return {
      status: "neutro",
      competenciaAlvo: competencia,
      labelCurto: "Sem competência",
      tooltip: "Selecione um mês específico para controlar o envio do fechamento.",
    };
  }

  const mesAtualStr = `${dataRef.getFullYear()}-${String(dataRef.getMonth() + 1).padStart(2, "0")}`;
  const diaHoje = dataRef.getDate();
  const registro = fechamentosEnviados?.[competencia];

  if (registro) {
    const mudouQtd = qtdSessoesCobraveis !== Number(registro.qtdSessoes || 0);
    const mudouTotal = Math.abs(totalFaturado - Number(registro.valorTotal || 0)) > 0.01;
    const aumentouPendencia =
      totalPendente > Number(registro.valorPendente || 0) + 0.01;

    if (totalPendente > 0.01 && (mudouQtd || mudouTotal || aumentouPendencia)) {
      return {
        status: "desatualizado",
        competenciaAlvo: competencia,
        registro,
        labelCurto: "Alterado · Reenviar",
        tooltip: `Fechamento de ${formatCompetenciaCurta(competencia)} enviado em ${formatDataHoraBrIso(
          registro.enviadoEmIso
        )}, mas houve alterações posteriores (${qtdSessoesCobraveis} item(ns), R$ ${totalPendente.toFixed(
          2
        )} pendente). Clique para gerenciar ou reenviar.`,
      };
    }

    return {
      status: "enviado",
      competenciaAlvo: competencia,
      registro,
      labelCurto: "Enviado",
      tooltip: `Fechamento de ${formatCompetenciaCurta(competencia)} enviado em ${formatDataHoraBrIso(
        registro.enviadoEmIso
      )} (${formatOrigemCanalFechamento(registro)}).${
        totalPendente <= 0.01 ? " Totalmente quitado." : ""
      } Clique para opções.`,
    };
  }

  if (qtdSessoesCobraveis <= 0 || totalPendente <= 0.01) {
    return {
      status: "neutro",
      competenciaAlvo: competencia,
      labelCurto: totalPendente <= 0.01 && qtdSessoesCobraveis > 0 ? "Quitado" : "Sem pendência",
      tooltip:
        qtdSessoesCobraveis <= 0
          ? `Nenhuma sessão/serviço cobrável em ${formatCompetenciaCurta(competencia)}.`
          : `Sem saldo pendente em ${formatCompetenciaCurta(competencia)}. Clique se desejar marcar o envio manualmente.`,
    };
  }

  if (competencia < mesAtualStr) {
    return {
      status: "pendente_envio",
      competenciaAlvo: competencia,
      labelCurto: "Envio pendente",
      tooltip: `Fechamento de ${formatCompetenciaCurta(
        competencia
      )} ainda não enviado (competência vencida com saldo pendente). Clique para enviar ou marcar.`,
    };
  }

  if (competencia === mesAtualStr && diaHoje >= 25) {
    return {
      status: "pendente_envio",
      competenciaAlvo: competencia,
      labelCurto: "Envio pendente",
      tooltip: `Fechamento de ${formatCompetenciaCurta(
        competencia
      )} pendente de envio (alerta ativo a partir do dia 25). Clique para enviar ou marcar.`,
    };
  }

  if (competencia === mesAtualStr) {
    return {
      status: "neutro",
      competenciaAlvo: competencia,
      labelCurto: "Aguard. dia 25",
      tooltip: `Mês em curso (${formatCompetenciaCurta(
        competencia
      )}): alerta vermelho ativa a partir do dia 25. Clique se já enviou antecipadamente.`,
    };
  }

  return {
    status: "neutro",
    competenciaAlvo: competencia,
    labelCurto: "Competência futura",
    tooltip: `Competência futura (${formatCompetenciaCurta(competencia)}).`,
  };
}

/**
 * Avalia todas as competências presentes nas sessões quando o usuário está na visão "todas".
 */
export function avaliarStatusEnvioMultiCompetencia(params: {
  sessoesCobraveis: SessaoFaturamentoItem[];
  fechamentosEnviados?: Record<string, FechamentoEnviadoRegistro> | null;
  dataRef?: Date;
}): AvaliacaoStatusEnvioFechamento {
  const { sessoesCobraveis, fechamentosEnviados, dataRef = new Date() } = params;

  const porMes = new Map<
    string,
    { qtd: number; total: number; pendente: number }
  >();

  sessoesCobraveis.forEach((s) => {
    if (!isSessaoCobravel(s)) return;
    const comp = (s.data || "").substring(0, 7);
    if (!isValidCompetenciaMes(comp)) return;
    const prev = porMes.get(comp) || { qtd: 0, total: 0, pendente: 0 };
    const val = Number(s.valor) || 0;
    prev.qtd += 1;
    prev.total += val;
    if (s.statusPagamento !== "pago") {
      prev.pendente += val;
    }
    porMes.set(comp, prev);
  });

  // Garante que meses apenas marcados manualmente também sejam considerados se não houver sessão
  if (fechamentosEnviados) {
    Object.keys(fechamentosEnviados).forEach((comp) => {
      if (isValidCompetenciaMes(comp) && !porMes.has(comp)) {
        porMes.set(comp, { qtd: 0, total: 0, pendente: 0 });
      }
    });
  }

  const competenciasOrdenadas = Array.from(porMes.keys()).sort().reverse();
  const avaliacoes = competenciasOrdenadas.map((comp) => {
    const info = porMes.get(comp)!;
    return avaliarStatusEnvioFechamento({
      competencia: comp,
      fechamentosEnviados,
      qtdSessoesCobraveis: info.qtd,
      totalFaturado: info.total,
      totalPendente: info.pendente,
      dataRef,
    });
  });

  const pendentes = avaliacoes.filter((a) => a.status === "pendente_envio");
  if (pendentes.length > 0) {
    const listaComps = pendentes
      .map((p) => formatCompetenciaCurta(p.competenciaAlvo))
      .join(", ");
    return {
      status: "pendente_envio",
      competenciaAlvo: pendentes[0].competenciaAlvo,
      labelCurto:
        pendentes.length === 1
          ? `Pend. (${formatCompetenciaCurta(pendentes[0].competenciaAlvo)})`
          : `${pendentes.length} meses pend.`,
      tooltip: `Competência(s) com fechamento pendente de envio: ${listaComps}. Clique para escolher o mês e enviar ou marcar.`,
      competenciasPendentes: pendentes
        .map((p) => p.competenciaAlvo!)
        .filter(Boolean),
    };
  }

  const desatualizados = avaliacoes.filter((a) => a.status === "desatualizado");
  if (desatualizados.length > 0) {
    return {
      ...desatualizados[0],
      labelCurto: `Alterado (${formatCompetenciaCurta(desatualizados[0].competenciaAlvo)})`,
    };
  }

  const enviados = avaliacoes.filter((a) => a.status === "enviado");
  if (enviados.length > 0) {
    return {
      ...enviados[0],
      labelCurto: `Enviado (${formatCompetenciaCurta(enviados[0].competenciaAlvo)})`,
    };
  }

  return {
    status: "neutro",
    competenciaAlvo: competenciasOrdenadas[0],
    labelCurto: "Sem pendência",
    tooltip:
      "Nenhuma competência em aberto após o dia 25. Clique para registrar envio de um mês específico.",
  };
}
