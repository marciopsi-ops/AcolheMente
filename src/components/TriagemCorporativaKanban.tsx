import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Building2,
  User,
  Clock,
  Calendar,
  DollarSign,
  CheckCircle2,
  AlertCircle,
  XCircle,
  MessageCircle,
  FileText,
  Search,
  Filter,
  ArrowRight,
  Sparkles,
  RefreshCw,
  UserCheck,
  UserX,
  Layers,
  Briefcase,
  Heart,
  ShieldCheck,
  Eye,
  Check,
  Plus,
  X,
  Phone,
  FileSignature,
  Copy,
  ExternalLink,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Edit3,
  CreditCard,
  Mail,
  Compass,
  Archive,
  CheckCheck,
} from "lucide-react";
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  doc,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import {
  FichaBordoCorporativa,
  StatusFichaCorporativa,
  BeneficioAcessoItem,
  DEFAULT_SERVICOS_CORPORATIVOS,
  getTimestampMillis,
  isAcessoTriagemInicial,
  resolveStatusTriagemAcesso,
  StatusTriagemAcesso,
} from "../types/corporativo";
import { FichaPacienteExternoModal } from "./FichaPacienteExternoModal";
import {
  normalizePerfisFaturamento,
  resolvePerfilFaturamentoAtivo,
  formatPerfilCurtoLabel,
  formatPerfilSelectOption,
} from "../types/faturamento";
import { buildWelcomeFirstContactMessage, formatWhatsAppPhone } from "../utils/formatters";

interface TriagemCorporativaKanbanProps {
  currentRole: "master" | "triagem" | "profissional";
  currentUserProfile?: Record<string, any> | null;
  onUpdateProfileLocal?: (patch: Record<string, any>) => void;
  onOpenWhatsApp?: (phone: string, text?: string) => void;
  onNavigateToAgenda?: (pacienteId?: string) => void;
}

export const TriagemCorporativaKanban: React.FC<TriagemCorporativaKanbanProps> = ({
  currentRole,
  currentUserProfile,
  onUpdateProfileLocal,
  onOpenWhatsApp,
  onNavigateToAgenda,
}) => {
  const [fichas, setFichas] = useState<FichaBordoCorporativa[]>([]);
  const [loading, setLoading] = useState(true);
  const [acessos, setAcessos] = useState<BeneficioAcessoItem[]>([]);
  const [loadingAcessos, setLoadingAcessos] = useState(false);

  // Subabas do Corporativo: Atendimento -> Solicitação de Serviço -> Triagens / Visitas (Gestão) -> Desfechos
  const [modoKanban, setModoKanban] = useState<"solicitacoes" | "atendimento" | "triagens" | "desfechos">("atendimento");
  const [filtroTriagemModo, setFiltroTriagemModo] = useState<"pendentes" | "todos">("pendentes");
  const userChangedTabRef = useRef(false);

  const handleSelectModoKanban = (nextModo: "solicitacoes" | "atendimento" | "triagens" | "desfechos") => {
    userChangedTabRef.current = true;
    setModoKanban(nextModo);
  };

  // Filtros
  const [busca, setBusca] = useState("");
  const [filtroEmpresa, setFiltroEmpresa] = useState<string>("todas");
  const [filtroProfissional, setFiltroProfissional] = useState<string>("todos");
  const [filtroPerfilFaturamento, setFiltroPerfilFaturamento] = useState<string>("todos");
  const [sortOrder, setSortOrder] = useState<"fifo" | "recent" | "alfabetica">("alfabetica");

  // Estado de Expansão/Minimização dos Cards de Pacientes Corporativos
  const [expandedFichas, setExpandedFichas] = useState<Record<string, boolean>>({});
  const toggleExpandFicha = (id: string) => {
    setExpandedFichas((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Modais
  const [fichaDetalhes, setFichaDetalhes] = useState<FichaBordoCorporativa | null>(null);
  const [modalDesfecho, setModalDesfecho] = useState<{
    isOpen: boolean;
    ficha: FichaBordoCorporativa | null;
    tipo: "alta" | "interrupcao";
    motivo: string;
  }>({
    isOpen: false,
    ficha: null,
    tipo: "alta",
    motivo: "",
  });

  const [savingAction, setSavingAction] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const isProfissional = currentRole === "profissional";

  // Carregar fichas de triagem corporativa em tempo real
  useEffect(() => {
    setLoading(true);
    const q = query(collection(db, "triagem_corporativa"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: FichaBordoCorporativa[] = [];
        snapshot.forEach((docSnap) => {
          items.push({
            id: docSnap.id,
            ...(docSnap.data() as Omit<FichaBordoCorporativa, "id">),
          });
        });
        setFichas(items);
        setLoading(false);
      },
      (err) => {
        console.error("Erro ao carregar triagem corporativa:", err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // Carregar triagens iniciais / visitas na vitrine (apenas para Gestão e Triagem — nunca exposto a profissionais)
  useEffect(() => {
    if (isProfissional) {
      setAcessos([]);
      setLoadingAcessos(false);
      return;
    }
    setLoadingAcessos(true);
    const q = query(collection(db, "beneficio_acessos"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: BeneficioAcessoItem[] = [];
        snapshot.forEach((docSnap) => {
          items.push({
            id: docSnap.id,
            ...(docSnap.data() as Omit<BeneficioAcessoItem, "id">),
          });
        });
        setAcessos(items);
        setLoadingAcessos(false);
      },
      (err) => {
        console.error("Erro ao carregar acessos de triagem corporativa:", err);
        setLoadingAcessos(false);
      }
    );

    return () => unsubscribe();
  }, [isProfissional]);

  // Lista única de empresas e profissionais para filtros (somente necessária para master/triagem)
  const empresasList = useMemo(() => {
    const names = new Set<string>();
    fichas.forEach((f) => {
      if (f.empresaNome) names.add(f.empresaNome);
    });
    if (!isProfissional) {
      acessos.forEach((a) => {
        if (a.empresaNome) names.add(a.empresaNome);
      });
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [fichas, acessos, isProfissional]);

  const profissionaisList = useMemo(() => {
    return Array.from(new Set(fichas.map((f) => f.profissionalNome).filter(Boolean)));
  }, [fichas]);

  const perfisProfissional = useMemo(
    () => normalizePerfisFaturamento(currentUserProfile),
    [currentUserProfile]
  );

  const resolverPerfilFicha = (f: FichaBordoCorporativa) =>
    resolvePerfilFaturamentoAtivo(
      perfisProfissional,
      (f as any).perfilFaturamentoId,
      (f as any).perfilFaturamento || currentUserProfile?.faturamentoPadrao || "PF"
    );

  // Filtragem de fichas formais (triagem_corporativa)
  const fichasFiltradas = fichas.filter((f) => {
    // Para profissionais, SÓ podem aparecer os pacientes que chamaram esse profissional pelo WhatsApp
    if (isProfissional) {
      const matchProfLogado = Boolean(
        (currentUserProfile?.uid && f.profissionalId === currentUserProfile.uid) ||
        (currentUserProfile?.name &&
          f.profissionalNome &&
          f.profissionalNome.trim().toLowerCase() === currentUserProfile.name.trim().toLowerCase()) ||
        (currentUserProfile?.nome &&
          f.profissionalNome &&
          f.profissionalNome.trim().toLowerCase() === currentUserProfile.nome.trim().toLowerCase()) ||
        (currentUserProfile?.crp &&
          f.profissionalCrp &&
          currentUserProfile.crp.replace(/\D/g, "").length > 0 &&
          f.profissionalCrp.replace(/\D/g, "") === currentUserProfile.crp.replace(/\D/g, ""))
      );

      if (!matchProfLogado) {
        return false;
      }

      if (filtroPerfilFaturamento !== "todos") {
        const pResolvido = resolverPerfilFicha(f);
        if (
          pResolvido.via !== filtroPerfilFaturamento &&
          pResolvido.id !== filtroPerfilFaturamento
        ) {
          return false;
        }
      }
    }

    const matchBusca =
      !busca ||
      f.colaboradorNome?.toLowerCase().includes(busca.toLowerCase()) ||
      (!isProfissional && f.empresaNome?.toLowerCase().includes(busca.toLowerCase())) ||
      f.dependenteInfo?.toLowerCase().includes(busca.toLowerCase()) ||
      f.servicoNome?.toLowerCase().includes(busca.toLowerCase()) ||
      (!isProfissional && f.profissionalNome?.toLowerCase().includes(busca.toLowerCase())) ||
      f.queixa?.toLowerCase().includes(busca.toLowerCase());

    const matchEmpresa = isProfissional || filtroEmpresa === "todas" || f.empresaNome === filtroEmpresa;
    const matchProf = isProfissional || filtroProfissional === "todos" || f.profissionalNome === filtroProfissional;

    return matchBusca && matchEmpresa && matchProf;
  });

  fichasFiltradas.sort((a, b) => {
    if (sortOrder === "alfabetica") {
      const nameA = (a.colaboradorNome || a.nome || "").toLowerCase();
      const nameB = (b.colaboradorNome || b.nome || "").toLowerCase();
      return nameA.localeCompare(nameB, 'pt-BR');
    }
    const timeA = a.createdAt?.toMillis?.() || new Date(a.createdAt || 0).getTime();
    const timeB = b.createdAt?.toMillis?.() || new Date(b.createdAt || 0).getTime();
    if (sortOrder === "recent") {
      return timeB - timeA;
    }
    return timeA - timeB;
  });

  // Separação por colunas (com deduplicação de solicitações repetidas para o mesmo colaborador / whatsapp)
  const solicitacoesRaw = fichasFiltradas.filter((f) => f.status === "solicitacao_servico");
  const solicitacoesMap = new Map<string, FichaBordoCorporativa>();
  solicitacoesRaw.forEach((f) => {
    const key = `${(f.colaboradorWhatsapp || "").replace(/\D/g, "")}_${f.empresaId || f.empresaNome || ""}`.toLowerCase();
    if (!key || key === "_") {
      solicitacoesMap.set(f.id, f);
    } else {
      const existing = solicitacoesMap.get(key);
      if (!existing) {
        solicitacoesMap.set(key, f);
      } else {
        const timeExisting = existing.createdAt?.toMillis?.() || new Date(existing.createdAt || 0).getTime();
        const timeCurrent = f.createdAt?.toMillis?.() || new Date(f.createdAt || 0).getTime();
        if (timeCurrent > timeExisting) {
          solicitacoesMap.set(key, f);
        }
      }
    }
  });
  const solicitacoes = Array.from(solicitacoesMap.values());
  const pacientesAtivos = fichasFiltradas.filter((f) => f.status === "paciente");
  const altas = fichasFiltradas.filter((f) => f.status === "alta");
  const interrupcoes = fichasFiltradas.filter((f) => f.status === "interrupcao");

  // Triagens iniciais / visitas na vitrine (Gestão e Triagem)
  const triagensIniciaisComStatus = useMemo(() => {
    if (isProfissional) return [] as Array<BeneficioAcessoItem & { _statusTriagem: StatusTriagemAcesso }>;
    const filtradas = acessos
      .filter(isAcessoTriagemInicial)
      .filter((a) => {
        const buscaLower = busca.trim().toLowerCase();
        const matchBusca =
          !buscaLower ||
          a.colaboradorNome?.toLowerCase().includes(buscaLower) ||
          a.empresaNome?.toLowerCase().includes(buscaLower) ||
          a.dependenteInfo?.toLowerCase().includes(buscaLower) ||
          a.temaPrincipal?.toLowerCase().includes(buscaLower) ||
          a.outrasDemandasTexto?.toLowerCase().includes(buscaLower) ||
          (Array.isArray(a.temas) && a.temas.some((t) => t.toLowerCase().includes(buscaLower)));
        const matchEmpresa = filtroEmpresa === "todas" || a.empresaNome === filtroEmpresa;
        return matchBusca && matchEmpresa;
      })
      .map((a) => ({
        ...a,
        _statusTriagem: resolveStatusTriagemAcesso(a, fichas, acessos),
      }));

    filtradas.sort((a, b) => {
      if (sortOrder === "alfabetica") {
        return (a.colaboradorNome || "").toLowerCase().localeCompare((b.colaboradorNome || "").toLowerCase(), "pt-BR");
      }
      const timeA = getTimestampMillis(a.createdAt);
      const timeB = getTimestampMillis(b.createdAt);
      if (sortOrder === "recent") return timeB - timeA;
      return timeA - timeB;
    });

    return filtradas;
  }, [isProfissional, acessos, fichas, busca, filtroEmpresa, sortOrder]);

  const triagensPendentes = useMemo(
    () => triagensIniciaisComStatus.filter((t) => t._statusTriagem === "aguardando" || t._statusTriagem === "contatado"),
    [triagensIniciaisComStatus]
  );

  const triagensAguardandoContato = useMemo(
    () => triagensIniciaisComStatus.filter((t) => t._statusTriagem === "aguardando"),
    [triagensIniciaisComStatus]
  );

  const triagensExibidas =
    filtroTriagemModo === "todos" ? triagensIniciaisComStatus : triagensPendentes;

  // Subaba padrão inteligente ao carregar os dados iniciais (sem sobrescrever escolha manual)
  useEffect(() => {
    if (loading || loadingAcessos || userChangedTabRef.current) return;
    if (solicitacoes.length > 0) {
      setModoKanban("solicitacoes");
    } else if (!isProfissional && triagensPendentes.length > 0 && pacientesAtivos.length === 0) {
      setModoKanban("triagens");
    }
  }, [loading, loadingAcessos, isProfissional, solicitacoes.length, triagensPendentes.length, pacientesAtivos.length]);

  // Ação: Aceitar Ficha de Bordo (Mover de Solicitação de Serviço para Paciente)
  const handleAceitarFicha = async (ficha: FichaBordoCorporativa) => {
    setSavingAction(true);
    try {
      const proNome =
        currentUserProfile?.nome ||
        currentUserProfile?.name ||
        ficha.profissionalNome ||
        "Profissional Parceiro";

      const agora = new Date().toISOString();
      const novoHistorico = [
        ...(ficha.historico || []),
        {
          data: agora,
          autor: proNome,
          acao: "Aceite formalizado na Ficha de Bordo",
          detalhes: `Status alterado de Solicitação de Serviço para Paciente em atendimento ativo. Aceito por ${proNome}.`,
        },
      ];

      await updateDoc(doc(db, "triagem_corporativa", ficha.id), {
        status: "paciente",
        dataAceite: serverTimestamp(),
        aceitoPor: proNome,
        updatedAt: serverTimestamp(),
        historico: novoHistorico,
      });

      showToast(`Ficha de ${ficha.colaboradorNome} aceita com sucesso! Movida para Paciente.`);
      if (fichaDetalhes?.id === ficha.id) {
        setFichaDetalhes((prev) => (prev ? { ...prev, status: "paciente", aceitoPor: proNome } : null));
      }
    } catch (err) {
      console.error("Erro ao aceitar ficha corporativa:", err);
      showToast("Não foi possível formalizar o aceite. Tente novamente.");
    } finally {
      setSavingAction(false);
    }
  };

  // Ação: Concluir Alta ou Interrupção
  const handleConfirmarDesfecho = async () => {
    if (!modalDesfecho.ficha) return;
    setSavingAction(true);
    try {
      const ficha = modalDesfecho.ficha;
      const autorNome =
        currentUserProfile?.nome || currentUserProfile?.name || "Equipe de Gestão";
      const agora = new Date().toISOString();
      const tipoLabel = modalDesfecho.tipo === "alta" ? "Alta Clínica" : "Interrupção de Atendimento";

      const novoHistorico = [
        ...(ficha.historico || []),
        {
          data: agora,
          autor: autorNome,
          acao: `Registro de ${tipoLabel}`,
          detalhes: modalDesfecho.motivo || `Desfecho registrado pelo profissional/triagem.`,
        },
      ];

      await updateDoc(doc(db, "triagem_corporativa", ficha.id), {
        status: modalDesfecho.tipo,
        dataDesfecho: serverTimestamp(),
        motivoDesfecho: modalDesfecho.motivo.trim(),
        updatedAt: serverTimestamp(),
        historico: novoHistorico,
      });

      showToast(`${tipoLabel} registrada para ${ficha.colaboradorNome}.`);
      setModalDesfecho({ isOpen: false, ficha: null, tipo: "alta", motivo: "" });
      if (fichaDetalhes?.id === ficha.id) {
        setFichaDetalhes((prev) =>
          prev ? { ...prev, status: modalDesfecho.tipo, motivoDesfecho: modalDesfecho.motivo } : null
        );
      }
    } catch (err) {
      console.error("Erro ao registrar desfecho corporativo:", err);
      showToast("Erro ao salvar desfecho. Tente novamente.");
    } finally {
      setSavingAction(false);
    }
  };

  // Ação: Reativar como Paciente
  const handleReativarPaciente = async (ficha: FichaBordoCorporativa) => {
    setSavingAction(true);
    try {
      const autorNome =
        currentUserProfile?.nome || currentUserProfile?.name || "Equipe de Gestão";
      const agora = new Date().toISOString();
      const novoHistorico = [
        ...(ficha.historico || []),
        {
          data: agora,
          autor: autorNome,
          acao: "Reativação do Atendimento",
          detalhes: "Caso reativado e retornado para a coluna de Paciente em atendimento.",
        },
      ];

      await updateDoc(doc(db, "triagem_corporativa", ficha.id), {
        status: "paciente",
        updatedAt: serverTimestamp(),
        historico: novoHistorico,
      });

      showToast(`Caso de ${ficha.colaboradorNome} reativado com sucesso como Paciente.`);
      if (fichaDetalhes?.id === ficha.id) {
        setFichaDetalhes((prev) => (prev ? { ...prev, status: "paciente" } : null));
      }
    } catch (err) {
      console.error("Erro ao reativar ficha corporativa:", err);
      showToast("Erro ao reativar caso.");
    } finally {
      setSavingAction(false);
    }
  };

  // Helper de link de WhatsApp
  const handleAbrirWhatsApp = (ficha: FichaBordoCorporativa) => {
    const fullNumber = formatWhatsAppPhone(ficha.colaboradorWhatsapp);
    if (!fullNumber) {
      showToast("WhatsApp do colaborador não informado.");
      return;
    }
    const msg =
      currentRole === "profissional"
        ? encodeURIComponent(
            buildWelcomeFirstContactMessage({
              pacienteNome:
                ficha.beneficiarioTipo === "dependente" && ficha.dependenteInfo
                  ? ficha.dependenteInfo
                  : ficha.colaboradorNome,
              profissionalNome:
                currentUserProfile?.name ||
                currentUserProfile?.nome ||
                ficha.profissionalNome,
              profissionalCrp: currentUserProfile?.crp,
              profissionalUid:
                currentUserProfile?.uid ||
                currentUserProfile?.id ||
                ficha.profissionalId,
            })
          )
        : encodeURIComponent(
            `Olá, ${ficha.colaboradorNome}! Aqui é da equipe AcolheMente em relação ao seu benefício corporativo da empresa *${ficha.empresaNome}*.`
          );
    window.open(`https://wa.me/${fullNumber}?text=${msg}`, "_blank");
  };

  // Ação Gestão/Triagem: Atualizar status de uma triagem inicial (beneficio_acessos)
  const handleAtualizarStatusAcesso = async (
    acesso: BeneficioAcessoItem,
    novoStatus: "contatado" | "arquivado" | ""
  ) => {
    setSavingAction(true);
    try {
      const autorNome =
        currentUserProfile?.nome || currentUserProfile?.name || "Equipe de Triagem";
      await updateDoc(doc(db, "beneficio_acessos", acesso.id), {
        atendimentoTriagemStatus: novoStatus || null,
        atendimentoTriagemAtualizadoEm: serverTimestamp(),
        atendimentoTriagemPor: autorNome,
      });
      if (novoStatus === "contatado") {
        showToast(`Contato com ${acesso.colaboradorNome || "colaborador"} registrado.`);
      } else if (novoStatus === "arquivado") {
        showToast(`Registro de ${acesso.colaboradorNome || "colaborador"} arquivado.`);
      } else {
        showToast(`Registro de ${acesso.colaboradorNome || "colaborador"} reaberto como pendente.`);
      }
    } catch (err) {
      console.error("Erro ao atualizar status da triagem inicial:", err);
      showToast("Não foi possível atualizar o registro.");
    } finally {
      setSavingAction(false);
    }
  };

  const handleWhatsAppAcesso = (acesso: BeneficioAcessoItem) => {
    const fullNumber = formatWhatsAppPhone(acesso.colaboradorWhatsapp || "");
    if (!fullNumber) {
      showToast("WhatsApp do colaborador não informado.");
      return;
    }
    const nome = acesso.colaboradorNome || "Colaborador(a)";
    const emp = acesso.empresaNome || "sua empresa";
    const msg = encodeURIComponent(
      `Olá, ${nome}! Tudo bem?\n\nAqui é da equipe de Triagem e Acolhimento do Projeto AcolheMente. Vimos que você iniciou sua triagem pelo benefício corporativo da *${emp}* e gostaríamos de saber se precisa de ajuda para escolher um psicólogo ou agendar seu atendimento com sigilo absoluto.`
    );
    window.open(`https://wa.me/${fullNumber}?text=${msg}`, "_blank");
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-forest text-white px-5 py-3 rounded-2xl shadow-xl border border-forest/20 text-xs font-medium flex items-center gap-2 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* HEADER DA ABA CORPORATIVA */}
      <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-soft shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3">
        <div>
          <div className="flex items-center gap-2 mb-0.5 sm:mb-1">
            <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 text-[10px] font-bold rounded-full border border-emerald-200 flex items-center gap-1">
              <Building2 className="w-3 h-3" />
              Convênios Corporativos
            </span>
            <span className="text-[10px] sm:text-[11px] text-forest/50 font-medium">
              Fichas de Bordo & Triagem
            </span>
          </div>
          <h2 className="text-base sm:text-lg font-bold font-serif text-forest leading-tight">
            {isProfissional ? "Acolhimento Corporativo" : "Esteira & Kanban Corporativo"}
          </h2>
          <p className="text-[10px] sm:text-[11px] text-forest/70 max-w-2xl mt-0.5 leading-relaxed">
            {isProfissional
              ? "Colaboradores e dependentes credenciados que acionaram você via WhatsApp para agendamento e acompanhamento."
              : "Fluxo exclusivo de colaboradores e dependentes credenciados: solicitações, aceite, ativos e desfechos."}
          </p>
        </div>

      </div>

      {/* CARDS ENXUTOS E MINIMALISTAS - ESTILO AGENDA */}
      <div className={`grid grid-cols-2 ${!isProfissional ? "sm:grid-cols-3 lg:grid-cols-5" : "sm:grid-cols-4"} gap-2`}>
        {/* Em Atendimento (Ativos) */}
        <button
          type="button"
          onClick={() => handleSelectModoKanban("atendimento")}
          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
            modoKanban === "atendimento"
              ? "bg-emerald-50/80 border-emerald-300 ring-2 ring-emerald-600/20 shadow-xs"
              : "bg-white border-soft hover:border-emerald-200 shadow-2xs"
          }`}
          title="Ver pacientes corporativos em atendimento ativo"
        >
          <div className="min-w-0">
            <span className="text-[10px] font-semibold text-emerald-800 uppercase tracking-wider block truncate">
              Em Atendimento
            </span>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="text-base sm:text-lg font-bold text-emerald-800 leading-tight block tabular-nums">
                {pacientesAtivos.length}
              </span>
              <span className="text-[10px] text-emerald-700/70 font-medium">ativos</span>
            </div>
          </div>
          <div className="w-7 h-7 rounded-lg bg-emerald-100/80 flex items-center justify-center shrink-0">
            <Layers className="w-3.5 h-3.5 text-emerald-700" />
          </div>
        </button>

        {/* Solicitações de Serviço */}
        <button
          type="button"
          onClick={() => handleSelectModoKanban("solicitacoes")}
          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
            modoKanban === "solicitacoes"
              ? "bg-amber-50/80 border-amber-300 ring-2 ring-amber-600/20 shadow-xs"
              : "bg-white border-soft hover:border-amber-200 shadow-2xs"
          }`}
          title="Ver novas solicitações de acolhimento aguardando aceite"
        >
          <div className="min-w-0">
            <span className="text-[10px] font-semibold text-amber-800 uppercase tracking-wider block truncate">
              Solicitações
            </span>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="text-base sm:text-lg font-bold text-amber-800 leading-tight block tabular-nums">
                {solicitacoes.length}
              </span>
              <span className="text-[10px] text-amber-700/70 font-medium">aguardando</span>
            </div>
          </div>
          <div className="w-7 h-7 rounded-lg bg-amber-100/80 flex items-center justify-center shrink-0">
            <Clock className="w-3.5 h-3.5 text-amber-700" />
          </div>
        </button>

        {/* Triagens / Visitas na Vitrine (Somente Gestão/Triagem) */}
        {!isProfissional && (
          <button
            type="button"
            onClick={() => handleSelectModoKanban("triagens")}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
              modoKanban === "triagens"
                ? "bg-sky-50/80 border-sky-300 ring-2 ring-sky-600/20 shadow-xs"
                : "bg-white border-soft hover:border-sky-200 shadow-2xs"
            }`}
            title="Ver colaboradores que concluíram a triagem inicial e acessaram a vitrine"
          >
            <div className="min-w-0">
              <span className="text-[10px] font-semibold text-sky-800 uppercase tracking-wider block truncate">
                Triagens / Visitas
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-base sm:text-lg font-bold text-sky-800 leading-tight block tabular-nums">
                  {triagensPendentes.length}
                </span>
                <span className="text-[10px] text-sky-700/70 font-medium truncate">
                  {triagensAguardandoContato.length > 0 ? "na vitrine" : "pendentes"}
                </span>
              </div>
            </div>
            <div className="w-7 h-7 rounded-lg bg-sky-100/80 flex items-center justify-center shrink-0">
              <Compass className="w-3.5 h-3.5 text-sky-700" />
            </div>
          </button>
        )}

        {/* Altas / Interrupções */}
        <button
          type="button"
          onClick={() => handleSelectModoKanban("desfechos")}
          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
            modoKanban === "desfechos"
              ? "bg-purple-50/80 border-purple-300 ring-2 ring-purple-600/20 shadow-xs"
              : "bg-white border-soft hover:border-purple-200 shadow-2xs"
          }`}
          title="Ver pacientes com desfecho (Altas ou Interrupções)"
        >
          <div className="min-w-0">
            <span className="text-[10px] font-semibold text-purple-800 uppercase tracking-wider block truncate">
              Altas / Interrupções
            </span>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="text-base sm:text-lg font-bold text-purple-800 leading-tight block tabular-nums">
                {altas.length + interrupcoes.length}
              </span>
              <span className="text-[10px] text-purple-700/70 font-medium">desfechos</span>
            </div>
          </div>
          <div className="w-7 h-7 rounded-lg bg-purple-100/80 flex items-center justify-center shrink-0">
            <UserCheck className="w-3.5 h-3.5 text-purple-700" />
          </div>
        </button>

        {/* Empresas Vinculadas */}
        <div className="p-2.5 bg-white rounded-xl border border-soft shadow-2xs flex items-center justify-between gap-1.5">
          <div className="min-w-0">
            <span className="text-[10px] font-semibold text-forest/70 uppercase tracking-wider block truncate">
              Empresas Parceiras
            </span>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="text-base sm:text-lg font-bold text-forest leading-tight block tabular-nums">
                {
                  new Set([
                    ...fichasFiltradas.map((f) => f.empresaNome).filter(Boolean),
                    ...(!isProfissional
                      ? triagensIniciaisComStatus.map((t) => t.empresaNome).filter(Boolean)
                      : []),
                  ]).size
                }
              </span>
              <span className="text-[10px] text-forest/60 font-medium">vinculadas</span>
            </div>
          </div>
          <div className="w-7 h-7 rounded-lg bg-forest/10 flex items-center justify-center shrink-0">
            <Building2 className="w-3.5 h-3.5 text-forest/70" />
          </div>
        </div>
      </div>

      {/* FILTROS E BUSCA (Compacto e Intuitivo para Mobile) */}
      <div className="bg-white rounded-2xl p-2.5 sm:p-4 border border-soft shadow-xs flex flex-col md:flex-row items-center gap-2 sm:gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-3.5 h-3.5 text-forest/40 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={
              isProfissional
                ? "Buscar por colaborador, dependente ou queixa..."
                : "Buscar por colaborador, empresa, profissional ou queixa..."
            }
            className="w-full pl-8 pr-4 py-1.5 sm:py-2 bg-warm/30 hover:bg-warm/50 focus:bg-white rounded-xl text-[11px] sm:text-xs text-forest border border-soft focus:border-forest/40 outline-none transition-all placeholder:text-forest/40"
          />
          {busca && (
            <button
              onClick={() => setBusca("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-forest/40 hover:text-forest text-xs cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Seletor de Ordenação (A-Z, Antigos, Recentes) */}
        <div className="flex items-center gap-1 bg-warm/60 p-0.5 rounded-xl border border-soft text-xs shrink-0">
          <button
            type="button"
            onClick={() => setSortOrder("alfabetica")}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              sortOrder === "alfabetica" ? "bg-forest text-white shadow-2xs" : "text-forest/70 hover:text-forest"
            }`}
            title="Ordenar por Ordem Alfabética (A-Z)"
          >
            A-Z
          </button>
          <button
            type="button"
            onClick={() => setSortOrder("fifo")}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              sortOrder === "fifo" ? "bg-forest text-white shadow-2xs" : "text-forest/70 hover:text-forest"
            }`}
            title="Ordem de entrada (mais antigos primeiro)"
          >
            Antigos
          </button>
          <button
            type="button"
            onClick={() => setSortOrder("recent")}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              sortOrder === "recent" ? "bg-forest text-white shadow-2xs" : "text-forest/70 hover:text-forest"
            }`}
            title="Mais recentes primeiro"
          >
            Recentes
          </button>
        </div>

        {/* Filtros de Empresa e Profissional (Ocultados para profissionais, visíveis apenas para gestão/triagem) */}
        {!isProfissional && (
          <div className="flex items-center gap-1.5 w-full md:w-auto overflow-x-auto no-scrollbar shrink-0">
            <span className="text-[10px] sm:text-[11px] font-bold text-forest/50 flex items-center gap-1 shrink-0">
              <Filter className="w-3 h-3" /> Filtrar:
            </span>

            {/* Filtro Empresa */}
            <div className="flex items-center gap-1 bg-warm/40 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg border border-soft text-[10px] sm:text-xs text-forest/80 shrink-0">
              <Building2 className="w-3 h-3 text-forest/50 shrink-0" />
              <select
                value={filtroEmpresa}
                onChange={(e) => setFiltroEmpresa(e.target.value)}
                className="bg-transparent text-[10px] sm:text-xs text-forest font-semibold outline-none cursor-pointer max-w-[130px] sm:max-w-none truncate"
              >
                <option value="todas">Todas Empresas</option>
                {empresasList.map((emp) => (
                  <option key={emp} value={emp}>
                    {emp}
                  </option>
                ))}
              </select>
            </div>

            {/* Filtro Profissional */}
            <div className="flex items-center gap-1 bg-warm/40 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg border border-soft text-[10px] sm:text-xs text-forest/80 shrink-0">
              <User className="w-3 h-3 text-forest/50 shrink-0" />
              <select
                value={filtroProfissional}
                onChange={(e) => setFiltroProfissional(e.target.value)}
                className="bg-transparent text-[10px] sm:text-xs text-forest font-semibold outline-none cursor-pointer max-w-[130px] sm:max-w-none truncate"
              >
                <option value="todos">Todos Profissionais</option>
                {profissionaisList.map((pro) => (
                  <option key={pro} value={pro}>
                    {pro}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Filtro de Perfil de Faturamento PF/PJ + Indicador para o profissional */}
        {isProfissional && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={filtroPerfilFaturamento}
              onChange={(e) => setFiltroPerfilFaturamento(e.target.value)}
              className="px-2.5 py-1.5 bg-warm/50 border border-soft rounded-xl text-[11px] sm:text-xs font-semibold text-forest focus:outline-none focus:border-emerald-600 cursor-pointer max-w-[230px]"
              title="Filtrar por Perfil de Faturamento (PF / PJ)"
            >
              <option value="todos">Todos os Perfis (PF + PJ)</option>
              <option value="PF">Somente Pessoa Física (PF)</option>
              <option value="PJ">Somente Pessoa Jurídica (PJ)</option>
              {perfisProfissional.map((p) => (
                <option key={p.id} value={p.id}>
                  {formatPerfilSelectOption(p)}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Botões rápidos: Expandir Todos / Recolher Todos */}
        <div className={`flex items-center gap-1 shrink-0 ${!isProfissional ? "border-l border-soft pl-1.5" : ""}`}>
          <button
            type="button"
            onClick={() => {
              const map: Record<string, boolean> = {};
              fichasFiltradas.forEach((f) => {
                map[f.id] = true;
              });
              setExpandedFichas(map);
            }}
            className="px-2 py-1 bg-warm/60 hover:bg-warm text-forest/70 hover:text-forest rounded-lg text-[10px] sm:text-[11px] font-semibold transition-all border border-soft/60 flex items-center gap-1 cursor-pointer"
            title="Expandir todos os cards visíveis"
          >
            <ChevronDown className="w-3 h-3 text-emerald-600" />
            <span className="hidden sm:inline">Expandir Todos</span>
            <span className="sm:hidden">Expandir</span>
          </button>
          <button
            type="button"
            onClick={() => setExpandedFichas({})}
            className="px-2 py-1 bg-warm/60 hover:bg-warm text-forest/70 hover:text-forest rounded-lg text-[10px] sm:text-[11px] font-semibold transition-all border border-soft/60 flex items-center gap-1 cursor-pointer"
            title="Recolher todos os cards"
          >
            <ChevronUp className="w-3 h-3 text-forest/50" />
            <span className="hidden sm:inline">Recolher Todos</span>
            <span className="sm:hidden">Recolher</span>
          </button>
        </div>
      </div>

      {/* PAINEL DA SUBABA SELECIONADA (LARGURA TOTAL) */}
      {loading ? (
        <div className="py-20 text-center space-y-3">
          <RefreshCw className="w-7 h-7 text-emerald-600 animate-spin mx-auto" />
          <p className="text-xs text-forest/60 font-medium">Carregando fichas corporativas...</p>
        </div>
      ) : modoKanban === "solicitacoes" ? (
        <div className="w-full bg-warm/40 rounded-3xl p-4 sm:p-6 border border-soft space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-soft">
            <div>
              <h3 className="font-bold font-serif text-forest text-base sm:text-lg">
                Solicitação de Serviço
              </h3>
              <p className="text-xs text-forest/65 mt-0.5">
                Colaboradores que acionaram o profissional via WhatsApp. Aguardando aceite para formalização do atendimento.
              </p>
            </div>
            <span className="self-start sm:self-center text-xs font-bold text-amber-900 bg-amber-100/80 px-3 py-1 rounded-lg tabular-nums shrink-0">
              {solicitacoes.length} {solicitacoes.length === 1 ? "solicitação" : "solicitações"}
            </span>
          </div>

          {solicitacoes.length === 0 ? (
            <div className="py-12 text-center bg-white/70 rounded-2xl border border-dashed border-soft/80 p-6">
              <CheckCircle2 className="w-6 h-6 text-forest/30 mx-auto mb-2" />
              <p className="text-xs sm:text-sm font-semibold text-forest/70">
                Nenhuma solicitação de serviço pendente no momento.
              </p>
              <p className="text-[11px] text-forest/50 mt-1">
                Novos acionamentos corporativos aparecerão aqui para o seu aceite.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {solicitacoes.map((ficha, idx) => {
                const pRes = isProfissional ? resolverPerfilFicha(ficha) : null;
                return (
                  <CardFichaCorporativa
                    key={ficha.id}
                    ficha={ficha}
                    index={idx}
                    currentRole={currentRole}
                    perfilResumoLabel={
                      pRes ? `${pRes.via} · ${formatPerfilCurtoLabel(pRes)}` : undefined
                    }
                    isExpanded={!!expandedFichas[ficha.id]}
                    onToggleExpand={() => toggleExpandFicha(ficha.id)}
                    onVerDetalhes={() => setFichaDetalhes(ficha)}
                    onAceitar={() => handleAceitarFicha(ficha)}
                    onWhatsApp={() => handleAbrirWhatsApp(ficha)}
                    saving={savingAction}
                  />
                );
              })}
            </div>
          )}
        </div>
      ) : modoKanban === "atendimento" ? (
        <div className="w-full bg-warm/40 rounded-3xl p-3.5 sm:p-5 border border-soft space-y-3">
          <div className="flex items-center justify-end">
            <span className="text-[11px] font-bold text-emerald-900 bg-emerald-100/80 px-2.5 py-0.5 rounded-lg tabular-nums shrink-0">
              {pacientesAtivos.length} {pacientesAtivos.length === 1 ? "paciente ativo" : "pacientes ativos"}
            </span>
          </div>

          {pacientesAtivos.length === 0 ? (
            <div className="py-12 text-center bg-white/70 rounded-2xl border border-dashed border-soft/80 p-6 space-y-2">
              <User className="w-6 h-6 text-forest/30 mx-auto" />
              <p className="text-xs sm:text-sm font-semibold text-forest/70">
                Nenhum paciente corporativo em atendimento nesta filtragem.
              </p>
              {solicitacoes.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectModoKanban("solicitacoes")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 mt-1 rounded-xl bg-amber-100 hover:bg-amber-200/80 text-amber-900 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Ver {solicitacoes.length} solicitação(ões) aguardando aceite</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {pacientesAtivos.map((ficha, idx) => {
                const pRes = isProfissional ? resolverPerfilFicha(ficha) : null;
                return (
                  <CardFichaCorporativa
                    key={ficha.id}
                    ficha={ficha}
                    index={idx}
                    currentRole={currentRole}
                    perfilResumoLabel={
                      pRes ? `${pRes.via} · ${formatPerfilCurtoLabel(pRes)}` : undefined
                    }
                    isExpanded={!!expandedFichas[ficha.id]}
                    onToggleExpand={() => toggleExpandFicha(ficha.id)}
                    onVerDetalhes={() => setFichaDetalhes(ficha)}
                    onAlta={() =>
                      setModalDesfecho({ isOpen: true, ficha, tipo: "alta", motivo: "" })
                    }
                    onInterrupcao={() =>
                      setModalDesfecho({ isOpen: true, ficha, tipo: "interrupcao", motivo: "" })
                    }
                    onWhatsApp={() => handleAbrirWhatsApp(ficha)}
                    onAgendarSessao={
                      onNavigateToAgenda
                        ? () => onNavigateToAgenda(ficha.id)
                        : undefined
                    }
                    saving={savingAction}
                  />
                );
              })}
            </div>
          )}
        </div>
      ) : modoKanban === "triagens" && !isProfissional ? (
        <div className="w-full bg-warm/40 rounded-3xl p-4 sm:p-6 border border-soft space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-soft">
            <div>
              <h3 className="font-bold font-serif text-forest text-base sm:text-lg flex items-center gap-2">
                <span>Triagens & Acessos Corporativos</span>
                <span className="text-[10px] font-bold uppercase tracking-wider bg-sky-100 text-sky-900 px-2 py-0.5 rounded-full border border-sky-200">
                  Exclusivo Gestão / Triagem
                </span>
              </h3>
              <p className="text-xs text-forest/65 mt-0.5">
                Colaboradores que validaram o convênio e concluíram a triagem de motivação (NR-1). Acompanhe quem ainda está na vitrine sem escolher profissional.
              </p>
            </div>

            <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-soft text-xs shrink-0 self-start sm:self-center">
              <button
                type="button"
                onClick={() => setFiltroTriagemModo("pendentes")}
                className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  filtroTriagemModo === "pendentes"
                    ? "bg-sky-700 text-white shadow-2xs"
                    : "text-forest/70 hover:text-forest"
                }`}
              >
                Pendentes na Vitrine ({triagensPendentes.length})
              </button>
              <button
                type="button"
                onClick={() => setFiltroTriagemModo("todos")}
                className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  filtroTriagemModo === "todos"
                    ? "bg-forest text-white shadow-2xs"
                    : "text-forest/70 hover:text-forest"
                }`}
              >
                Todos os Acessos ({triagensIniciaisComStatus.length})
              </button>
            </div>
          </div>

          <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-2xl flex items-center gap-2 text-[11px] text-emerald-950">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              <strong>Sigilo preservado perante o RH:</strong> o Portal da Empresa recebe apenas métricas agregadas e anônimas. Os dados individuais abaixo são visíveis somente para acolhimento pela equipe AcolheMente.
            </span>
          </div>

          {triagensExibidas.length === 0 ? (
            <div className="py-12 text-center bg-white/70 rounded-2xl border border-dashed border-soft/80 p-6">
              <Compass className="w-6 h-6 text-forest/30 mx-auto mb-2" />
              <p className="text-xs sm:text-sm font-semibold text-forest/70">
                {filtroTriagemModo === "pendentes"
                  ? "Nenhuma triagem pendente de escolha na vitrine."
                  : "Nenhum acesso de triagem registrado nesta filtragem."}
              </p>
              <p className="text-[11px] text-forest/50 mt-1">
                Quando colaboradores responderem ao questionário corporativo antes de acionar um terapeuta, aparecerão aqui.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {triagensExibidas.map((acesso, idx) => {
                const status = acesso._statusTriagem;
                const badgeConfig =
                  status === "convertida"
                    ? {
                        label: "Solicitação Enviada",
                        cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
                      }
                    : status === "contatado"
                      ? {
                          label: "Contatado pela Triagem",
                          cls: "bg-blue-50 text-blue-800 border-blue-200",
                        }
                      : status === "arquivado"
                        ? {
                            label: "Arquivado",
                            cls: "bg-gray-100 text-gray-700 border-gray-200",
                          }
                        : {
                            label: "Aguardando Escolha na Vitrine",
                            cls: "bg-amber-50 text-amber-800 border-amber-200",
                          };

                const servicoLabel =
                  DEFAULT_SERVICOS_CORPORATIVOS.find(
                    (s) => s.servicoId === acesso.servicoPreselecionado
                  )?.nome ||
                  acesso.servicoNome ||
                  "Psicoterapia";

                const createdMillis = getTimestampMillis(acesso.createdAt);
                const dataHoraLabel =
                  createdMillis > 0
                    ? new Date(createdMillis).toLocaleString("pt-BR", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "Data não registrada";

                const phoneDigits = (acesso.colaboradorWhatsapp || "").replace(/\D/g, "");
                const localPhone =
                  phoneDigits.startsWith("55") && phoneDigits.length >= 12
                    ? phoneDigits.slice(2)
                    : phoneDigits;
                const phoneFormatted =
                  localPhone.length === 11
                    ? `(${localPhone.slice(0, 2)}) ${localPhone.slice(2, 7)}-${localPhone.slice(7)}`
                    : localPhone.length === 10
                      ? `(${localPhone.slice(0, 2)}) ${localPhone.slice(2, 6)}-${localPhone.slice(6)}`
                      : acesso.colaboradorWhatsapp || "";

                return (
                  <div
                    key={acesso.id}
                    className="bg-white rounded-2xl border border-soft shadow-2xs p-3.5 sm:p-4 space-y-2.5"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-[11px] font-mono tabular-nums font-bold text-forest/60 bg-warm px-1.5 py-0.5 rounded-md border border-soft shrink-0">
                          #{idx + 1}
                        </span>
                        <h4 className="font-bold text-xs sm:text-sm text-forest truncate">
                          {acesso.colaboradorNome || "Colaborador"}
                        </h4>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 whitespace-nowrap ${badgeConfig.cls}`}
                        >
                          {badgeConfig.label}
                        </span>
                        {acesso.tipoBeneficiario === "dependente" && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-warm text-forest/75 border border-soft shrink-0">
                            Dependente{acesso.dependenteInfo ? `: ${acesso.dependenteInfo}` : ""}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {acesso.colaboradorWhatsapp && (
                          <button
                            type="button"
                            onClick={() => handleWhatsAppAcesso(acesso)}
                            className="px-2.5 py-1.5 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 rounded-xl text-xs font-semibold flex items-center gap-1.5 border border-emerald-200 transition-colors cursor-pointer"
                            title="Oferecer apoio pelo WhatsApp"
                          >
                            <MessageCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>WhatsApp</span>
                          </button>
                        )}

                        {status === "aguardando" && (
                          <button
                            type="button"
                            disabled={savingAction}
                            onClick={() => handleAtualizarStatusAcesso(acesso, "contatado")}
                            className="px-2.5 py-1.5 bg-blue-50 text-blue-800 hover:bg-blue-100 rounded-xl text-xs font-semibold flex items-center gap-1 border border-blue-200 transition-colors cursor-pointer disabled:opacity-50"
                            title="Marcar que a triagem já entrou em contato"
                          >
                            <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>Marcar Contatado</span>
                          </button>
                        )}

                        {status !== "convertida" && status !== "arquivado" && (
                          <button
                            type="button"
                            disabled={savingAction}
                            onClick={() => handleAtualizarStatusAcesso(acesso, "arquivado")}
                            className="px-2.5 py-1.5 bg-warm/60 text-forest/70 hover:text-forest hover:bg-warm rounded-xl text-xs font-semibold flex items-center gap-1 border border-soft transition-colors cursor-pointer disabled:opacity-50"
                            title="Arquivar este registro de visita"
                          >
                            <Archive className="w-3.5 h-3.5 shrink-0" />
                            <span>Arquivar</span>
                          </button>
                        )}

                        {status === "arquivado" && (
                          <button
                            type="button"
                            disabled={savingAction}
                            onClick={() => handleAtualizarStatusAcesso(acesso, "")}
                            className="px-2.5 py-1.5 bg-warm/60 text-forest/80 hover:text-forest hover:bg-warm rounded-xl text-xs font-semibold flex items-center gap-1 border border-soft transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                            <span>Reabrir</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-2 border-t border-soft/60 text-[11px] sm:text-xs text-forest/75">
                      <span className="font-semibold text-forest">
                        {acesso.empresaNome || "Empresa Parceira"}
                      </span>
                      {acesso.cargoNome && (
                        <span className="before:content-['•'] before:mr-2.5 before:text-forest/30">
                          {acesso.cargoNome}
                        </span>
                      )}
                      {phoneFormatted && (
                        <span className="font-mono tabular-nums before:content-['•'] before:mr-2.5 before:text-forest/30">
                          {phoneFormatted}
                        </span>
                      )}
                      <span className="before:content-['•'] before:mr-2.5 before:text-forest/30">
                        Serviço: {servicoLabel}
                      </span>
                      <span className="before:content-['•'] before:mr-2.5 before:text-forest/30 text-forest/60">
                        {dataHoraLabel}
                      </span>
                    </div>

                    <div className="p-2.5 bg-warm/30 rounded-xl border border-soft/70 space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            acesso.tipoOrigemDemanda === "trabalho"
                              ? "bg-amber-50 text-amber-900 border-amber-200"
                              : "bg-emerald-50 text-emerald-900 border-emerald-200"
                          }`}
                        >
                          {acesso.tipoOrigemDemanda === "trabalho"
                            ? "Questões do Trabalho (NR-1)"
                            : "Questões Pessoais"}
                        </span>
                        {acesso.temaPrincipal && (
                          <span className="font-semibold text-forest">
                            {acesso.temaPrincipal}
                          </span>
                        )}
                      </div>

                      {Array.isArray(acesso.temas) && acesso.temas.length > 1 && (
                        <div className="flex flex-wrap gap-1">
                          {acesso.temas.map((tema, tIdx) => (
                            <span
                              key={tIdx}
                              className="px-2 py-0.5 bg-white border border-soft rounded-md text-[10px] text-forest/80"
                            >
                              {tema}
                            </span>
                          ))}
                        </div>
                      )}

                      {acesso.outrasDemandasTexto && (
                        <p className="text-[11px] text-forest/80 italic">
                          Relato adicional: "{acesso.outrasDemandasTexto}"
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="w-full space-y-5">
          {/* SEÇÃO ALTAS CLÍNICAS */}
          <div className="w-full bg-warm/40 rounded-3xl p-4 sm:p-6 border border-soft space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-soft">
              <div>
                <h3 className="font-bold font-serif text-forest text-base sm:text-lg">
                  Altas Clínicas Concluídas
                </h3>
                <p className="text-xs text-forest/65 mt-0.5">
                  Pacientes corporativos que completaram o processo terapêutico e obtiveram alta clínica estruturada.
                </p>
              </div>
              <span className="self-start sm:self-center px-3 py-1 rounded-lg text-xs font-bold bg-blue-100 text-blue-900 tabular-nums shrink-0">
                {altas.length} {altas.length === 1 ? "alta" : "altas"}
              </span>
            </div>

            {altas.length === 0 ? (
              <div className="py-10 text-center bg-white/70 rounded-2xl border border-dashed border-soft/80 p-4">
                <CheckCircle2 className="w-6 h-6 text-forest/30 mx-auto mb-1.5" />
                <p className="text-xs font-medium text-forest/60">Nenhuma alta clínica registrada nesta filtragem.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {altas.map((ficha, idx) => {
                  const pRes = isProfissional ? resolverPerfilFicha(ficha) : null;
                  return (
                    <CardFichaCorporativa
                      key={ficha.id}
                      ficha={ficha}
                      index={idx}
                      currentRole={currentRole}
                      perfilResumoLabel={
                        pRes ? `${pRes.via} · ${formatPerfilCurtoLabel(pRes)}` : undefined
                      }
                      isExpanded={!!expandedFichas[ficha.id]}
                      onToggleExpand={() => toggleExpandFicha(ficha.id)}
                      onVerDetalhes={() => setFichaDetalhes(ficha)}
                      onReativar={() => handleReativarPaciente(ficha)}
                      onWhatsApp={() => handleAbrirWhatsApp(ficha)}
                      saving={savingAction}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* SEÇÃO INTERRUPÇÕES */}
          <div className="w-full bg-warm/40 rounded-3xl p-4 sm:p-6 border border-soft space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-soft">
              <div>
                <h3 className="font-bold font-serif text-forest text-base sm:text-lg">
                  Interrupções de Atendimento
                </h3>
                <p className="text-xs text-forest/65 mt-0.5">
                  Atendimentos descontinuados antes da alta (ex.: desligamento da empresa, pausa prolongada ou incompatibilidade de horários).
                </p>
              </div>
              <span className="self-start sm:self-center px-3 py-1 rounded-lg text-xs font-bold bg-rose-100 text-rose-900 tabular-nums shrink-0">
                {interrupcoes.length} {interrupcoes.length === 1 ? "interrupção" : "interrupções"}
              </span>
            </div>

            {interrupcoes.length === 0 ? (
              <div className="py-10 text-center bg-white/70 rounded-2xl border border-dashed border-soft/80 p-4">
                <UserX className="w-6 h-6 text-forest/30 mx-auto mb-1.5" />
                <p className="text-xs font-medium text-forest/60">Nenhuma interrupção registrada nesta filtragem.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {interrupcoes.map((ficha, idx) => {
                  const pRes = isProfissional ? resolverPerfilFicha(ficha) : null;
                  return (
                    <CardFichaCorporativa
                      key={ficha.id}
                      ficha={ficha}
                      index={idx}
                      currentRole={currentRole}
                      perfilResumoLabel={
                        pRes ? `${pRes.via} · ${formatPerfilCurtoLabel(pRes)}` : undefined
                      }
                      isExpanded={!!expandedFichas[ficha.id]}
                      onToggleExpand={() => toggleExpandFicha(ficha.id)}
                      onVerDetalhes={() => setFichaDetalhes(ficha)}
                      onReativar={() => handleReativarPaciente(ficha)}
                      onWhatsApp={() => handleAbrirWhatsApp(ficha)}
                      saving={savingAction}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL FICHA DE BORDO UNIFICADA (MODO CORPORATIVO) */}
      {fichaDetalhes && (
        <FichaPacienteExternoModal
          paciente={fichaDetalhes}
          modoFicha="corporativo"
          collectionName="triagem_corporativa"
          currentRole={currentRole}
          profile={currentUserProfile}
          onUpdateProfileLocal={onUpdateProfileLocal}
          onClose={() => setFichaDetalhes(null)}
          onUpdatePaciente={(updatedFicha) => {
            setFichas((prev) =>
              prev.map((f) => (f.id === updatedFicha.id ? { ...f, ...updatedFicha } : f))
            );
            setFichaDetalhes((prev) =>
              prev && prev.id === updatedFicha.id ? { ...prev, ...updatedFicha } : prev
            );
          }}
          showToast={(msg) => showToast(msg)}
          onNavigateToAgenda={onNavigateToAgenda}
        />
      )}

      {/* MODAL REGISTRAR ALTA / INTERRUPÇÃO */}
      {modalDesfecho.isOpen && modalDesfecho.ficha && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-forest/70 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-soft space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-soft">
              <div className="flex items-center gap-2">
                {modalDesfecho.tipo === "alta" ? (
                  <CheckCircle2 className="w-5 h-5 text-blue-600" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-rose-600" />
                )}
                <h3 className="font-bold font-serif text-forest text-base sm:text-lg">
                  {modalDesfecho.tipo === "alta"
                    ? "Registrar Alta Clínica"
                    : "Registrar Interrupção de Atendimento"}
                </h3>
              </div>
              <button
                onClick={() => setModalDesfecho({ isOpen: false, ficha: null, tipo: "alta", motivo: "" })}
                className="text-forest/40 hover:text-forest p-1 rounded-full cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-forest/70 leading-relaxed">
              Você está registrando o desfecho do acolhimento corporativo de{" "}
              <strong>
                {modalDesfecho.ficha.nomeCivil ||
                  modalDesfecho.ficha.pacienteNomeCompleto ||
                  modalDesfecho.ficha.colaboradorNome}
              </strong>{" "}
              ({currentRole === "profissional" ? "Convênio Corporativo" : modalDesfecho.ficha.empresaNome}).
            </p>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-forest block">
                {modalDesfecho.tipo === "alta"
                  ? "Observações / Motivo da Alta Clínica:"
                  : "Motivo da Interrupção do Atendimento:"}
              </label>
              <textarea
                value={modalDesfecho.motivo}
                onChange={(e) => setModalDesfecho((prev) => ({ ...prev, motivo: e.target.value }))}
                placeholder={
                  modalDesfecho.tipo === "alta"
                    ? "Descreva a conclusão dos objetivos terapêuticos e orientações finais..."
                    : "Ex: colaborador mudou de turno, solicitou pausa, desligamento da empresa, etc."
                }
                rows={3}
                className="w-full p-3 bg-warm/30 rounded-xl text-xs text-forest border border-soft focus:border-forest/40 outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalDesfecho({ isOpen: false, ficha: null, tipo: "alta", motivo: "" })}
                className="px-4 py-2 text-xs font-semibold text-forest/70 hover:text-forest rounded-xl"
              >
                Cancelar
              </button>

              <button
                type="button"
                disabled={savingAction}
                onClick={handleConfirmarDesfecho}
                className={`px-5 py-2.5 text-xs font-bold rounded-xl text-white shadow-xs cursor-pointer ${
                  modalDesfecho.tipo === "alta"
                    ? "bg-blue-600 hover:bg-blue-700"
                    : "bg-rose-600 hover:bg-rose-700"
                } disabled:opacity-50`}
              >
                {savingAction ? "Salvando..." : "Confirmar e Mover no Kanban"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// SUBCOMPONENTE: CARD DO KANBAN CORPORATIVO
// ==========================================
interface CardFichaProps {
  ficha: FichaBordoCorporativa;
  index?: number;
  currentRole?: "master" | "triagem" | "profissional";
  perfilResumoLabel?: string;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onVerDetalhes: () => void;
  onAceitar?: () => void;
  onAlta?: () => void;
  onInterrupcao?: () => void;
  onReativar?: () => void;
  onWhatsApp: () => void;
  onAgendarSessao?: () => void;
  saving?: boolean;
}

const CardFichaCorporativa: React.FC<CardFichaProps> = ({
  ficha,
  index,
  currentRole,
  perfilResumoLabel,
  isExpanded = false,
  onToggleExpand,
  onVerDetalhes,
  onAceitar,
  onAlta,
  onInterrupcao,
  onReativar,
  onWhatsApp,
  onAgendarSessao,
  saving,
}) => {
  const isProfissional = currentRole === "profissional";

  const nomeExibicao =
    ficha.pacienteNomeCompleto?.trim() ||
    ficha.colaboradorNome?.trim() ||
    ficha.dadosContrato?.pacienteNome?.trim() ||
    ficha.dadosContrato?.nome?.trim() ||
    (ficha as any).nome?.trim() ||
    "Paciente Corporativo";

  const telefoneExibicao =
    ficha.pacienteTelefone ||
    ficha.colaboradorWhatsapp ||
    (ficha as any).colaboradorTelefone ||
    (ficha as any).telefone ||
    "";

  const formatPhone = (raw: string) => {
    const digits = raw.replace(/\D/g, "");
    const local = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
    if (local.length === 11) {
      return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
    }
    if (local.length === 10) {
      return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
    }
    return raw;
  };

  const telefoneFormatado = telefoneExibicao ? formatPhone(telefoneExibicao) : "";

  const statusLabel =
    ficha.status === "paciente"
      ? "Em Atendimento"
      : ficha.status === "solicitacao_servico"
        ? "Solicitação"
        : ficha.status === "alta"
          ? "Alta Clínica"
          : "Interrompido";

  const statusBadgeClass =
    ficha.status === "paciente"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
      : ficha.status === "solicitacao_servico"
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : ficha.status === "alta"
          ? "bg-blue-50 text-blue-800 border-blue-200"
          : "bg-rose-50 text-rose-800 border-rose-200";

  const frequenciaCurta = ficha.frequenciaRecomendada
    ? ficha.frequenciaRecomendada.split("(")[0].trim()
    : "Semanal";

  return (
    <div className="bg-white rounded-2xl border border-soft shadow-2xs hover:border-forest/30 transition-all overflow-hidden">
      {/* Layout em 2 Linhas sem Sobreposição */}
      <div
        onClick={onToggleExpand}
        className="px-3.5 sm:px-4 py-3 flex flex-col gap-2.5 cursor-pointer hover:bg-warm/25 transition-colors select-none"
      >
        {/* LINHA 1: Identificação + Selo de Status (esquerda) e Ações Rápidas (direita) */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5">
          <div className="w-full sm:w-auto sm:min-w-[260px] sm:flex-1 flex items-center gap-2 overflow-hidden">
            {typeof index === "number" && (
              <span className="text-[11px] font-mono tabular-nums font-bold text-forest/60 bg-warm px-1.5 py-0.5 rounded-md border border-soft shrink-0">
                #{index + 1}
              </span>
            )}

            <h4
              className="font-bold text-xs sm:text-sm text-forest truncate min-w-0 flex-1 sm:flex-initial"
              title={nomeExibicao}
            >
              {nomeExibicao}
            </h4>

            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 whitespace-nowrap ${statusBadgeClass}`}
            >
              {statusLabel}
            </span>

            {ficha.beneficiarioTipo === "dependente" && (
              <span className="hidden lg:inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-warm text-forest/75 border border-soft shrink-0 max-w-[180px] truncate">
                Dependente{ficha.dependenteInfo ? `: ${ficha.dependenteInfo}` : ""}
              </span>
            )}
          </div>

          <div
            className="w-full sm:w-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 shrink-0 sm:ml-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {ficha.status === "solicitacao_servico" && onAceitar && (
              <button
                type="button"
                disabled={saving}
                onClick={onAceitar}
                className="px-2.5 sm:px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="Aceitar Solicitação de Serviço"
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Aceitar Ficha</span>
              </button>
            )}

            {telefoneExibicao && (
              <button
                type="button"
                onClick={onWhatsApp}
                className="px-2.5 py-1.5 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 rounded-xl text-xs font-semibold flex items-center gap-1.5 border border-emerald-200 transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                title="Conversar no WhatsApp"
              >
                <MessageCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>WhatsApp</span>
              </button>
            )}

            {ficha.status === "paciente" && onAgendarSessao && (
              <button
                type="button"
                onClick={onAgendarSessao}
                className="px-2.5 sm:px-3 py-1.5 bg-sun-dark text-forest font-semibold text-xs rounded-xl hover:bg-forest hover:text-white transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs group whitespace-nowrap"
                title="Agendar Sessão na Agenda Clínica"
              >
                <Calendar className="w-3.5 h-3.5 text-forest group-hover:text-white transition-colors shrink-0" />
                <span>Agendar</span>
              </button>
            )}

            <button
              type="button"
              onClick={onVerDetalhes}
              className="px-2.5 sm:px-3 py-1.5 bg-forest text-white font-semibold text-xs rounded-xl hover:bg-forest/90 transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
              title="Abrir Ficha de Bordo"
            >
              <FileText className="w-3.5 h-3.5 text-sun shrink-0" />
              <span className="hidden sm:inline">Ficha de Bordo</span>
              <span className="sm:hidden">Ficha</span>
            </button>

            {onToggleExpand && (
              <button
                type="button"
                onClick={onToggleExpand}
                className="p-1.5 text-forest/60 hover:text-forest hover:bg-warm rounded-lg transition-colors cursor-pointer shrink-0"
                title={isExpanded ? "Recolher detalhes" : "Expandir detalhes"}
              >
                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>

        {/* LINHA 2: Metadados Alinhados (Vínculo, Serviço, Telefone & Condição Clínica) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 pt-2 border-t border-soft/60 text-[11px] sm:text-xs text-forest/70">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <span className="font-semibold text-forest/85">
              {isProfissional ? "Convênio Corporativo" : ficha.empresaNome || "Corporativo"}
            </span>

            {!isProfissional && ficha.cargoNome && (
              <span className="text-forest/70 before:content-['•'] before:mr-2.5 before:text-forest/30">
                {ficha.cargoNome}
              </span>
            )}

            {ficha.servicoNome && (
              <span className="text-forest/70 truncate max-w-[230px] before:content-['•'] before:mr-2.5 before:text-forest/30">
                {ficha.servicoNome}
              </span>
            )}

            {telefoneFormatado && (
              <span className="font-mono tabular-nums text-forest/70 whitespace-nowrap before:content-['•'] before:mr-2.5 before:text-forest/30">
                {telefoneFormatado}
              </span>
            )}

            {!isProfissional && ficha.profissionalNome && (
              <span className="text-forest/70 before:content-['•'] before:mr-2.5 before:text-forest/30">
                Prof.: {ficha.profissionalNome}
              </span>
            )}

            {perfilResumoLabel && (
              <span className="text-forest/75 font-medium truncate max-w-[220px] before:content-['•'] before:mr-2.5 before:text-forest/30">
                {perfilResumoLabel}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center sm:justify-end gap-x-2.5 gap-y-1 shrink-0 text-[11px] sm:text-xs">
            {ficha.contratoAssinado ? (
              <span className="text-emerald-700 font-semibold whitespace-nowrap">
                Contrato assinado
              </span>
            ) : ficha.contratoText ? (
              <span className="text-amber-700 font-semibold whitespace-nowrap">
                Contrato pendente
              </span>
            ) : null}

            <span
              className={`text-forest/65 whitespace-nowrap ${
                ficha.contratoAssinado || ficha.contratoText
                  ? "before:content-['•'] before:mr-2.5 before:text-forest/30"
                  : ""
              }`}
            >
              {frequenciaCurta}
            </span>

            {ficha.valorSessao ? (
              <span className="font-bold text-emerald-800 tabular-nums whitespace-nowrap before:content-['•'] before:mr-2.5 before:text-forest/30">
                R$ {ficha.valorSessao}/sessão
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Painel Expandido de Detalhes e Desfechos */}
      {isExpanded && (
        <div
          className="px-4 py-3 bg-warm/25 border-t border-soft/80 flex flex-col gap-2.5 text-xs animate-in fade-in duration-150"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-forest/85">
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold text-forest/55">
                {isProfissional ? "Modalidade" : "Empresa / Convênio"}
              </span>
              <span className="font-medium">
                {isProfissional ? "Convênio Corporativo Ativo" : ficha.empresaNome || "Corporativo"}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold text-forest/55">
                {isProfissional ? "Serviço / Turno" : "Cargo / Área"}
              </span>
              <span className="font-medium">
                {isProfissional
                  ? `${ficha.servicoNome || "Psicoterapia"}${ficha.turnoPreferencia ? ` · ${ficha.turnoPreferencia}` : ""}`
                  : ficha.cargoNome || "Não informado"}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold text-forest/55">Condição / Valor</span>
              <span className="font-medium tabular-nums">
                R$ {ficha.valorSessao},00/sessão ({ficha.frequenciaRecomendada || "Semanal"})
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold text-forest/55">Profissional Responsável</span>
              <span className="font-medium">{ficha.profissionalNome || "Não atribuído"}</span>
            </div>
          </div>

          {ficha.queixa && (
            <div className="pt-2 border-t border-soft/50 flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-forest/55">Queixa / Motivo:</span>
              <p className="p-2.5 bg-white rounded-lg border border-soft/80 text-forest/80 leading-relaxed text-xs">
                {ficha.queixa}
              </p>
            </div>
          )}

          <div className="pt-2 border-t border-soft/50 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              {ficha.status === "solicitacao_servico" && onAceitar && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={onAceitar}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all shadow-2xs flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Aceitar Ficha</span>
                </button>
              )}

              {ficha.status === "paciente" && (
                <>
                  {onAlta && (
                    <button
                      type="button"
                      onClick={onAlta}
                      className="px-3 py-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-all cursor-pointer border border-blue-200"
                    >
                      Registrar Alta
                    </button>
                  )}
                  {onInterrupcao && (
                    <button
                      type="button"
                      onClick={onInterrupcao}
                      className="px-3 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-all cursor-pointer border border-rose-200"
                    >
                      Interromper Atendimento
                    </button>
                  )}
                </>
              )}

              {(ficha.status === "alta" || ficha.status === "interrupcao") && onReativar && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={onReativar}
                  className="px-3 py-1.5 bg-forest text-white rounded-lg text-xs font-semibold hover:bg-forest/90 transition-all cursor-pointer disabled:opacity-50 flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reativar Paciente</span>
                </button>
              )}
            </div>

            <span className="text-[11px] text-forest/50">
              Clique em "Ficha de Bordo" para prontuário, contrato e histórico completo.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
