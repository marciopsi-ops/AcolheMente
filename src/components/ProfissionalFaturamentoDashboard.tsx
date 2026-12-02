import React, { useState, useMemo, useEffect } from "react";
import {
  Calendar,
  DollarSign,
  TrendingUp,
  CheckCircle2,
  Clock,
  Building2,
  Briefcase,
  User,
  Globe,
  Search,
  ExternalLink,
  MessageCircle,
  FileSpreadsheet,
  Download,
  ArrowUpDown,
  Banknote,
  Wallet,
  TrendingDown,
  Layers,
  FileText,
  EyeOff,
  AlertTriangle,
  X,
  UserX,
  RotateCcw,
  XCircle,
  Send,
  Check,
} from "lucide-react";
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../lib/firebase";
import {
  SessaoFaturamentoItem,
  DadosPessoaJuridica,
  resolveStatusFiscalSessao,
  isSessaoCobravel,
} from "./PacienteFaturamentoSpreadsheet";
import { EmpresaClienteB2B, ServicoB2BFaturamentoItem } from "../types/empresaB2B";
import {
  PerfilFaturamentoItem,
  normalizePerfisFaturamento,
  resolvePerfilFaturamentoAtivo,
  shouldDeclararIrForItem,
  formatPerfilCurtoLabel,
  getOfertaDocumentoFechamento,
} from "../types/faturamento";
import {
  ExpenseItem,
  resolveStoredExpenses,
  filterExpensesByCriteria,
  resolveExpenseSector,
} from "./ProfissionalDespesasDashboard";
import {
  FechamentoEnviadoRegistro,
  avaliarStatusEnvioFechamento,
  avaliarStatusEnvioMultiCompetencia,
  formatCompetenciaCurta,
  formatDataHoraBrIso,
  formatOrigemCanalFechamento,
  isValidCompetenciaMes,
  sanitizeFechamentosEnviadosMap,
} from "../utils/fechamentoMensal";

export interface ItemPacienteFinanceiro {
  id: string;
  nome: string;
  cpf?: string;
  email?: string;
  telefone?: string;
  origemTipo: "particular" | "corporativo" | "externo" | "empresa_b2b";
  origemNome: string;
  perfilFaturamento: "PF" | "PJ";
  perfilFaturamentoId?: string;
  valorSessaoPadrao: number;
  sessoes: SessaoFaturamentoItem[];
  rawObject: any;
}

interface ProfissionalFaturamentoDashboardProps {
  pacientesParticulares: any[];
  fichasCorporativas: any[];
  pacientesExternos?: any[];
  empresasB2B?: EmpresaClienteB2B[];
  isPlanoAvancado?: boolean;
  dadosPJ?: DadosPessoaJuridica;
  companyData?: any;
  faturamentoPadrao?: "PF" | "PJ";
  perfisFaturamento?: PerfilFaturamentoItem[];
  profissionalNome?: string;
  profissionalCpf?: string;
  chavePix?: string;
  profissionalId?: string;
  despesasProfissionais?: ExpenseItem[];
  onIrParaDespesas?: () => void;
  onSelecionarPacienteParticular?: (paciente: any) => void;
  onSelecionarFichaCorporativa?: (ficha: any) => void;
  onSelecionarPacienteExterno?: (paciente: any) => void;
  onSelecionarEmpresaB2B?: (empresa: EmpresaClienteB2B) => void;
  onLocalSyncItem?: (
    origemTipo: "particular" | "corporativo" | "externo" | "empresa_b2b",
    id: string,
    patch: Record<string, any>
  ) => void;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
  onReceitaBrutaChange?: (val: number) => void;
}

export function ProfissionalFaturamentoDashboard({
  pacientesParticulares,
  fichasCorporativas,
  pacientesExternos,
  empresasB2B,
  isPlanoAvancado,
  dadosPJ,
  companyData,
  faturamentoPadrao,
  perfisFaturamento,
  profissionalNome,
  profissionalCpf,
  chavePix,
  profissionalId,
  despesasProfissionais,
  onIrParaDespesas,
  onSelecionarPacienteParticular,
  onSelecionarFichaCorporativa,
  onSelecionarPacienteExterno,
  onSelecionarEmpresaB2B,
  onLocalSyncItem,
  showToast,
  onReceitaBrutaChange,
}: ProfissionalFaturamentoDashboardProps) {
  const hoje = new Date();
  const mesAtualStr = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;

  const [competenciaSelecionada, setCompetenciaSelecionada] = useState<string>(mesAtualStr);
  const [filtroOrigem, setFiltroOrigem] = useState<
    | "todas"
    | "setor_clinico"
    | "empresa_b2b"
    | "particular"
    | "corporativo"
    | "externo"
  >("todas");
  const [filtroPerfilEmissao, setFiltroPerfilEmissao] = useState<string>("todos");
  const [filtroStatusPagamento, setFiltroStatusPagamento] = useState<
    "todos" | "pendente" | "quitado"
  >("todos");
  const [filtroStatusFiscal, setFiltroStatusFiscal] = useState<
    "todos" | "pendente" | "emitido"
  >("todos");
  const [filtroFechamento, setFiltroFechamento] = useState<
    "todos" | "nao_enviado" | "pendente_envio" | "enviado"
  >("todos");
  const [buscaPaciente, setBuscaPaciente] = useState<string>("");
  const [ordemColuna, setOrdemColuna] = useState<"nome" | "total" | "pendente" | "sessoes">(
    "total"
  );
  const [ordemDirecao, setOrdemDirecao] = useState<"asc" | "desc">("desc");
  const [salvandoBadgeKey, setSalvandoBadgeKey] = useState<string | null>(null);
  const [salvandoFechamentoKey, setSalvandoFechamentoKey] = useState<string | null>(null);
  const [itemConfirmacaoQuitacaoKey, setItemConfirmacaoQuitacaoKey] = useState<string | null>(
    null
  );
  const [modalStatusEnvio, setModalStatusEnvio] = useState<{
    itemKey: string;
    competencia: string;
    modo: "gerenciar" | "selecionar_mes_wpp";
  } | null>(null);
  const [agendamentosProfissional, setAgendamentosProfissional] = useState<any[]>([]);

  useEffect(() => {
    if (!profissionalId) {
      setAgendamentosProfissional([]);
      return;
    }
    const q = query(
      collection(db, "agendamentos"),
      where("profissionalId", "==", profissionalId)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: any[] = [];
        snap.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() });
        });
        setAgendamentosProfissional(list);
      },
      (err) => {
        console.error("Erro ao consultar agendamentos no consolidado:", err);
        try {
          handleFirestoreError(err, OperationType.GET, "agendamentos");
        } catch {}
      }
    );
    return () => unsub();
  }, [profissionalId]);

  const padraoViaClinica: "PF" | "PJ" = faturamentoPadrao === "PJ" ? "PJ" : "PF";

  const listaPerfis = useMemo(
    () =>
      normalizePerfisFaturamento({
        perfisFaturamento,
        dadosPJ,
        companyData,
        faturamentoPadrao: padraoViaClinica,
        cpf: profissionalCpf,
        chavePix,
        name: profissionalNome,
      }),
    [perfisFaturamento, dadosPJ, companyData, padraoViaClinica, profissionalCpf, chavePix, profissionalNome]
  );

  // Normalização unificada: Triagem Acessível + Convênio Corporativo + Carteira Externa + Empresas B2B
  const todosItensPacientes = useMemo<ItemPacienteFinanceiro[]>(() => {
    const lista: ItemPacienteFinanceiro[] = [];

    (pacientesParticulares || []).forEach((p) => {
      const sessoes: SessaoFaturamentoItem[] = Array.isArray(p.historicoSessoes)
        ? p.historicoSessoes
        : [];

      lista.push({
        id: p.id,
        nome: p.nome || p.nomeCompleto || "Paciente Particular",
        cpf: p.cpf || p.pacienteCpf || "",
        email: p.email || p.pacienteEmail || "",
        telefone: p.telefone || p.whatsapp || "",
        origemTipo: "particular",
        origemNome: "Triagem Acessível",
        perfilFaturamento: (p.perfilFaturamento as "PF" | "PJ") || padraoViaClinica,
        perfilFaturamentoId: p.perfilFaturamentoId,
        valorSessaoPadrao: Number(p.valorSessao || 100),
        sessoes,
        rawObject: p,
      });
    });

    (fichasCorporativas || []).forEach((f) => {
      const sessoes: SessaoFaturamentoItem[] = Array.isArray(f.historicoSessoes)
        ? f.historicoSessoes
        : [];

      const pNome =
        f.nomeCivil ||
        f.pacienteNomeCompleto ||
        f.dadosContrato?.pacienteNome ||
        (f.beneficiarioTipo === "dependente" && f.dependenteInfo
          ? f.dependenteInfo
          : f.colaboradorNome) ||
        f.colaboradorNome ||
        f.nome ||
        "Paciente Corporativo";

      lista.push({
        id: f.id,
        nome: pNome,
        cpf: f.cpf || f.pacienteCpf || f.dadosContrato?.pacienteCpf || "",
        email: f.email || f.pacienteEmail || f.colaboradorEmail || "",
        telefone:
          f.telefone ||
          f.pacienteTelefone ||
          f.colaboradorTelefone ||
          f.colaboradorWhatsapp ||
          "",
        origemTipo: "corporativo",
        origemNome: "Convênio Corporativo",
        perfilFaturamento: (f.perfilFaturamento as "PF" | "PJ") || padraoViaClinica,
        perfilFaturamentoId: f.perfilFaturamentoId,
        valorSessaoPadrao: Number(f.valorSessao || 80),
        sessoes,
        rawObject: f,
      });
    });

    if (
      pacientesExternos &&
      (isPlanoAvancado || pacientesExternos.length > 0)
    ) {
      pacientesExternos.forEach((p) => {
        const sessoes: SessaoFaturamentoItem[] = Array.isArray(p.historicoSessoes)
          ? p.historicoSessoes
          : [];

        lista.push({
          id: p.id,
          nome: p.nome || p.nomeCompleto || "Paciente Externo",
          cpf: p.cpf || p.pacienteCpf || "",
          email: p.email || p.pacienteEmail || "",
          telefone: p.telefone || p.whatsapp || "",
          origemTipo: "externo",
          origemNome: "Carteira Externa",
          perfilFaturamento: (p.perfilFaturamento as "PF" | "PJ") || padraoViaClinica,
          perfilFaturamentoId: p.perfilFaturamentoId,
          valorSessaoPadrao: Number(p.valorSessao || 100),
          sessoes,
          rawObject: p,
        });
      });
    }

    if (empresasB2B && (isPlanoAvancado || empresasB2B.length > 0)) {
      empresasB2B.forEach((emp) => {
        const servicosRaw = Array.isArray(emp.historicoServicos)
          ? emp.historicoServicos
          : [];

        const sessoesMapeadas: SessaoFaturamentoItem[] = servicosRaw.map((srv) => ({
          id: srv.id,
          numeroSessao: srv.numeroItem || 1,
          data: srv.data || "",
          horario: srv.horario,
          modalidade: srv.modalidade || "online",
          statusAtendimento:
            srv.statusExecucao === "cancelado"
              ? "desmarcada_antecedencia"
              : "realizada",
          valor: Number(srv.valor || 0),
          statusPagamento: srv.statusPagamento || "pendente",
          dataPagamento: srv.dataPagamento,
          formaPagamento:
            srv.formaPagamento === "Pix" ||
            srv.formaPagamento === "Cartão" ||
            srv.formaPagamento === "Dinheiro"
              ? srv.formaPagamento
              : srv.formaPagamento === "TED / Transferência"
              ? "Transferência"
              : "Outro",
          observacoes: srv.descricaoServico,
          perfilFaturamentoId: srv.perfilFaturamentoId || emp.perfilFaturamentoId,
          declararIrOverride: srv.declararIrOverride,
          statusFiscal:
            srv.statusNotaFiscal === "emitida"
              ? "emitido"
              : srv.statusNotaFiscal === "dispensada"
              ? "dispensado"
              : "pendente",
        }));

        lista.push({
          id: emp.id,
          nome: emp.nomeFantasia || emp.razaoSocial || "Empresa Cliente",
          cpf: emp.cnpj || "",
          email: emp.emailFinanceiroNf || emp.contatoEmail || "",
          telefone: emp.contatoTelefone || "",
          origemTipo: "empresa_b2b",
          origemNome: "Empresas (B2B)",
          perfilFaturamento: emp.perfilFaturamento || "PJ",
          perfilFaturamentoId: emp.perfilFaturamentoId,
          valorSessaoPadrao: Number(emp.valorServicoPadrao || 0),
          sessoes: sessoesMapeadas,
          rawObject: emp,
        });
      });
    }

    return lista;
  }, [
    pacientesParticulares,
    fichasCorporativas,
    pacientesExternos,
    empresasB2B,
    isPlanoAvancado,
  ]);

  const todasDespesas = useMemo(
    () =>
      resolveStoredExpenses(
        profissionalId || "prof_default",
        despesasProfissionais
      ),
    [profissionalId, despesasProfissionais]
  );

  const mesesDisponiveis = useMemo(() => {
    const setMeses = new Set<string>();
    setMeses.add(mesAtualStr);

      todosItensPacientes.forEach((p) => {
      p.sessoes.forEach((s) => {
        if (s.data && s.data.length >= 7) {
          const anoMes = s.data.substring(0, 7);
          setMeses.add(anoMes);
        }
      });
    });

    agendamentosProfissional.forEach((ag) => {
      if (ag?.data && ag.data.length >= 7) {
        setMeses.add(ag.data.substring(0, 7));
      }
    });

    todasDespesas.forEach((d) => {
      if (d.date && d.date.length >= 7) {
        setMeses.add(d.date.substring(0, 7));
      }
    });

    return Array.from(setMeses).sort().reverse();
  }, [todosItensPacientes, todasDespesas, mesAtualStr]);

  const fmtMesExtenso = (strAnoMes: string) => {
    if (!strAnoMes || strAnoMes === "todas") return "Todas as Competências";
    const [ano, mes] = strAnoMes.split("-");
    const meses = [
      "Janeiro",
      "Fevereiro",
      "Março",
      "Abril",
      "Maio",
      "Junho",
      "Julho",
      "Agosto",
      "Setembro",
      "Outubro",
      "Novembro",
      "Dezembro",
    ];
    const idx = parseInt(mes, 10) - 1;
    return `${meses[idx] || mes} de ${ano}`;
  };

  const fmtMoeda = (val: number) =>
    `R$ ${Number(val || 0).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const dadosConsolidados = useMemo(() => {
    const linhas = todosItensPacientes.map((paciente) => {
      const perfilPadraoFicha = resolvePerfilFaturamentoAtivo(
        listaPerfis,
        paciente.perfilFaturamentoId,
        paciente.perfilFaturamento
      );

      const sessoesFichaPeriodo = paciente.sessoes.filter((s) => {
        if (competenciaSelecionada === "todas") return true;
        return s.data && s.data.startsWith(competenciaSelecionada);
      });

      // Mescla eventuais agendamentos da Agenda do mesmo paciente no período que ainda não tenham sido espelhados na ficha
      const idsNaFicha = new Set(sessoesFichaPeriodo.map((s) => s.id));
      const chavesDataHoraFicha = new Set(
        sessoesFichaPeriodo.map((s) => `${s.data}|${s.horario || ""}`)
      );

      const statusAgendaMap: Record<
        string,
        SessaoFaturamentoItem["statusAtendimento"]
      > = {
        agendada: "agendada",
        realizada: "realizada",
        falta_cobrada: "falta_cobrada",
        remarcada: "desmarcada_antecedencia",
        cancelada: "cancelada_sem_cobranca",
      };

      const extrasDaAgenda: SessaoFaturamentoItem[] =
        paciente.origemTipo === "empresa_b2b"
          ? []
          : agendamentosProfissional
              .filter((ag) => {
                if (!ag || ag.pacienteId !== paciente.id) return false;
                if (
                  competenciaSelecionada !== "todas" &&
                  (!ag.data || !ag.data.startsWith(competenciaSelecionada))
                ) {
                  return false;
                }
                if (idsNaFicha.has(ag.id)) return false;
                if (chavesDataHoraFicha.has(`${ag.data}|${ag.horario || ""}`)) {
                  return false;
                }
                return true;
              })
              .map((ag, idxExtra) => ({
                id: ag.id,
                numeroSessao: sessoesFichaPeriodo.length + idxExtra + 1,
                data: ag.data || "",
                horario: ag.horario || "",
                modalidade: ag.modalidade === "presencial" ? "presencial" : "online",
                statusAtendimento: statusAgendaMap[ag.status] || "agendada",
                valor: Number(ag.valor ?? paciente.valorSessaoPadrao ?? 100),
                statusPagamento: "pendente",
                observacoes: ag.observacoes,
              }));

      const sessoesPeriodo = [...sessoesFichaPeriodo, ...extrasDaAgenda].sort(
        (a, b) =>
          `${a.data || ""} ${a.horario || ""}`.localeCompare(
            `${b.data || ""} ${b.horario || ""}`
          )
      );

      const sessoesValidasBrutas = sessoesPeriodo.filter((s) =>
        isSessaoCobravel(s)
      );

      // Filtra as sessões da linha quando um filtro de Emissão/Perfil específico está ativo
      const sessoesValidas = sessoesValidasBrutas.filter((s) => {
        if (filtroPerfilEmissao === "todos") return true;
        const pSessao = resolvePerfilFaturamentoAtivo(
          listaPerfis,
          s.perfilFaturamentoId || paciente.perfilFaturamentoId,
          paciente.perfilFaturamento
        );
        const declaraIr = shouldDeclararIrForItem(s, pSessao);

        if (filtroPerfilEmissao === "PF") return pSessao.via === "PF";
        if (filtroPerfilEmissao === "PF_IR") return pSessao.via === "PF" && declaraIr;
        if (filtroPerfilEmissao === "PF_SEM_IR") return pSessao.via === "PF" && !declaraIr;
        if (filtroPerfilEmissao === "PJ") return pSessao.via === "PJ";
        if (filtroPerfilEmissao.startsWith("perfil:")) {
          const targetId = filtroPerfilEmissao.replace("perfil:", "");
          return pSessao.id === targetId;
        }
        return true;
      });

      let totalFaturadoPaciente = 0;
      let totalPagoPaciente = 0;
      let subtotalPfTributavel = 0;
      let subtotalPfSemIr = 0;
      let subtotalPj = 0;
      let fiscalEmitidosCount = 0;
      let fiscalPendentesCount = 0;
      let fiscalDispensadosCount = 0;
      let temViaPj = false;
      let temViaPf = false;

      sessoesValidas.forEach((s) => {
        const val = Number(s.valor) || 0;
        totalFaturadoPaciente += val;
        if (s.statusPagamento === "pago") {
          totalPagoPaciente += val;
        }

        const pSessao = resolvePerfilFaturamentoAtivo(
          listaPerfis,
          s.perfilFaturamentoId || paciente.perfilFaturamentoId,
          paciente.perfilFaturamento
        );
        if (pSessao.via === "PJ") {
          subtotalPj += val;
          temViaPj = true;
        } else if (shouldDeclararIrForItem(s, pSessao)) {
          subtotalPfTributavel += val;
          temViaPf = true;
        } else {
          subtotalPfSemIr += val;
          temViaPf = true;
        }

        const stFiscal = resolveStatusFiscalSessao(s, pSessao);
        if (stFiscal === "emitido") {
          fiscalEmitidosCount++;
        } else if (stFiscal === "dispensado") {
          fiscalDispensadosCount++;
        } else {
          fiscalPendentesCount++;
        }
      });

      const totalPendentePaciente = Math.max(0, totalFaturadoPaciente - totalPagoPaciente);

      const statusFiscalGeral: "sem_sessao" | "emitido" | "parcial" | "pendente" | "dispensado" =
        sessoesValidas.length === 0
          ? "sem_sessao"
          : fiscalPendentesCount === 0 && fiscalEmitidosCount === 0
          ? "dispensado"
          : fiscalPendentesCount === 0
          ? "emitido"
          : fiscalEmitidosCount > 0
          ? "parcial"
          : "pendente";

      const tipoDocFiscal: "NF" | "Recibo" | "NF/Rec." =
        temViaPj && temViaPf
          ? "NF/Rec."
          : temViaPj
          ? "NF"
          : temViaPf
          ? "Recibo"
          : perfilPadraoFicha.via === "PJ"
          ? "NF"
          : "Recibo";

      const realizadasCount = sessoesValidas.filter(
        (s) => s.statusAtendimento === "realizada"
      ).length;
      const faltasCobradasCount = sessoesValidas.filter(
        (s) => s.statusAtendimento === "falta_cobrada"
      ).length;
      const sessoesSemBaixaCount = sessoesPeriodo.filter(
        (s) => s.statusAtendimento === "agendada" && s.statusPagamento !== "pago"
      ).length;
      const sessoesIsentasCount = sessoesPeriodo.filter(
        (s) => !isSessaoCobravel(s) && s.statusAtendimento !== "agendada"
      ).length;

      const fechamentosEnviados = sanitizeFechamentosEnviadosMap(
        paciente.rawObject?.fechamentosEnviados
      );
      const statusEnvioInfo =
        competenciaSelecionada === "todas"
          ? avaliarStatusEnvioMultiCompetencia({
              sessoesCobraveis: sessoesValidas,
              fechamentosEnviados,
              dataRef: hoje,
            })
          : avaliarStatusEnvioFechamento({
              competencia: competenciaSelecionada,
              fechamentosEnviados,
              qtdSessoesCobraveis: sessoesValidas.length,
              totalFaturado: totalFaturadoPaciente,
              totalPendente: totalPendentePaciente,
              dataRef: hoje,
            });

      return {
        ...paciente,
        perfilResolvido: perfilPadraoFicha,
        qtdSessoesCriadasPeriodo: sessoesPeriodo.length,
        sessoesCriadasPeriodo: sessoesPeriodo,
        qtdSessoesPeriodo: sessoesValidas.length,
        sessoesValidas,
        realizadasCount,
        faltasCobradasCount,
        sessoesSemBaixaCount,
        sessoesIsentasCount,
        totalFaturado: totalFaturadoPaciente,
        totalPago: totalPagoPaciente,
        totalPendente: totalPendentePaciente,
        subtotalPfTributavel,
        subtotalPfSemIr,
        subtotalPj,
        fiscalEmitidosCount,
        fiscalPendentesCount,
        fiscalDispensadosCount,
        statusFiscalGeral,
        tipoDocFiscal,
        fechamentosEnviados,
        statusEnvioInfo,
        statusGeral:
          sessoesValidas.length === 0
            ? "sem_sessao"
            : totalPendentePaciente === 0
            ? "quitado"
            : totalPagoPaciente > 0
            ? "parcial"
            : "pendente",
      };
    });

    const linhasFiltradas = linhas.filter((item) => {
      if (buscaPaciente.trim()) {
        const termo = buscaPaciente.toLowerCase();
        const bateNome = item.nome.toLowerCase().includes(termo);
        const bateCpf = (item.cpf || "").toLowerCase().includes(termo);
        const bateOrigem = item.origemNome.toLowerCase().includes(termo);
        const batePerfil = formatPerfilCurtoLabel(item.perfilResolvido)
          .toLowerCase()
          .includes(termo);
        if (!bateNome && !bateCpf && !bateOrigem && !batePerfil) return false;
      }

      if (filtroOrigem === "setor_clinico" && item.origemTipo === "empresa_b2b") {
        return false;
      } else if (
        filtroOrigem !== "todas" &&
        filtroOrigem !== "setor_clinico" &&
        item.origemTipo !== filtroOrigem
      ) {
        return false;
      }

      if (filtroPerfilEmissao !== "todos") {
        // Se tem sessões no período após o filtro, mantém; se não tem sessões no período, verifica se o perfil padrão da ficha bate
        if (item.qtdSessoesPeriodo === 0) {
          const p = item.perfilResolvido;
          if (filtroPerfilEmissao === "PF" && p.via !== "PF") return false;
          if (filtroPerfilEmissao === "PF_IR" && (p.via !== "PF" || !p.declararIr))
            return false;
          if (filtroPerfilEmissao === "PF_SEM_IR" && (p.via !== "PF" || p.declararIr))
            return false;
          if (filtroPerfilEmissao === "PJ" && p.via !== "PJ") return false;
          if (
            filtroPerfilEmissao.startsWith("perfil:") &&
            p.id !== filtroPerfilEmissao.replace("perfil:", "")
          ) {
            return false;
          }
        }
      }

      if (filtroStatusPagamento === "pendente" && item.totalPendente <= 0) {
        return false;
      }
      if (
        filtroStatusPagamento === "quitado" &&
        (item.totalPendente > 0 || item.totalFaturado === 0)
      ) {
        return false;
      }

      if (filtroStatusFiscal === "pendente" && item.fiscalPendentesCount <= 0) {
        return false;
      }
      if (
        filtroStatusFiscal === "emitido" &&
        item.statusFiscalGeral !== "emitido"
      ) {
        return false;
      }

      if (
        filtroFechamento === "nao_enviado" &&
        item.statusEnvioInfo.status !== "pendente_envio" &&
        item.statusEnvioInfo.status !== "desatualizado"
      ) {
        return false;
      }
      if (
        filtroFechamento === "pendente_envio" &&
        item.statusEnvioInfo.status !== "pendente_envio"
      ) {
        return false;
      }
      if (
        filtroFechamento === "enviado" &&
        item.statusEnvioInfo.status !== "enviado"
      ) {
        return false;
      }

      return true;
    });

    const totalPendentesEnvio = linhas.filter(
      (l) =>
        l.statusEnvioInfo.status === "pendente_envio" ||
        l.statusEnvioInfo.status === "desatualizado"
    ).length;

    let totalGeralFaturado = 0;
    let totalGeralPago = 0;
    let totalGeralPendente = 0;
    let totalSessoesGeral = 0;
    let totalPfTributavel = 0;
    let totalPfSemIr = 0;
    let totalPjFaturado = 0;
    let subtotalSetorClinico = 0;
    let subtotalSetorB2B = 0;

    linhasFiltradas.forEach((item) => {
      totalGeralFaturado += item.totalFaturado;
      totalGeralPago += item.totalPago;
      totalGeralPendente += item.totalPendente;
      totalSessoesGeral += item.qtdSessoesPeriodo;
      totalPfTributavel += item.subtotalPfTributavel;
      totalPfSemIr += item.subtotalPfSemIr;
      totalPjFaturado += item.subtotalPj;
      if (item.origemTipo === "empresa_b2b") {
        subtotalSetorB2B += item.totalFaturado;
      } else {
        subtotalSetorClinico += item.totalFaturado;
      }
    });

    // Conciliação de despesas conforme a competência e a visão setorial ativa
    const despesasDoPeriodoTodas = filterExpensesByCriteria(todasDespesas, {
      competencia: competenciaSelecionada,
      setor: "todos",
    });

    let despesasClinicasPeriodo = 0;
    let despesasB2BGeralPeriodo = 0;
    let despesasB2BEspecificoPeriodo = 0;
    const custosB2BPorEmpresa = new Map<string, number>();

    despesasDoPeriodoTodas.forEach((d) => {
      const val = Number(d.amount) || 0;
      if (resolveExpenseSector(d) === "empresa_b2b") {
        if (d.centroCustoTipo === "especifico" && d.empresaB2BId) {
          despesasB2BEspecificoPeriodo += val;
          custosB2BPorEmpresa.set(
            d.empresaB2BId,
            (custosB2BPorEmpresa.get(d.empresaB2BId) || 0) + val
          );
        } else {
          despesasB2BGeralPeriodo += val;
        }
      } else {
        despesasClinicasPeriodo += val;
      }
    });

    const despesasB2BTotalPeriodo =
      despesasB2BGeralPeriodo + despesasB2BEspecificoPeriodo;

    const totalDespesasEscopo =
      filtroOrigem === "todas"
        ? despesasClinicasPeriodo + despesasB2BTotalPeriodo
        : filtroOrigem === "empresa_b2b"
        ? despesasB2BTotalPeriodo
        : despesasClinicasPeriodo;

    const resultadoLiquidoEscopo = totalGeralFaturado - totalDespesasEscopo;
    const margemLiquidaEscopo =
      totalGeralFaturado > 0
        ? (resultadoLiquidoEscopo / totalGeralFaturado) * 100
        : 0;

    linhasFiltradas.sort((a, b) => {
      let valA: any = 0;
      let valB: any = 0;

      if (ordemColuna === "nome") {
        valA = a.nome.toLowerCase();
        valB = b.nome.toLowerCase();
        return ordemDirecao === "asc"
          ? valA.localeCompare(valB)
          : valB.localeCompare(valA);
      } else if (ordemColuna === "total") {
        valA = a.totalFaturado;
        valB = b.totalFaturado;
      } else if (ordemColuna === "pendente") {
        valA = a.totalPendente;
        valB = b.totalPendente;
      } else if (ordemColuna === "sessoes") {
        valA = a.qtdSessoesPeriodo;
        valB = b.qtdSessoesPeriodo;
      }

      return ordemDirecao === "asc" ? valA - valB : valB - valA;
    });

    const ticketMedio =
      totalSessoesGeral > 0 ? totalGeralFaturado / totalSessoesGeral : 0;

    return {
      totalGeralFaturado,
      totalGeralPago,
      totalGeralPendente,
      totalSessoesGeral,
      ticketMedio,
      totalPfTributavel,
      totalPfSemIr,
      totalPjFaturado,
      subtotalSetorClinico,
      subtotalSetorB2B,
      despesasClinicasPeriodo,
      despesasB2BGeralPeriodo,
      despesasB2BEspecificoPeriodo,
      despesasB2BTotalPeriodo,
      totalDespesasEscopo,
      resultadoLiquidoEscopo,
      margemLiquidaEscopo,
      custosB2BPorEmpresa,
      linhas: linhasFiltradas,
      totalPendentesEnvio,
      totalPacientesComSessoes: linhasFiltradas.filter((l) => l.qtdSessoesPeriodo > 0)
        .length,
    };
  }, [
    todosItensPacientes,
    agendamentosProfissional,
    todasDespesas,
    listaPerfis,
    competenciaSelecionada,
    filtroOrigem,
    filtroPerfilEmissao,
    filtroStatusPagamento,
    filtroStatusFiscal,
    filtroFechamento,
    buscaPaciente,
    ordemColuna,
    ordemDirecao,
  ]);

  const itemConfirmacaoQuitacao = useMemo(() => {
    if (!itemConfirmacaoQuitacaoKey) return null;
    return (
      dadosConsolidados.linhas.find(
        (l) => `${l.origemTipo}:${l.id}` === itemConfirmacaoQuitacaoKey
      ) || null
    );
  }, [itemConfirmacaoQuitacaoKey, dadosConsolidados.linhas]);

  const itemModalStatusEnvio = useMemo(() => {
    if (!modalStatusEnvio) return null;
    return (
      dadosConsolidados.linhas.find(
        (l) => `${l.origemTipo}:${l.id}` === modalStatusEnvio.itemKey
      ) ||
      todosItensPacientes.find(
        (l) => `${l.origemTipo}:${l.id}` === modalStatusEnvio.itemKey
      ) ||
      null
    );
  }, [modalStatusEnvio, dadosConsolidados.linhas, todosItensPacientes]);

  React.useEffect(() => {
    if (onReceitaBrutaChange) {
      onReceitaBrutaChange(dadosConsolidados.totalGeralFaturado);
    }
  }, [dadosConsolidados.totalGeralFaturado, onReceitaBrutaChange]);

  const handleAbrirFichaItem = (item: any) => {
    if (item.origemTipo === "particular" && onSelecionarPacienteParticular) {
      onSelecionarPacienteParticular(item.rawObject);
    } else if (item.origemTipo === "corporativo" && onSelecionarFichaCorporativa) {
      onSelecionarFichaCorporativa(item.rawObject);
    } else if (item.origemTipo === "externo" && onSelecionarPacienteExterno) {
      onSelecionarPacienteExterno(item.rawObject);
    } else if (item.origemTipo === "empresa_b2b" && onSelecionarEmpresaB2B) {
      onSelecionarEmpresaB2B(item.rawObject);
    }
  };

  const getCollectionForItem = (item: any) =>
    item.origemTipo === "empresa_b2b"
      ? "empresas_profissional"
      : item.origemTipo === "corporativo"
      ? "triagem_corporativa"
      : item.origemTipo === "externo"
      ? "pacientes"
      : "acolhimentos";

  const calcularResumoCompetenciaItem = (item: any, comp: string) => {
    const sessoesFichaComp = (item.sessoes || []).filter(
      (s: SessaoFaturamentoItem) => (s.data || "").startsWith(comp)
    );
    const idsNaFicha = new Set(sessoesFichaComp.map((s: SessaoFaturamentoItem) => s.id));
    const chavesDataHoraFicha = new Set(
      sessoesFichaComp.map((s: SessaoFaturamentoItem) => `${s.data}|${s.horario || ""}`)
    );
    const statusAgendaMap: Record<string, SessaoFaturamentoItem["statusAtendimento"]> = {
      agendada: "agendada",
      realizada: "realizada",
      falta_cobrada: "falta_cobrada",
      remarcada: "desmarcada_antecedencia",
      cancelada: "cancelada_sem_cobranca",
    };
    const extrasAgendaComp: SessaoFaturamentoItem[] =
      item.origemTipo === "empresa_b2b"
        ? []
        : agendamentosProfissional
            .filter((ag) => {
              if (!ag || ag.pacienteId !== item.id) return false;
              if (!ag.data || !ag.data.startsWith(comp)) return false;
              if (idsNaFicha.has(ag.id)) return false;
              if (chavesDataHoraFicha.has(`${ag.data}|${ag.horario || ""}`)) return false;
              return true;
            })
            .map((ag, idx) => ({
              id: ag.id,
              numeroSessao: sessoesFichaComp.length + idx + 1,
              data: ag.data || "",
              horario: ag.horario || "",
              modalidade: ag.modalidade === "presencial" ? "presencial" : "online",
              statusAtendimento: statusAgendaMap[ag.status] || "agendada",
              valor: Number(ag.valor ?? item.valorSessaoPadrao ?? 100),
              statusPagamento: "pendente",
              observacoes: ag.observacoes,
            }));

    const cobraveis = [...sessoesFichaComp, ...extrasAgendaComp].filter((s) =>
      isSessaoCobravel(s)
    );
    const realizadasCount = cobraveis.filter(
      (s) => s.statusAtendimento === "realizada"
    ).length;
    const faltasCobradasCount = cobraveis.filter(
      (s) => s.statusAtendimento === "falta_cobrada"
    ).length;
    let totalFaturado = 0;
    let totalPago = 0;
    cobraveis.forEach((s) => {
      const val = Number(s.valor) || 0;
      totalFaturado += val;
      if (s.statusPagamento === "pago") totalPago += val;
    });
    const totalPendente = Math.max(0, totalFaturado - totalPago);
    return {
      qtdSessoes: cobraveis.length,
      realizadasCount,
      faltasCobradasCount,
      totalFaturado,
      totalPago,
      totalPendente,
      cobraveis,
    };
  };

  const persistirFechamentosEnviadosLinha = async (
    item: any,
    novosFechamentos: Record<string, FechamentoEnviadoRegistro>
  ) => {
    const key = `${item.origemTipo}:${item.id}`;
    setSalvandoFechamentoKey(key);
    try {
      const col = getCollectionForItem(item);
      if (onLocalSyncItem) {
        onLocalSyncItem(item.origemTipo, item.id, {
          fechamentosEnviados: novosFechamentos,
        });
      }
      await updateDoc(doc(db, col, item.id), {
        fechamentosEnviados: novosFechamentos,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error("Erro ao salvar registro de fechamento enviado:", err);
      try {
        handleFirestoreError(err, OperationType.UPDATE, `${getCollectionForItem(item)}/${item.id}`);
      } catch {}
      showToast("Erro ao registrar status de envio do fechamento.", "error");
      throw err;
    } finally {
      setSalvandoFechamentoKey(null);
    }
  };

  const registrarEnvioFechamentoItem = async (
    item: any,
    comp: string,
    canal: "whatsapp" | "manual"
  ) => {
    if (!isValidCompetenciaMes(comp)) return;
    const resumo = calcularResumoCompetenciaItem(item, comp);
    const atuais = sanitizeFechamentosEnviadosMap(
      item.rawObject?.fechamentosEnviados || item.fechamentosEnviados
    );
    const novos: Record<string, FechamentoEnviadoRegistro> = {
      ...atuais,
      [comp]: {
        competencia: comp,
        enviadoEmIso: new Date().toISOString(),
        canal,
        origem: "dashboard",
        qtdSessoes: resumo.qtdSessoes,
        valorTotal: resumo.totalFaturado,
        valorPendente: resumo.totalPendente,
      },
    };
    await persistirFechamentosEnviadosLinha(item, novos);
  };

  const removerEnvioFechamentoItem = async (item: any, comp: string) => {
    if (!isValidCompetenciaMes(comp)) return;
    const atuais = sanitizeFechamentosEnviadosMap(
      item.rawObject?.fechamentosEnviados || item.fechamentosEnviados
    );
    if (!atuais[comp]) return;
    const novos = { ...atuais };
    delete novos[comp];
    await persistirFechamentosEnviadosLinha(item, novos);
    showToast(
      `Marcação de envio removida para ${item.nome} (${formatCompetenciaCurta(comp)}).`,
      "info"
    );
  };

  const handleDispararCobrancaWhatsApp = async (item: any, compExplicita?: string) => {
    const compAlvo =
      compExplicita && isValidCompetenciaMes(compExplicita)
        ? compExplicita
        : isValidCompetenciaMes(competenciaSelecionada)
        ? competenciaSelecionada
        : null;

    if (!compAlvo) {
      const compSugerida =
        item.statusEnvioInfo?.competenciaAlvo &&
        isValidCompetenciaMes(item.statusEnvioInfo.competenciaAlvo)
          ? item.statusEnvioInfo.competenciaAlvo
          : mesAtualStr;
      setModalStatusEnvio({
        itemKey: `${item.origemTipo}:${item.id}`,
        competencia: compSugerida,
        modo: "selecionar_mes_wpp",
      });
      return;
    }

    const resumoComp =
      compAlvo === competenciaSelecionada
        ? {
            qtdSessoes: item.qtdSessoesPeriodo,
            realizadasCount: item.realizadasCount,
            faltasCobradasCount: item.faltasCobradasCount,
            totalFaturado: item.totalFaturado,
            totalPago: item.totalPago,
            totalPendente: item.totalPendente,
            cobraveis: item.sessoesValidas || [],
          }
        : calcularResumoCompetenciaItem(item, compAlvo);

    const telClean = (item.telefone || "").replace(/\D/g, "");
    const isEmpresa = item.origemTipo === "empresa_b2b";
    const destinatario = isEmpresa ? item.nome : item.nome.split(" ")[0];
    const periodoTxt = fmtMesExtenso(compAlvo);

    const pAtivo: PerfilFaturamentoItem = item.perfilResolvido || resolvePerfilFaturamentoAtivo(
      listaPerfis,
      item.perfilFaturamentoId,
      item.perfilFaturamento
    );
    const pixFinal =
      pAtivo?.via === "PJ"
        ? pAtivo.chavePixPJ || dadosPJ?.chavePixPJ || chavePix
        : pAtivo?.subtipo === "dinheiro_fisico"
        ? pAtivo.chavePix || ""
        : pAtivo?.chavePix || chavePix;

    let msg = `Olá, *${destinatario}*! Tudo bem?\n\n`;
    msg += isEmpresa
      ? `Segue o demonstrativo dos serviços corporativos prestados (*${periodoTxt}*):\n\n`
      : `Passando para compartilhar o fechamento dos seus atendimentos clínicos (*${periodoTxt}*):\n\n`;
    msg += `• *${
      isEmpresa
        ? "Serviços / Entregas"
        : resumoComp.faltasCobradasCount > 0
        ? "Sessões Cobradas"
        : "Sessões Realizadas"
    }:* ${resumoComp.qtdSessoes}${
      !isEmpresa && resumoComp.faltasCobradasCount > 0
        ? ` (${resumoComp.realizadasCount} realizada(s) + ${resumoComp.faltasCobradasCount} falta(s) cobrada(s))`
        : ""
    }\n`;
    msg += `• *Valor Total:* ${fmtMoeda(resumoComp.totalFaturado)}\n`;
    msg += `• *Status:* ${
      resumoComp.totalPendente <= 0
        ? "Totalmente Quitado"
        : `Pendente: ${fmtMoeda(resumoComp.totalPendente)}`
    }\n\n`;

    if (pixFinal && resumoComp.totalPendente > 0) {
      msg += `*Chave Pix para Pagamento (${formatPerfilCurtoLabel(pAtivo)}):*\n${pixFinal}\n\n`;
    }

    const ofertaDoc = getOfertaDocumentoFechamento({
      perfis: listaPerfis,
      perfilPadraoFicha: pAtivo,
      itensCobraveis: resumoComp.cobraveis || [],
      fallbackVia: pAtivo?.via || item.perfilFaturamento,
    });

    let ofertaTxt = "";
    if (ofertaDoc === "nf_recibo") {
      ofertaTxt = isEmpresa
        ? `Fico à disposição para envio da NFS-e / recibo correspondente.\n`
        : `Caso necessite de Nota Fiscal (NFS-e) ou recibo correspondente, estou à disposição!\n`;
    } else if (ofertaDoc === "nf") {
      ofertaTxt = isEmpresa
        ? `Fico à disposição para envio da Nota Fiscal (NFS-e) correspondente.\n`
        : `Caso necessite da Nota Fiscal (NFS-e) correspondente, estou à disposição!\n`;
    } else if (ofertaDoc === "recibo") {
      ofertaTxt = isEmpresa
        ? `Fico à disposição para envio do recibo correspondente.\n`
        : `Caso necessite de recibo para reembolso ou declaração, estou à disposição!\n`;
    }

    msg += `${ofertaTxt}Atenciosamente,\n*${
      profissionalNome || (isEmpresa ? "Profissional Responsável" : "Seu Profissional")
    }*`;

    const url = telClean
      ? `https://wa.me/55${telClean}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;

    window.open(url, "_blank");
    try {
      await registrarEnvioFechamentoItem(item, compAlvo, "whatsapp");
      showToast(
        `Fechamento de ${formatCompetenciaCurta(compAlvo)} aberto no WhatsApp e sinalizado como enviado!`,
        "success"
      );
    } catch {
      showToast("Mensagem aberta no WhatsApp!", "info");
    }
  };

  const sanitizeRecordObj = <T extends Record<string, any>>(obj: T): T =>
    Object.fromEntries(
      Object.entries(obj).filter(([, v]) => v !== undefined)
    ) as T;

  const persistirAtualizacaoRapidaLinha = async (
    item: any,
    updaterSessao: (s: SessaoFaturamentoItem) => SessaoFaturamentoItem,
    updaterServicoB2B: (srv: ServicoB2BFaturamentoItem) => ServicoB2BFaturamentoItem
  ) => {
    if (item.origemTipo === "empresa_b2b") {
      const servicosAtuais: ServicoB2BFaturamentoItem[] = Array.isArray(
        item.rawObject?.historicoServicos
      )
        ? item.rawObject.historicoServicos
        : [];
      const novosServicos = servicosAtuais.map((srv) =>
        sanitizeRecordObj(updaterServicoB2B(srv))
      );
      if (onLocalSyncItem) {
        onLocalSyncItem("empresa_b2b", item.id, { historicoServicos: novosServicos });
      }
      await updateDoc(doc(db, "empresas_profissional", item.id), {
        historicoServicos: novosServicos,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const sessoesAtuais: SessaoFaturamentoItem[] = Array.isArray(
      item.rawObject?.historicoSessoes
    )
      ? [...item.rawObject.historicoSessoes]
      : [];

    // Garante que sessões faturáveis vindas da Agenda e ainda não espelhadas em historicoSessoes também sejam incluídas
    const idsExistentes = new Set(sessoesAtuais.map((s) => s.id));
    (item.sessoesValidas || []).forEach((sv: SessaoFaturamentoItem) => {
      if (!idsExistentes.has(sv.id)) {
        sessoesAtuais.push({
          ...sv,
          numeroSessao: sessoesAtuais.length + 1,
        });
        idsExistentes.add(sv.id);
      }
    });

    const novasSessoes = sessoesAtuais.map((s) =>
      sanitizeRecordObj(updaterSessao(s))
    );

    const collectionTarget =
      item.origemTipo === "corporativo"
        ? "triagem_corporativa"
        : item.origemTipo === "externo"
        ? "pacientes"
        : "acolhimentos";

    if (onLocalSyncItem) {
      onLocalSyncItem(item.origemTipo, item.id, { historicoSessoes: novasSessoes });
    }

    await updateDoc(doc(db, collectionTarget, item.id), {
      historicoSessoes: novasSessoes,
      updatedAt: serverTimestamp(),
    });
  };

  const executarAtualizacaoPagamentoLinha = async (
    item: any,
    novoStatus: "pago" | "pendente"
  ) => {
    if (!item || item.qtdSessoesPeriodo === 0) return;
    const badgeKey = `pag-${item.origemTipo}-${item.id}`;
    if (salvandoBadgeKey === badgeKey) return;

    const idsPeriodo = new Set<string>(
      (item.sessoesValidas || []).map((s: SessaoFaturamentoItem) => s.id)
    );
    if (idsPeriodo.size === 0) return;

    const hojeIso = new Date().toISOString().split("T")[0];

    setSalvandoBadgeKey(badgeKey);
    try {
      await persistirAtualizacaoRapidaLinha(
        item,
        (s) => {
          if (!idsPeriodo.has(s.id)) return s;
          return {
            ...s,
            statusPagamento: novoStatus,
            dataPagamento:
              novoStatus === "pago" ? s.dataPagamento || hojeIso : undefined,
          };
        },
        (srv) => {
          if (!idsPeriodo.has(srv.id)) return srv;
          return {
            ...srv,
            statusPagamento: novoStatus,
            dataPagamento:
              novoStatus === "pago" ? srv.dataPagamento || hojeIso : undefined,
          };
        }
      );

      if (novoStatus === "pago") {
        setItemConfirmacaoQuitacaoKey(null);
      }

      showToast(
        novoStatus === "pago"
          ? `Pagamento marcado como Quitado para ${item.nome}!`
          : `Pagamento retornado para Pendente (${item.nome}).`,
        "success"
      );
    } catch (err) {
      console.error("Erro ao alternar status de pagamento rápido:", err);
      const colErr =
        item.origemTipo === "empresa_b2b"
          ? `empresas_profissional/${item.id}`
          : item.origemTipo === "corporativo"
          ? `triagem_corporativa/${item.id}`
          : item.origemTipo === "externo"
          ? `pacientes/${item.id}`
          : `acolhimentos/${item.id}`;
      try {
        handleFirestoreError(err, OperationType.UPDATE, colErr);
      } catch {}
      showToast("Erro ao atualizar status de pagamento.", "error");
    } finally {
      setSalvandoBadgeKey(null);
    }
  };

  const handleQuickTogglePagamento = async (item: any) => {
    if (!item) return;

    // Caso já esteja Quitado, permite estornar para Pendente com 1 toque
    if (item.statusGeral === "quitado") {
      await executarAtualizacaoPagamentoLinha(item, "pendente");
      return;
    }

    // Quando estiver Pendente, Parcial (ou houver sessões criadas sem baixa no período), abre o Popup de Conferência antes de quitar
    if (item.qtdSessoesPeriodo > 0 || item.qtdSessoesCriadasPeriodo > 0) {
      setItemConfirmacaoQuitacaoKey(`${item.origemTipo}:${item.id}`);
    }
  };

  const handleQuickToggleFiscal = async (item: any) => {
    if (!item || item.qtdSessoesPeriodo === 0) return;
    const badgeKey = `fisc-${item.origemTipo}-${item.id}`;
    if (salvandoBadgeKey === badgeKey) return;

    const idsPeriodo = new Set<string>(
      (item.sessoesValidas || []).map((s: SessaoFaturamentoItem) => s.id)
    );
    if (idsPeriodo.size === 0) return;

    const marcarComoEmitido = item.statusFiscalGeral !== "emitido";
    const hojeIso = new Date().toISOString().split("T")[0];

    setSalvandoBadgeKey(badgeKey);
    try {
      await persistirAtualizacaoRapidaLinha(
        item,
        (s) => {
          if (!idsPeriodo.has(s.id)) return s;
          const pSessao = resolvePerfilFaturamentoAtivo(
            listaPerfis,
            s.perfilFaturamentoId || item.perfilFaturamentoId,
            item.perfilFaturamento
          );
          const declaraIr = shouldDeclararIrForItem(s, pSessao);
          const fallbackNaoEmitido: "pendente" | "dispensado" =
            pSessao.via === "PF" && !declaraIr ? "dispensado" : "pendente";
          const nextFiscal: "emitido" | "pendente" | "dispensado" = marcarComoEmitido
            ? "emitido"
            : fallbackNaoEmitido;
          return {
            ...s,
            statusFiscal: nextFiscal,
            dataEmissaoFiscal: marcarComoEmitido ? hojeIso : undefined,
          };
        },
        (srv) => {
          if (!idsPeriodo.has(srv.id)) return srv;
          const nextNfB2B: ServicoB2BFaturamentoItem["statusNotaFiscal"] =
            marcarComoEmitido ? "emitida" : "pendente";
          return {
            ...srv,
            statusNotaFiscal: nextNfB2B,
          };
        }
      );

      const docNome =
        item.tipoDocFiscal === "NF"
          ? "Nota Fiscal"
          : item.tipoDocFiscal === "Recibo"
          ? "Recibo"
          : "Documento fiscal";

      showToast(
        marcarComoEmitido
          ? `${docNome} marcado(a) como Emitido(a) para ${item.nome}!`
          : `${docNome} retornado(a) para Pendente (${item.nome}).`,
        "success"
      );
    } catch (err) {
      console.error("Erro ao alternar status fiscal rápido:", err);
      const colErr =
        item.origemTipo === "empresa_b2b"
          ? `empresas_profissional/${item.id}`
          : item.origemTipo === "corporativo"
          ? `triagem_corporativa/${item.id}`
          : item.origemTipo === "externo"
          ? `pacientes/${item.id}`
          : `acolhimentos/${item.id}`;
      try {
        handleFirestoreError(err, OperationType.UPDATE, colErr);
      } catch {}
      showToast("Erro ao atualizar status fiscal.", "error");
    } finally {
      setSalvandoBadgeKey(null);
    }
  };

  const handleExportarCsv = () => {
    if (dadosConsolidados.linhas.length === 0) {
      showToast("Nenhum dado para exportar.", "info");
      return;
    }

    const cabecalho = [
      "Tomador_Paciente_Empresa",
      "CPF_CNPJ",
      "Origem",
      "Via_Emissao",
      "Perfil_Conta",
      "Sessoes_Servicos_Periodo",
      "PF_Tributavel_IR_RS",
      "Caixa_Sem_IR_RS",
      "PJ_CNPJ_RS",
      "Total_Faturado_RS",
      "Total_Pago_RS",
      "Total_Pendente_RS",
      "Status_Pagamento",
      "Status_Fiscal_NF_Recibo",
    ];
    const linhasCsv = dadosConsolidados.linhas.map((l) => [
      `"${l.nome.replace(/"/g, '""')}"`,
      `"${l.cpf || ""}"`,
      `"${l.origemNome}"`,
      `"${l.perfilResolvido.via}"`,
      `"${formatPerfilCurtoLabel(l.perfilResolvido).replace(/"/g, '""')}"`,
      l.qtdSessoesPeriodo,
      l.subtotalPfTributavel.toFixed(2),
      l.subtotalPfSemIr.toFixed(2),
      l.subtotalPj.toFixed(2),
      l.totalFaturado.toFixed(2),
      l.totalPago.toFixed(2),
      l.totalPendente.toFixed(2),
      `"${l.statusGeral}"`,
      `"${l.tipoDocFiscal}: ${l.statusFiscalGeral}"`,
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8,\uFEFF" +
      [cabecalho.join(";"), ...linhasCsv.map((e) => e.join(";"))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `fechamento_faturamento_${competenciaSelecionada}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    showToast("Planilha CSV exportada com sucesso!", "success");
  };

  const alternarOrdem = (coluna: "nome" | "total" | "pendente" | "sessoes") => {
    if (ordemColuna === coluna) {
      setOrdemDirecao((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setOrdemColuna(coluna);
      setOrdemDirecao("desc");
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* 1. BARRA DE CONTROLE: VISÃO SETORIAL + COMPETÊNCIA, ORIGEM, EMISSÃO, STATUS E BUSCA */}
      <div className="bg-white p-3.5 sm:p-4 rounded-3xl border border-soft shadow-xs flex flex-col gap-3">
        {/* Linha Superior: Seletor Rápido de Visão Setorial (Consolidado vs Clínico vs Empresas B2B) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-soft/70">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-bold uppercase tracking-wider text-forest/65 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-forest/70" />
              <span>Visão Setorial:</span>
            </span>
            <div className="inline-flex items-center gap-1 p-1 bg-warm/60 rounded-xl border border-soft overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setFiltroOrigem("todas")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  filtroOrigem === "todas"
                    ? "bg-white text-forest shadow-2xs font-bold"
                    : "text-forest/65 hover:text-forest"
                }`}
              >
                Consolidado · Tudo Somado
              </button>
              <button
                type="button"
                onClick={() => setFiltroOrigem("setor_clinico")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  filtroOrigem === "setor_clinico" ||
                  filtroOrigem === "particular" ||
                  filtroOrigem === "corporativo" ||
                  filtroOrigem === "externo"
                    ? "bg-white text-emerald-900 shadow-2xs font-bold"
                    : "text-forest/65 hover:text-forest"
                }`}
              >
                Setor Clínico / Consultório
              </button>
              {(isPlanoAvancado || (empresasB2B && empresasB2B.length > 0)) && (
                <button
                  type="button"
                  onClick={() => setFiltroOrigem("empresa_b2b")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    filtroOrigem === "empresa_b2b"
                      ? "bg-white text-amber-900 shadow-2xs font-bold"
                      : "text-forest/65 hover:text-forest"
                  }`}
                >
                  Setor Empresas (B2B)
                </button>
              )}
            </div>
          </div>

          <div className="text-[11px] text-forest/60 tabular-nums">
            {filtroOrigem === "todas"
              ? "Exibindo todas as receitas e despesas somadas (Clínico + Empresas B2B)"
              : filtroOrigem === "empresa_b2b"
              ? "Visão isolada do Setor Empresas (B2B) e seus centros de custo"
              : "Visão isolada do Setor Clínico / Consultório"}
          </div>
        </div>

        {/* Linha Inferior: Filtros Detalhados */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
            <div className="flex items-center gap-2 bg-warm/40 px-3 py-1.5 rounded-xl border border-soft text-xs h-9">
              <Calendar className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-forest/60 whitespace-nowrap">
                Competência:
              </span>
              <select
                value={competenciaSelecionada}
                onChange={(e) => setCompetenciaSelecionada(e.target.value)}
                className="bg-transparent font-bold text-xs text-forest outline-none cursor-pointer"
              >
                <option value="todas">Todas as Competências</option>
                {mesesDisponiveis.map((m) => (
                  <option key={m} value={m}>
                    {fmtMesExtenso(m)} {m === mesAtualStr ? "· Atual" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-warm/30 px-2.5 py-1.5 rounded-xl border border-soft text-xs h-9">
              <span className="text-[10px] font-bold text-forest/60 uppercase whitespace-nowrap">
                Setor / Origem:
              </span>
              <select
                value={filtroOrigem}
                onChange={(e) => setFiltroOrigem(e.target.value as any)}
                className="bg-transparent font-medium text-xs text-forest outline-none cursor-pointer max-w-[195px]"
              >
                <optgroup label="Visão Setorial">
                  <option value="todas">Consolidado (Todos os Setores)</option>
                  <option value="setor_clinico">Setor Clínico (Todos os Pacientes)</option>
                  {(isPlanoAvancado || (empresasB2B && empresasB2B.length > 0)) && (
                    <option value="empresa_b2b">Setor Empresas (B2B)</option>
                  )}
                </optgroup>
                <optgroup label="Sub-origens do Setor Clínico">
                  <option value="particular">Triagem Acessível</option>
                  <option value="corporativo">Convênio Corporativo</option>
                  {(isPlanoAvancado ||
                    (pacientesExternos && pacientesExternos.length > 0)) && (
                    <option value="externo">Carteira Externa</option>
                  )}
                </optgroup>
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-warm/30 px-2.5 py-1.5 rounded-xl border border-soft text-xs h-9">
              <span className="text-[10px] font-bold text-forest/60 uppercase whitespace-nowrap">
                Emissão:
              </span>
              <select
                value={filtroPerfilEmissao}
                onChange={(e) => setFiltroPerfilEmissao(e.target.value)}
                className="bg-transparent font-medium text-xs text-forest outline-none cursor-pointer max-w-[180px]"
              >
                <option value="todos">Todos (PF + Caixa + PJ)</option>
                <option value="PF_IR">PF Tributável (c/ IR)</option>
                <option value="PF_SEM_IR">Caixa Físico / Sem IR</option>
                <option value="PF">Toda Via PF (c/ e s/ IR)</option>
                <option value="PJ">Toda Via PJ (CNPJ)</option>
                {listaPerfis.length > 1 && (
                  <optgroup label="Por Conta / Empresa Específica">
                    {listaPerfis.map((p) => (
                      <option key={p.id} value={`perfil:${p.id}`}>
                        [{p.via}] {formatPerfilCurtoLabel(p)}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-warm/30 px-2.5 py-1.5 rounded-xl border border-soft text-xs h-9">
              <span className="text-[10px] font-bold text-forest/60 uppercase whitespace-nowrap">
                Pagamento:
              </span>
              <select
                value={filtroStatusPagamento}
                onChange={(e) => setFiltroStatusPagamento(e.target.value as any)}
                className="bg-transparent font-medium text-xs text-forest outline-none cursor-pointer"
              >
                <option value="todos">Todos</option>
                <option value="pendente">Com Pendência</option>
                <option value="quitado">Quitados</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-warm/30 px-2.5 py-1.5 rounded-xl border border-soft text-xs h-9">
              <span className="text-[10px] font-bold text-forest/60 uppercase whitespace-nowrap">
                Fiscal:
              </span>
              <select
                value={filtroStatusFiscal}
                onChange={(e) => setFiltroStatusFiscal(e.target.value as any)}
                className="bg-transparent font-medium text-xs text-forest outline-none cursor-pointer"
              >
                <option value="todos">Todos (NF / Recibo)</option>
                <option value="pendente">NF / Recibo Pendente</option>
                <option value="emitido">NF / Recibo Emitido</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-warm/30 px-2.5 py-1.5 rounded-xl border border-soft text-xs h-9">
              <span className="text-[10px] font-bold text-forest/60 uppercase whitespace-nowrap">
                Fechamento:
              </span>
              <select
                value={filtroFechamento}
                onChange={(e) => setFiltroFechamento(e.target.value as any)}
                className="bg-transparent font-medium text-xs text-forest outline-none cursor-pointer"
              >
                <option value="todos">Todos</option>
                <option value="nao_enviado">Não Enviados (Pend. / Alterado)</option>
                <option value="pendente_envio">Pendente (Dia 25+)</option>
                <option value="enviado">Já Enviados</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-forest/40 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={buscaPaciente}
                onChange={(e) => setBuscaPaciente(e.target.value)}
                placeholder="Buscar paciente, empresa, CPF/CNPJ..."
                className="pl-8 pr-3 py-1.5 bg-warm/30 border border-soft rounded-xl text-xs text-forest outline-none focus:border-forest/40 w-48 sm:w-56 h-9 transition-all"
              />
            </div>

            <button
              type="button"
              onClick={handleExportarCsv}
              className="px-3 py-1.5 bg-warm hover:bg-forest hover:text-white text-forest text-xs font-semibold rounded-xl border border-soft transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer h-9 shrink-0 whitespace-nowrap"
              title="Exportar planilha consolidada deste período para o Excel (.csv)"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>Exportar CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. CARDS RESUMO / MÉTRICAS CONSOLIDADAS DO MÊS (RECEITA + DESPESAS + RESULTADO) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        {/* Card 1: Receita Bruta */}
        <div className="bg-white p-4 rounded-2xl border border-soft shadow-2xs flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-forest/60">
            <span className="text-[10px] font-bold uppercase tracking-wider">
              {filtroOrigem === "todas"
                ? "Receita Consolidada"
                : filtroOrigem === "empresa_b2b"
                ? "Receita Setor B2B"
                : "Receita Setor Clínico"}
            </span>
            <DollarSign className="w-4 h-4 text-emerald-700" />
          </div>
          <div>
            <div className="text-xl font-extrabold text-forest font-mono tabular-nums">
              {fmtMoeda(dadosConsolidados.totalGeralFaturado)}
            </div>
            <span className="text-[11px] text-forest/60 block mt-0.5 tabular-nums">
              {dadosConsolidados.totalSessoesGeral} lançamento(s) · Ticket{" "}
              {fmtMoeda(dadosConsolidados.ticketMedio)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-2 border-t border-soft/60 text-[10px] text-forest/65 font-medium tabular-nums">
            {filtroOrigem === "todas" ? (
              <>
                <span>
                  Clínico: <strong>{fmtMoeda(dadosConsolidados.subtotalSetorClinico)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  B2B: <strong>{fmtMoeda(dadosConsolidados.subtotalSetorB2B)}</strong>
                </span>
              </>
            ) : (
              <>
                <span>
                  PF: <strong>{fmtMoeda(dadosConsolidados.totalPfTributavel + dadosConsolidados.totalPfSemIr)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  PJ: <strong>{fmtMoeda(dadosConsolidados.totalPjFaturado)}</strong>
                </span>
              </>
            )}
          </div>
        </div>

        {/* Card 2: Total Já Recebido */}
        <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-2xs flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-emerald-800">
            <span className="text-[10px] font-bold uppercase tracking-wider">
              Total Já Recebido
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div>
            <div className="text-xl font-extrabold text-emerald-700 font-mono tabular-nums">
              {fmtMoeda(dadosConsolidados.totalGeralPago)}
            </div>
            <span className="text-[11px] text-emerald-800/80 block mt-0.5 tabular-nums">
              {dadosConsolidados.totalGeralFaturado > 0
                ? `${Math.round(
                    (dadosConsolidados.totalGeralPago /
                      dadosConsolidados.totalGeralFaturado) *
                      100
                  )}% do faturamento quitado`
                : "Sem pendências"}
            </span>
          </div>
          <div className="pt-2 border-t border-emerald-100 text-[10px] text-emerald-800 font-semibold tabular-nums">
            PF c/ IR: {fmtMoeda(dadosConsolidados.totalPfTributavel)} · PJ:{" "}
            {fmtMoeda(dadosConsolidados.totalPjFaturado)}
          </div>
        </div>

        {/* Card 3: Pendente Recebimento */}
        <div className="bg-white p-4 rounded-2xl border border-amber-200/80 shadow-2xs flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-amber-900">
            <span className="text-[10px] font-bold uppercase tracking-wider">
              A Receber
            </span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div>
            <div
              className={`text-xl font-extrabold font-mono tabular-nums ${
                dadosConsolidados.totalGeralPendente > 0
                  ? "text-amber-800"
                  : "text-forest/40"
              }`}
            >
              {fmtMoeda(dadosConsolidados.totalGeralPendente)}
            </div>
            <span className="text-[11px] text-amber-900/80 block mt-0.5">
              {dadosConsolidados.totalGeralPendente > 0
                ? "Aguardando pagamento"
                : "Nenhum valor em atraso"}
            </span>
          </div>
          <div className="pt-2 border-t border-amber-100 text-[10px] text-amber-900 font-semibold tabular-nums">
            {dadosConsolidados.totalPacientesComSessoes} ficha(s) ativa(s) no período
          </div>
        </div>

        {/* Card 4: Despesas do Período (Clínico + B2B Somadas ou Setorial) */}
        <div className="bg-white p-4 rounded-2xl border border-rose-200/80 shadow-2xs flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-rose-900">
            <span className="text-[10px] font-bold uppercase tracking-wider">
              {filtroOrigem === "todas"
                ? "Despesas Somadas"
                : filtroOrigem === "empresa_b2b"
                ? "Despesas B2B"
                : "Despesas Clínicas"}
            </span>
            <TrendingDown className="w-4 h-4 text-rose-700" />
          </div>
          <div>
            <div className="text-xl font-extrabold text-rose-700 font-mono tabular-nums">
              {fmtMoeda(dadosConsolidados.totalDespesasEscopo)}
            </div>
            <span className="text-[11px] text-forest/60 block mt-0.5 tabular-nums">
              {filtroOrigem === "todas"
                ? `Clín.: ${fmtMoeda(dadosConsolidados.despesasClinicasPeriodo)} · B2B: ${fmtMoeda(dadosConsolidados.despesasB2BTotalPeriodo)}`
                : filtroOrigem === "empresa_b2b"
                ? `Centros: ${fmtMoeda(dadosConsolidados.despesasB2BEspecificoPeriodo)} · Geral: ${fmtMoeda(dadosConsolidados.despesasB2BGeralPeriodo)}`
                : "Custos operacionais clínicos"}
            </span>
          </div>
          <div className="pt-2 border-t border-rose-100 flex items-center justify-between text-[10px]">
            <span className="text-rose-900/75 font-medium">Custos do período</span>
            {onIrParaDespesas && (
              <button
                type="button"
                onClick={onIrParaDespesas}
                className="font-bold text-forest hover:underline cursor-pointer"
              >
                Abrir Despesas →
              </button>
            )}
          </div>
        </div>

        {/* Card 5: Resultado Líquido (Receita - Despesas) */}
        <div
          className={`p-4 rounded-2xl border shadow-2xs flex flex-col justify-between gap-2 ${
            dadosConsolidados.resultadoLiquidoEscopo >= 0
              ? "bg-forest text-white border-forest"
              : "bg-rose-950 text-white border-rose-900"
          }`}
        >
          <div className="flex items-center justify-between text-white/80">
            <span className="text-[10px] font-bold uppercase tracking-wider">
              Resultado Líquido
            </span>
            <Wallet className="w-4 h-4 text-sun" />
          </div>
          <div>
            <div className="text-xl font-extrabold text-white font-mono tabular-nums">
              {fmtMoeda(dadosConsolidados.resultadoLiquidoEscopo)}
            </div>
            <span className="text-[11px] text-white/80 block mt-0.5 tabular-nums">
              Margem Líquida: <strong>{dadosConsolidados.margemLiquidaEscopo.toFixed(1)}%</strong>
            </span>
          </div>
          <div className="pt-2 border-t border-white/15 text-[10px] text-white/80">
            Receita Bruta menos Despesas
          </div>
        </div>
      </div>

      {/* 3. TABELA CONSOLIDADA DE FECHAMENTO (PACIENTES + EMPRESAS B2B) */}
      <div className="bg-white rounded-3xl border border-soft shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-gradient-to-r from-stone-50 via-warm/20 to-stone-50 border-b border-soft flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <h3 className="font-bold text-xs uppercase tracking-wider text-forest">
              Planilha Consolidada por Paciente / Empresa ({dadosConsolidados.linhas.length})
            </h3>
            {dadosConsolidados.totalPendentesEnvio > 0 && (
              <button
                type="button"
                onClick={() =>
                  setFiltroFechamento((prev) =>
                    prev === "nao_enviado" ? "todos" : "nao_enviado"
                  )
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                  filtroFechamento === "nao_enviado"
                    ? "bg-rose-600 text-white border-rose-700"
                    : "bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100"
                }`}
                title="Filtrar pacientes/empresas com fechamento pendente de envio"
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    filtroFechamento === "nao_enviado" ? "bg-white" : "bg-rose-500 animate-pulse"
                  }`}
                />
                <span>
                  {dadosConsolidados.totalPendentesEnvio} fechamento(s) não enviado(s)
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap text-[11px] text-forest/65">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1" title="Fechamento enviado para a competência">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                <span>Enviado</span>
              </span>
              <span className="inline-flex items-center gap-1" title="Sessões ou valores alterados após o envio">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                <span>Reenviar</span>
              </span>
              <span className="inline-flex items-center gap-1" title="Envio pendente a partir do dia 25 de cada mês ou de meses anteriores">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
                <span>Pend. (dia 25+)</span>
              </span>
            </div>
            <span className="text-forest/30 hidden md:inline" aria-hidden="true">
              |
            </span>
            <span className="hidden md:inline">
              Toque nos selos de Pagamento, Fiscal ou na bolinha de envio
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-warm/40 text-[10px] font-bold uppercase tracking-wider text-forest/70 border-b border-soft select-none">
                <th
                  onClick={() => alternarOrdem("nome")}
                  className="py-2.5 px-3.5 cursor-pointer hover:bg-warm/70 transition-colors"
                >
                  <div className="flex items-center gap-1">
                    <span>Paciente / Empresa Tomadora</span>
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </div>
                </th>
                <th className="py-2.5 px-3 min-w-[120px]">Origem</th>
                <th className="py-2.5 px-2.5 min-w-[115px]">Conta / Emissão</th>
                <th
                  onClick={() => alternarOrdem("sessoes")}
                  className="py-2.5 px-3 text-center cursor-pointer hover:bg-warm/70 transition-colors"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Itens</span>
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </div>
                </th>
                <th
                  onClick={() => alternarOrdem("total")}
                  className="py-2.5 px-3 text-right cursor-pointer hover:bg-warm/70 transition-colors"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Total Período</span>
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </div>
                </th>
                <th className="py-2.5 px-3 text-right">Quitado</th>
                <th
                  onClick={() => alternarOrdem("pendente")}
                  className="py-2.5 px-3 text-right cursor-pointer hover:bg-warm/70 transition-colors"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Pendente</span>
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </div>
                </th>
                <th className="py-2.5 px-3 text-center min-w-[105px]">Pagamento</th>
                <th className="py-2.5 px-3 text-center min-w-[120px]">NF / Recibo</th>
                <th className="py-2.5 px-3 text-right min-w-[115px]">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-soft/60">
              {dadosConsolidados.linhas.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-forest/50">
                    <div className="flex flex-col items-center gap-2">
                      <Calendar className="w-8 h-8 text-forest/20" />
                      <p className="text-xs font-semibold">
                        Nenhum paciente ou empresa localizada com os filtros selecionados.
                      </p>
                      <p className="text-[11px] text-forest/40">
                        Tente alterar a competência, a origem ou limpar o campo de busca.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                dadosConsolidados.linhas.map((item, idx) => {
                  const isPar = idx % 2 === 0;
                  const pAtivo = item.perfilResolvido;
                  const isEmpresaB2B = item.origemTipo === "empresa_b2b";

                  return (
                    <tr
                      key={`${item.origemTipo}-${item.id}`}
                      className={`hover:bg-emerald-50/40 transition-colors text-xs ${
                        isPar ? "bg-white" : "bg-[#FAF8F5]/40"
                      }`}
                    >
                      <td className="py-2.5 px-3.5">
                        <div className="flex flex-col">
                          <button
                            type="button"
                            onClick={() => handleAbrirFichaItem(item)}
                            className="font-bold text-forest text-left hover:text-emerald-700 hover:underline cursor-pointer truncate max-w-[200px] sm:max-w-xs"
                            title={item.nome}
                          >
                            {item.nome}
                          </button>
                          <span className="text-[10px] font-mono tabular-nums text-forest/50">
                            {item.cpf ? (
                              item.cpf
                            ) : (
                              <span className="text-amber-600 font-sans">
                                {isEmpresaB2B ? "CNPJ pendente" : "CPF pendente"}
                              </span>
                            )}
                          </span>
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        {item.origemTipo === "empresa_b2b" ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-900">
                            <Briefcase className="w-3 h-3 shrink-0 text-amber-700" />
                            <span>Empresas (B2B)</span>
                          </span>
                        ) : item.origemTipo === "corporativo" ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-900">
                            <Building2 className="w-3 h-3 shrink-0 text-blue-700" />
                            <span>Convênio Corp.</span>
                          </span>
                        ) : item.origemTipo === "externo" ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-900">
                            <Globe className="w-3 h-3 shrink-0 text-purple-700" />
                            <span>Carteira Externa</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-900">
                            <User className="w-3 h-3 shrink-0 text-emerald-700" />
                            <span>Triagem Acessível</span>
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-2.5">
                        <div className="flex items-center gap-1.5">
                          {pAtivo.via === "PJ" ? (
                            <Building2 className="w-3 h-3 text-blue-700 shrink-0" />
                          ) : pAtivo.subtipo === "dinheiro_fisico" ? (
                            <Banknote className="w-3 h-3 text-amber-700 shrink-0" />
                          ) : (
                            <User className="w-3 h-3 text-emerald-700 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <span className="font-semibold text-[11px] text-forest truncate block max-w-[120px]">
                              {formatPerfilCurtoLabel(pAtivo)}
                            </span>
                            <span className="text-[10px] text-forest/50 font-mono">
                              {pAtivo.via === "PJ"
                                ? "CNPJ"
                                : pAtivo.declararIr && item.subtotalPfSemIr === 0
                                ? "PF c/ IR"
                                : item.subtotalPfTributavel > 0 && item.subtotalPfSemIr > 0
                                ? "Misto (c/ e s/ IR)"
                                : "Caixa s/ IR"}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <div className="flex flex-col items-center">
                          <span className="font-semibold text-forest font-mono tabular-nums">
                            {item.qtdSessoesPeriodo}
                            {item.qtdSessoesCriadasPeriodo > item.qtdSessoesPeriodo && (
                              <span className="text-forest/45 font-normal">
                                /{item.qtdSessoesCriadasPeriodo}
                              </span>
                            )}
                          </span>
                          {item.faltasCobradasCount > 0 && (
                            <span
                              className="text-[9px] font-semibold text-orange-800 whitespace-nowrap"
                              title="Inclui faltas cobradas no período"
                            >
                              {item.faltasCobradasCount} falta(s) $
                            </span>
                          )}
                          {item.sessoesSemBaixaCount > 0 && (
                            <span
                              className="text-[9px] font-semibold text-amber-700 whitespace-nowrap"
                              title="Sessões ainda marcadas como Agendada (sem baixa)"
                            >
                              {item.sessoesSemBaixaCount} s/ baixa
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <span className="font-bold text-forest font-mono tabular-nums block">
                          {fmtMoeda(item.totalFaturado)}
                        </span>
                        {isEmpresaB2B &&
                          (dadosConsolidados.custosB2BPorEmpresa.get(item.id) || 0) > 0 && (
                            <span className="text-[10px] font-mono tabular-nums text-rose-700 block">
                              Custos: -{fmtMoeda(dadosConsolidados.custosB2BPorEmpresa.get(item.id) || 0)}
                            </span>
                          )}
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <span className="font-semibold text-emerald-700 font-mono tabular-nums">
                          {fmtMoeda(item.totalPago)}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        {item.totalPendente > 0 ? (
                          <span className="font-bold text-amber-700 font-mono tabular-nums">
                            {fmtMoeda(item.totalPendente)}
                          </span>
                        ) : (
                          <span className="text-forest/30 font-mono">—</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        {item.statusGeral === "sem_sessao" ? (
                          item.qtdSessoesCriadasPeriodo > 0 ? (
                            <button
                              type="button"
                              onClick={() => handleQuickTogglePagamento(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer whitespace-nowrap"
                              title="Há sessões criadas neste período ainda sem baixa na agenda/ficha. Clique para conferir."
                            >
                              <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                              <span>Conferir ({item.qtdSessoesCriadasPeriodo})</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-forest/45">Sem item</span>
                          )
                        ) : (
                          <button
                            type="button"
                            disabled={
                              salvandoBadgeKey === `pag-${item.origemTipo}-${item.id}`
                            }
                            onClick={() => handleQuickTogglePagamento(item)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                              item.statusGeral === "quitado"
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
                                : item.statusGeral === "parcial"
                                ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
                                : "bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100"
                            }`}
                            title={
                              item.statusGeral === "quitado"
                                ? "Toque para retornar os itens deste período para Pendente"
                                : "Toque para abrir o resumo de conferência e quitar este período"
                            }
                          >
                            {item.statusGeral === "quitado" ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>Quitado</span>
                              </>
                            ) : item.statusGeral === "parcial" ? (
                              <>
                                <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                                <span>Parcial</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3 text-rose-600 shrink-0" />
                                <span>Pendente</span>
                              </>
                            )}
                          </button>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        {item.statusFiscalGeral === "sem_sessao" ? (
                          <span className="text-[11px] text-forest/35">—</span>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              salvandoBadgeKey === `fisc-${item.origemTipo}-${item.id}`
                            }
                            onClick={() => handleQuickToggleFiscal(item)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                              item.statusFiscalGeral === "emitido"
                                ? "bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100"
                                : item.statusFiscalGeral === "dispensado"
                                ? "bg-stone-100 text-stone-600 border-stone-300 hover:bg-stone-200"
                                : "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
                            }`}
                            title={
                              item.statusFiscalGeral === "emitido"
                                ? `Toque para retornar ${item.tipoDocFiscal} para Pendente`
                                : `Toque para marcar ${item.tipoDocFiscal} deste período como Emitido(a)`
                            }
                          >
                            {item.statusFiscalGeral === "emitido" ? (
                              <CheckCircle2 className="w-3 h-3 text-blue-600 shrink-0" />
                            ) : item.statusFiscalGeral === "dispensado" ? (
                              <EyeOff className="w-3 h-3 text-stone-500 shrink-0" />
                            ) : (
                              <FileText className="w-3 h-3 text-amber-600 shrink-0" />
                            )}
                            <span>
                              {item.statusFiscalGeral === "emitido"
                                ? item.tipoDocFiscal === "NF"
                                  ? "NF Emitida"
                                  : item.tipoDocFiscal === "Recibo"
                                  ? "Recibo Emitido"
                                  : "Fiscal Emitido"
                                : item.statusFiscalGeral === "parcial"
                                ? `${item.tipoDocFiscal} (${item.fiscalEmitidosCount}/${item.qtdSessoesPeriodo})`
                                : item.statusFiscalGeral === "dispensado"
                                ? item.tipoDocFiscal === "NF"
                                  ? "Dispensada"
                                  : "Sem Recibo"
                                : item.tipoDocFiscal === "NF"
                                ? "NF Pendente"
                                : item.tipoDocFiscal === "Recibo"
                                ? "Recibo Pendente"
                                : "NF/Rec. Pend."}
                            </span>
                          </button>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={
                              salvandoFechamentoKey === `${item.origemTipo}:${item.id}`
                            }
                            onClick={() => {
                              const compAlvo = isValidCompetenciaMes(competenciaSelecionada)
                                ? competenciaSelecionada
                                : item.statusEnvioInfo?.competenciaAlvo || mesAtualStr;
                              setModalStatusEnvio({
                                itemKey: `${item.origemTipo}:${item.id}`,
                                competencia: compAlvo,
                                modo: "gerenciar",
                              });
                            }}
                            className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-warm transition-colors cursor-pointer border border-soft/60 shrink-0 disabled:opacity-50"
                            title={item.statusEnvioInfo?.tooltip || "Status de envio do fechamento"}
                            aria-label={item.statusEnvioInfo?.tooltip || "Status de envio do fechamento"}
                          >
                            <span
                              className={`rounded-full transition-all ${
                                item.statusEnvioInfo?.status === "enviado"
                                  ? "w-3 h-3 bg-emerald-500 ring-2 ring-emerald-200"
                                  : item.statusEnvioInfo?.status === "desatualizado"
                                  ? "w-3 h-3 bg-amber-500 ring-2 ring-amber-200"
                                  : item.statusEnvioInfo?.status === "pendente_envio"
                                  ? "w-3 h-3 bg-rose-500 ring-2 ring-rose-200 animate-pulse"
                                  : "w-2.5 h-2.5 bg-stone-200 border border-stone-300"
                              }`}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleAbrirFichaItem(item)}
                            className="p-1.5 text-forest/70 hover:text-forest hover:bg-warm rounded-lg transition-colors cursor-pointer border border-soft/60"
                            title="Abrir Ficha de Bordo detalhada"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDispararCobrancaWhatsApp(item)}
                            className={`p-1.5 rounded-lg transition-colors cursor-pointer border ${
                              item.statusEnvioInfo?.status === "enviado"
                                ? "text-emerald-800 bg-emerald-50/80 hover:bg-emerald-100 border-emerald-200"
                                : "text-emerald-700 hover:bg-emerald-50 border-emerald-200/60"
                            }`}
                            title="Enviar fechamento e dados de pagamento no WhatsApp (sinaliza bolinha verde)"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {dadosConsolidados.linhas.length > 0 && (
              <tfoot>
                <tr className="bg-warm/70 font-bold text-xs text-forest border-t-2 border-forest/20">
                  <td className="py-3 px-3.5" colSpan={3}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="uppercase tracking-wider text-[11px]">
                        Total Consolidado ({fmtMesExtenso(competenciaSelecionada)}):
                      </span>
                      <span className="text-[10px] text-forest/60 font-normal tabular-nums">
                        ({dadosConsolidados.linhas.length} registros listados)
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-center font-mono tabular-nums font-bold">
                    {dadosConsolidados.totalSessoesGeral}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-extrabold text-forest">
                    {fmtMoeda(dadosConsolidados.totalGeralFaturado)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-extrabold text-emerald-700">
                    {fmtMoeda(dadosConsolidados.totalGeralPago)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-extrabold text-amber-700">
                    {fmtMoeda(dadosConsolidados.totalGeralPendente)}
                  </td>
                  <td
                    colSpan={3}
                    className="py-3 px-3 text-right text-[11px] text-forest/60 font-normal tabular-nums"
                  >
                    {dadosConsolidados.totalGeralPendente <= 0
                      ? "Fechamento 100% quitado"
                      : `A receber: ${fmtMoeda(dadosConsolidados.totalGeralPendente)}`}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* POPUP DE CONFERÊNCIA DE SESSÕES ANTES DA QUITAÇÃO */}
      {itemConfirmacaoQuitacao && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in"
          onClick={() => setItemConfirmacaoQuitacaoKey(null)}
        >
          <div
            className="bg-white w-full max-w-xl rounded-2xl border border-soft shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 bg-warm/60 border-b border-soft flex items-start justify-between gap-3">
              <div>
                <h3 className="font-bold font-serif text-forest text-base sm:text-lg leading-snug">
                  Conferência antes da Quitação
                </h3>
                <p className="text-xs text-forest/70 mt-0.5">
                  <span>{itemConfirmacaoQuitacao.nome}</span>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {competenciaSelecionada === "todas"
                      ? "Todas as Competências"
                      : fmtMesExtenso(competenciaSelecionada)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setItemConfirmacaoQuitacaoKey(null)}
                className="w-8 h-8 rounded-lg hover:bg-soft/60 flex items-center justify-center text-forest/60 hover:text-forest transition-colors cursor-pointer shrink-0"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs sm:text-sm">
              {/* Resumo Principal na Lógica Exata */}
              <div className="p-4 rounded-xl bg-warm/50 border border-soft text-forest leading-relaxed">
                {itemConfirmacaoQuitacao.origemTipo === "empresa_b2b" ? (
                  <p>
                    Esta empresa possui{" "}
                    <strong className="font-mono tabular-nums text-forest">
                      {itemConfirmacaoQuitacao.qtdSessoesCriadasPeriodo}
                    </strong>{" "}
                    {itemConfirmacaoQuitacao.qtdSessoesCriadasPeriodo === 1
                      ? "serviço lançado"
                      : "serviços lançados"}{" "}
                    {competenciaSelecionada === "todas" ? "no período" : "neste mês"}. Desses,{" "}
                    <strong className="font-mono tabular-nums text-emerald-800">
                      {itemConfirmacaoQuitacao.qtdSessoesPeriodo}
                    </strong>{" "}
                    {itemConfirmacaoQuitacao.qtdSessoesPeriodo === 1
                      ? "foi realizado e cobrado"
                      : "foram realizados e cobrados"}{" "}
                    (
                    <strong className="font-mono tabular-nums">
                      {fmtMoeda(itemConfirmacaoQuitacao.totalFaturado)}
                    </strong>
                    ). Confira na ficha para a quitação total.
                  </p>
                ) : (
                  <p>
                    Este paciente tem{" "}
                    <strong className="font-mono tabular-nums text-forest">
                      {itemConfirmacaoQuitacao.qtdSessoesCriadasPeriodo}
                    </strong>{" "}
                    {itemConfirmacaoQuitacao.qtdSessoesCriadasPeriodo === 1
                      ? "sessão criada"
                      : "sessões criadas"}{" "}
                    {competenciaSelecionada === "todas" ? "no período" : "neste mês"}. Dessas,{" "}
                    <strong className="font-mono tabular-nums text-emerald-800">
                      {itemConfirmacaoQuitacao.qtdSessoesPeriodo}
                    </strong>{" "}
                    {itemConfirmacaoQuitacao.qtdSessoesPeriodo === 1
                      ? "foi realizada/faturada e cobrada"
                      : "foram realizadas e cobradas"}{" "}
                    (
                    <strong className="font-mono tabular-nums">
                      {fmtMoeda(itemConfirmacaoQuitacao.totalFaturado)}
                    </strong>
                    ). Confira na ficha para a quitação total.
                  </p>
                )}

                {itemConfirmacaoQuitacao.origemTipo !== "empresa_b2b" && (
                  <div className="mt-2.5 pt-2.5 border-t border-soft/70 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-forest/75 tabular-nums">
                    <span>
                      Realizadas:{" "}
                      <strong className="text-emerald-800">
                        {itemConfirmacaoQuitacao.realizadasCount}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Faltas cobradas:{" "}
                      <strong className="text-orange-800">
                        {itemConfirmacaoQuitacao.faltasCobradasCount}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Sem baixa (Agendadas):{" "}
                      <strong
                        className={
                          itemConfirmacaoQuitacao.sessoesSemBaixaCount > 0
                            ? "text-amber-800"
                            : "text-forest/70"
                        }
                      >
                        {itemConfirmacaoQuitacao.sessoesSemBaixaCount}
                      </strong>
                    </span>
                    {itemConfirmacaoQuitacao.sessoesIsentasCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Isentas/Remarcadas:{" "}
                          <strong>{itemConfirmacaoQuitacao.sessoesIsentasCount}</strong>
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Alerta Anti-Esquecimento quando há sessões sem baixa */}
              {itemConfirmacaoQuitacao.sessoesSemBaixaCount > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex items-start gap-2.5 text-xs text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <strong className="block font-bold text-amber-950">
                      Atenção: {itemConfirmacaoQuitacao.sessoesSemBaixaCount}{" "}
                      {itemConfirmacaoQuitacao.sessoesSemBaixaCount === 1
                        ? "sessão ainda está marcada como Agendada (sem baixa)"
                        : "sessões ainda estão marcadas como Agendada (sem baixa)"}
                    </strong>
                    <span>
                      Essas sessões não estão incluídas no valor abaixo. Caso tenham sido
                      realizadas ou sejam faltas cobradas, abra a ficha (ou a agenda) antes de
                      concluir a quitação para não deixar valores para trás.
                    </span>
                  </div>
                </div>
              )}

              {/* Lista Cronológica das Sessões do Período */}
              <div className="border border-soft rounded-xl overflow-hidden">
                <div className="px-3.5 py-2 bg-warm/40 border-b border-soft flex items-center justify-between text-[11px] font-bold text-forest/75">
                  <span>Sessões lançadas no período</span>
                  <span className="font-mono tabular-nums">
                    {itemConfirmacaoQuitacao.qtdSessoesCriadasPeriodo} registro(s)
                  </span>
                </div>
                <div className="max-h-52 overflow-y-auto divide-y divide-soft/60">
                  {itemConfirmacaoQuitacao.sessoesCriadasPeriodo.map(
                    (sessao: SessaoFaturamentoItem, idxS: number) => {
                      const dataBr = sessao.data
                        ? sessao.data.split("-").reverse().join("/")
                        : "Sem data";
                      const entraNaCobranca = isSessaoCobravel(sessao);
                      const jaPaga = sessao.statusPagamento === "pago" && entraNaCobranca;

                      return (
                        <div
                          key={`${sessao.id}-${idxS}`}
                          className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                            entraNaCobranca ? "bg-white" : "bg-warm/25"
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            {sessao.statusAtendimento === "realizada" ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : sessao.statusAtendimento === "falta_cobrada" ? (
                              <UserX className="w-3.5 h-3.5 text-orange-700 shrink-0" />
                            ) : sessao.statusAtendimento === "agendada" ? (
                              <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            ) : sessao.statusAtendimento === "desmarcada_antecedencia" ? (
                              <RotateCcw className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <span className="font-mono tabular-nums font-semibold text-forest">
                                {dataBr}
                                {sessao.horario ? ` · ${sessao.horario}` : ""}
                              </span>
                              <span className="text-forest/65 ml-2">
                                {sessao.statusAtendimento === "realizada"
                                  ? "Realizada"
                                  : sessao.statusAtendimento === "falta_cobrada"
                                  ? "Falta Cobrada"
                                  : sessao.statusAtendimento === "agendada"
                                  ? "Agendada (sem baixa)"
                                  : sessao.statusAtendimento === "desmarcada_antecedencia"
                                  ? "Remarcada (isenta)"
                                  : "Cancelada (isenta)"}
                              </span>
                            </div>
                          </div>

                          <div className="text-right shrink-0 font-mono tabular-nums">
                            {entraNaCobranca ? (
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-forest">
                                  {fmtMoeda(Number(sessao.valor) || 0)}
                                </span>
                                <span
                                  className={`text-[10px] font-sans font-semibold ${
                                    jaPaga ? "text-emerald-700" : "text-amber-700"
                                  }`}
                                >
                                  {jaPaga ? "Pago" : "A quitar"}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11px] font-sans text-forest/45">
                                Não cobrada
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    }
                  )}
                </div>
              </div>

              {/* Resumo Financeiro da Quitação */}
              <div className="grid grid-cols-3 gap-2 pt-1 text-xs font-mono tabular-nums">
                <div className="p-2.5 rounded-xl border border-soft bg-white">
                  <span className="font-sans text-[10px] text-forest/60 block">
                    Total Cobrado ({itemConfirmacaoQuitacao.qtdSessoesPeriodo})
                  </span>
                  <strong className="text-forest text-sm">
                    {fmtMoeda(itemConfirmacaoQuitacao.totalFaturado)}
                  </strong>
                </div>
                <div className="p-2.5 rounded-xl border border-soft bg-white">
                  <span className="font-sans text-[10px] text-forest/60 block">Já Pago</span>
                  <strong className="text-emerald-700 text-sm">
                    {fmtMoeda(itemConfirmacaoQuitacao.totalPago)}
                  </strong>
                </div>
                <div className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50">
                  <span className="font-sans text-[10px] text-emerald-900/75 block font-semibold">
                    Quitar Agora
                  </span>
                  <strong className="text-emerald-800 text-sm">
                    {fmtMoeda(itemConfirmacaoQuitacao.totalPendente)}
                  </strong>
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="px-5 py-3.5 bg-warm/40 border-t border-soft flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setItemConfirmacaoQuitacaoKey(null)}
                className="px-3.5 py-2 rounded-xl border border-soft bg-white hover:bg-warm text-forest/80 hover:text-forest text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const alvo = itemConfirmacaoQuitacao;
                    setItemConfirmacaoQuitacaoKey(null);
                    handleAbrirFichaItem(alvo);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-forest/30 bg-white hover:bg-forest/5 text-forest text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>Conferir na Ficha</span>
                </button>

                {itemConfirmacaoQuitacao.qtdSessoesPeriodo > 0 &&
                  itemConfirmacaoQuitacao.totalPendente > 0 && (
                    <button
                      type="button"
                      disabled={
                        salvandoBadgeKey ===
                        `pag-${itemConfirmacaoQuitacao.origemTipo}-${itemConfirmacaoQuitacao.id}`
                      }
                      onClick={() =>
                        executarAtualizacaoPagamentoLinha(itemConfirmacaoQuitacao, "pago")
                      }
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Confirmar Quitação ({fmtMoeda(itemConfirmacaoQuitacao.totalPendente)})
                      </span>
                    </button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE GERENCIAMENTO DO STATUS DE ENVIO DO FECHAMENTO (BOLINHA VERDE / VERMELHA) */}
      {modalStatusEnvio && itemModalStatusEnvio && (() => {
        const compModal = isValidCompetenciaMes(modalStatusEnvio.competencia)
          ? modalStatusEnvio.competencia
          : mesAtualStr;
        const resumoComp = calcularResumoCompetenciaItem(itemModalStatusEnvio, compModal);
        const fechamentosMap = sanitizeFechamentosEnviadosMap(
          itemModalStatusEnvio.rawObject?.fechamentosEnviados
        );
        const avalComp = avaliarStatusEnvioFechamento({
          competencia: compModal,
          fechamentosEnviados: fechamentosMap,
          qtdSessoesCobraveis: resumoComp.qtdSessoes,
          totalFaturado: resumoComp.totalFaturado,
          totalPendente: resumoComp.totalPendente,
          dataRef: hoje,
        });
        const isSalvando =
          salvandoFechamentoKey ===
          `${itemModalStatusEnvio.origemTipo}:${itemModalStatusEnvio.id}`;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in"
            onClick={() => setModalStatusEnvio(null)}
          >
            <div
              className="bg-white w-full max-w-md rounded-2xl border border-soft shadow-2xl overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-warm/50 border-b border-soft flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-bold font-serif text-forest text-base truncate">
                    {modalStatusEnvio.modo === "selecionar_mes_wpp"
                      ? "Escolher Competência para Envio"
                      : "Sinalização de Fechamento Mensal"}
                  </h3>
                  <p className="text-xs text-forest/70 truncate mt-0.5">
                    {itemModalStatusEnvio.nome}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalStatusEnvio(null)}
                  className="w-8 h-8 rounded-lg hover:bg-soft/60 flex items-center justify-center text-forest/60 hover:text-forest transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-forest/65">
                    Competência (Mês de Referência)
                  </label>
                  <select
                    value={compModal}
                    onChange={(e) =>
                      setModalStatusEnvio((prev) =>
                        prev ? { ...prev, competencia: e.target.value } : prev
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl border border-soft bg-warm/20 font-bold text-xs text-forest outline-none focus:border-emerald-600 cursor-pointer"
                  >
                    {mesesDisponiveis.map((m) => (
                      <option key={m} value={m}>
                        {fmtMesExtenso(m)} {m === mesAtualStr ? "· Atual" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  className={`p-3.5 rounded-xl border space-y-1.5 ${
                    avalComp.status === "enviado"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-950"
                      : avalComp.status === "desatualizado"
                      ? "bg-amber-50 border-amber-200 text-amber-950"
                      : avalComp.status === "pendente_envio"
                      ? "bg-rose-50 border-rose-200 text-rose-950"
                      : "bg-warm/30 border-soft text-forest"
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    <span
                      className={`w-3 h-3 rounded-full shrink-0 ${
                        avalComp.status === "enviado"
                          ? "bg-emerald-500"
                          : avalComp.status === "desatualizado"
                          ? "bg-amber-500"
                          : avalComp.status === "pendente_envio"
                          ? "bg-rose-500"
                          : "bg-stone-300"
                      }`}
                    />
                    <span>{avalComp.labelCurto}</span>
                  </div>
                  <p className="text-[11px] opacity-90 leading-relaxed">
                    {avalComp.registro ? (
                      <>
                        Registrado em{" "}
                        <strong>{formatDataHoraBrIso(avalComp.registro.enviadoEmIso)}</strong> via{" "}
                        <strong>{formatOrigemCanalFechamento(avalComp.registro)}</strong>.
                        {avalComp.status === "desatualizado" &&
                          " Valores ou sessões desta competência mudaram após o envio."}
                      </>
                    ) : (
                      avalComp.tooltip
                    )}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-center">
                  <div className="p-2.5 rounded-xl border border-soft bg-white">
                    <span className="font-sans text-[10px] text-forest/60 block">
                      Itens Cobráveis
                    </span>
                    <strong className="text-sm text-forest">{resumoComp.qtdSessoes}</strong>
                  </div>
                  <div className="p-2.5 rounded-xl border border-soft bg-white">
                    <span className="font-sans text-[10px] text-forest/60 block">Total Mês</span>
                    <strong className="text-sm text-forest">
                      {fmtMoeda(resumoComp.totalFaturado)}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-xl border border-amber-200 bg-amber-50/50">
                    <span className="font-sans text-[10px] text-amber-900/75 block">Pendente</span>
                    <strong className="text-sm text-amber-800">
                      {fmtMoeda(resumoComp.totalPendente)}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 bg-warm/40 border-t border-soft flex flex-wrap items-center justify-between gap-2">
                {avalComp.registro ? (
                  <button
                    type="button"
                    disabled={isSalvando}
                    onClick={async () => {
                      await removerEnvioFechamentoItem(itemModalStatusEnvio, compModal);
                      setModalStatusEnvio(null);
                    }}
                    className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Desmarcar Envio
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isSalvando}
                    onClick={async () => {
                      await registrarEnvioFechamentoItem(
                        itemModalStatusEnvio,
                        compModal,
                        "manual"
                      );
                      showToast(
                        `Fechamento de ${formatCompetenciaCurta(compModal)} marcado como enviado!`,
                        "success"
                      );
                      setModalStatusEnvio(null);
                    }}
                    className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Marcar Enviado (Verde)</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isSalvando || resumoComp.qtdSessoes === 0}
                  onClick={async () => {
                    const alvo = itemModalStatusEnvio;
                    setModalStatusEnvio(null);
                    await handleDispararCobrancaWhatsApp(alvo, compModal);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5 text-sun" />
                  <span>Enviar no WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
