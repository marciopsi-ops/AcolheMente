import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  Send,
  MessageSquare,
  Mail,
  Phone,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Copy,
  Sparkles,
  Clock,
  FileText,
  User,
  RefreshCw,
  Layers,
} from "lucide-react";
import { doc, updateDoc, addDoc, collection, serverTimestamp, query, where, orderBy, limit, getDocs } from "firebase/firestore";
import { db } from "../lib/firebase";
import { sendEvolutionMessage } from "../lib/whatsappService";
import { triggerEmail } from "../lib/emailService";
import { getNotificationTriggers } from "../lib/notificationRulesService";
import { NotificationTrigger } from "../types/notificationRules";
import { getEmpresaPin } from "../types/corporativo";
import { parseDataNascimentoParts } from "../utils/aniversarios";

export interface UserProfileSummary {
  uid?: string;
  name?: string;
  nome?: string;
  email?: string;
  crp?: string;
  chavePix?: string;
  [key: string]: any;
}

export interface PatientNotificationModalProps {
  isOpen: boolean;
  onClose: () => void;
  target: any; // Acolhimento / Paciente / Lead
  profissionaisAtivos?: UserProfileSummary[];
  whatsappConnected?: boolean;
  globalConfigs?: any;
  onShowToast: (message: string, type?: "success" | "error" | "info") => void;
  onTargetUpdated?: (updatedFields: Record<string, any>) => void;
  initialMode?: "templates" | "custom";
  initialTemplateId?: string;
  currentRole?: "master" | "triagem" | "profissional";
  currentUserProfile?: UserProfileSummary | null;
  onOpenContrato?: () => void;
}

interface QuickTemplate {
  id: string;
  name: string;
  category: "operacional" | "regua" | "custom";
  subject: string;
  body: string;
}

export const PatientNotificationModal: React.FC<PatientNotificationModalProps> = ({
  isOpen,
  onClose,
  target,
  profissionaisAtivos = [],
  whatsappConnected = false,
  globalConfigs = {},
  onShowToast,
  onTargetUpdated,
  initialMode = "templates",
  initialTemplateId = "proposta",
  currentRole = "triagem",
  currentUserProfile = null,
  onOpenContrato,
}) => {
  const isProfissional = currentRole === "profissional";
  const isEmpresa = Boolean(target?.nomeEmpresa || target?.razaoSocial || target?.cnpj);

  // Channel Toggles
  const [sendWhatsApp, setSendWhatsApp] = useState<boolean>(true);
  const [sendEmail, setSendEmail] = useState<boolean>(true);

  // Message Source Mode: 'templates' | 'custom'
  const [mode, setMode] = useState<"templates" | "custom">(initialMode);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    isProfissional && (initialTemplateId === "proposta" || initialTemplateId === "boas_vindas")
      ? "primeiro_contato"
      : initialTemplateId
  );

  // Check if contract has been generated for target
  const isContratoGerado = useMemo(() => {
    return Boolean(
      target?.contratoGerado ||
      target?.contratoConteudo ||
      target?.statusContrato === "assinado" ||
      target?.statusContrato === "aguardando_assinatura" ||
      target?.contratoAssinado ||
      target?.contratoPersonalizado
    );
  }, [target]);

  const isContratoBloqueado = selectedTemplateId === "contrato" && !isContratoGerado;

  // Update mode or template if props change when opening
  useEffect(() => {
    if (isOpen) {
      if (initialMode) setMode(initialMode);
      const isEmpresa = Boolean(target?.nomeEmpresa || target?.razaoSocial || target?.cnpj);
      if (isEmpresa && (!initialTemplateId || initialTemplateId === "proposta" || initialTemplateId === "primeiro_contato")) {
        setSelectedTemplateId("ficha_empresa");
      } else if (isProfissional && (!initialTemplateId || initialTemplateId === "proposta" || initialTemplateId === "boas_vindas")) {
        setSelectedTemplateId("primeiro_contato");
      } else if (initialTemplateId) {
        setSelectedTemplateId(initialTemplateId);
      }
    }
  }, [isOpen, initialMode, initialTemplateId, target, isProfissional]);

  // Form Content
  const [subject, setSubject] = useState<string>("");
  const [message, setMessage] = useState<string>("");

  // Recipient Edits (if phone or email needs quick adjustments)
  const [recipientEmail, setRecipientEmail] = useState<string>("");
  const [recipientPhone, setRecipientPhone] = useState<string>("");

  // Triggers loaded from notification rules
  const [reguaTriggers, setReguaTriggers] = useState<NotificationTrigger[]>([]);
  const [isLoadingTriggers, setIsLoadingTriggers] = useState<boolean>(false);

  // Patient Audit History
  const [patientHistory, setPatientHistory] = useState<any[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [showHistoryView, setShowHistoryView] = useState<boolean>(false);

  // Sending State & Feedback
  const [isSending, setIsSending] = useState<boolean>(false);
  const [sendFeedback, setSendFeedback] = useState<{
    success: boolean;
    whatsappResult?: { sent: boolean; message?: string };
    emailResult?: { sent: boolean; message?: string };
  } | null>(null);

  // Professional Assigned
  const assignedProfessional = useMemo(() => {
    if (!target?.profissionalId) return null;
    return profissionaisAtivos.find((p) => p.uid === target.profissionalId) || null;
  }, [target?.profissionalId, profissionaisAtivos]);

  // Compute Monthly Estimate
  const calculatedValorMensal = useMemo(() => {
    const valStr = String(target?.valorSessao ?? "").trim();
    if (!valStr) return "A combinar";
    if (valStr.toLowerCase().includes("gratuito")) return "Gratuito";

    const matches = valStr.match(/(\d+[\d.,]*)/);
    if (matches) {
      let cleanValor = matches[0];
      if (cleanValor.includes(",") && cleanValor.includes(".")) {
        cleanValor = cleanValor.replace(/\./g, "").replace(",", ".");
      } else if (cleanValor.includes(",")) {
        cleanValor = cleanValor.replace(",", ".");
      }
      const valorNum = parseFloat(cleanValor);
      if (!isNaN(valorNum) && valorNum > 0) {
        let mult = 4;
        const freq = (target.frequenciaSessoes || "Semanal").toLowerCase();
        if (freq.includes("quinzenal")) mult = 2;
        else if (freq.includes("mensal")) mult = 1;
        else if (freq.includes("sob demanda")) mult = 1;

        const total = valorNum * mult;
        return `R$ ${total.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / mês (aprox. ${mult} sessões x ${target.valorSessao})`;
      }
    }
    return target.valorSessao;
  }, [target?.valorSessao, target?.frequenciaSessoes]);

  // Load Triggers from rules service
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    setIsLoadingTriggers(true);
    getNotificationTriggers()
      .then((data) => {
        if (isMounted) setReguaTriggers(data);
      })
      .catch((e) => console.error("Error loading notification triggers:", e))
      .finally(() => {
        if (isMounted) setIsLoadingTriggers(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  // Sync recipient contact info on target change
  useEffect(() => {
    if (target) {
      setRecipientEmail(target.email || "");
      setRecipientPhone(target.telefone || target.whatsapp || "");
      setSendFeedback(null);
    }
  }, [target]);

  // Interpolation Engine for Patient Variables
  const resolveTemplateVariables = (rawText: string): string => {
    if (!rawText) return "";
    let res = rawText;

    const isEmpresa = Boolean(target?.nomeEmpresa || target?.razaoSocial || target?.cnpj);
    const empresaNome = target?.razaoSocial || target?.nomeEmpresa || target?.empresa || "Empresa Conveniada";
    const patientName = isEmpresa
      ? (target?.nomeResponsavel || target?.contatoNome || target?.nome || target?.name || "Responsável")
      : (target?.nomeDesejado || target?.nomeCivil || target?.nome || target?.name || target?.nomeContato || "Paciente");
    const firstName = patientName.trim().split(" ")[0];
    const profName = assignedProfessional?.name || currentUserProfile?.name || currentUserProfile?.nome || target?.profissionalNome || "Profissional AcolheMente";
    const profCrp = assignedProfessional?.crp || currentUserProfile?.crp || target?.profissionalCrp || "Sob Supervisão";
    const valorSessao = target?.valorSessao ? (String(target.valorSessao).startsWith("R$") ? target.valorSessao : `R$ ${target.valorSessao}`) : "A combinar";
    const frequencia = target?.frequenciaSessoes || "Semanal";
    const origin = typeof window !== "undefined" ? window.location.origin : "https://acolhemente.com.br";
    const linkProposta = target?.id ? `${origin}/?proposta=${target.id}` : `${origin}/?proposta=demo`;
    const linkContrato = target?.id ? `${origin}/?contrato=${target.id}` : `${origin}/?contrato=demo`;
    const linkFichaEmpresa = target?.id ? `${origin}/?ficha_empresa=${target.id}` : `${origin}/?ficha_empresa=demo`;
    const profUid = assignedProfessional?.uid || currentUserProfile?.uid || target?.profissionalId || target?.profissionalUid || "";
    const linkPerfilProf = profUid
      ? `${origin}/?prof=${profUid}`
      : `${origin}/?view=profissionais`;

    const rawDob = target?.dataNascimento || target?.pacienteDataNascimento || target?.colaboradorDataNascimento || target?.nascimento || "";
    const dobParts = parseDataNascimentoParts(rawDob);
    const dataNascFmt = dobParts ? dobParts.rawFmt : String(rawDob || "");
    const idadeAnosStr = dobParts?.ano ? `${new Date().getFullYear() - dobParts.ano} anos` : "";
    const viaAcessoLabel = target?.empresaId && target?.servicoId
      ? "Corporativo"
      : target?.tipo === "externo"
        ? "Carteira Externa"
        : target?.viaAcesso || "Acessível";

    const replacements: Record<string, string> = {
      "{nome}": patientName,
      "[NOME]": patientName,
      "{primeiro_nome}": firstName,
      "[PRIMEIRO_NOME]": firstName,
      "{email}": recipientEmail || target?.email || "",
      "[EMAIL]": recipientEmail || target?.email || "",
      "{telefone}": recipientPhone || target?.telefone || "",
      "[TELEFONE]": recipientPhone || target?.telefone || "",
      "{profissional}": profName,
      "[PROFISSIONAL]": profName,
      "[PROFISSIONAL_NOME]": profName,
      "{profissional_crp}": profCrp,
      "[PROFISSIONAL_CRP]": profCrp,
      "{valor_sessao}": valorSessao,
      "[VALOR_SESSAO]": valorSessao,
      "{frequencia}": frequencia,
      "[FREQUENCIA]": frequencia,
      "{link_proposta}": linkProposta,
      "[LINK_PROPOSTA]": linkProposta,
      "{link_contrato}": linkContrato,
      "[LINK_CONTRATO]": linkContrato,
      "{link_ficha}": linkFichaEmpresa,
      "[LINK_FICHA]": linkFichaEmpresa,
      "{link_ficha_empresa}": linkFichaEmpresa,
      "[LINK_FICHA_EMPRESA]": linkFichaEmpresa,
      "{link_perfil_profissional}": linkPerfilProf,
      "[LINK_PERFIL_PROFISSIONAL]": linkPerfilProf,
      "{valor_mensal}": calculatedValorMensal,
      "[VALOR_MENSAL]": calculatedValorMensal,
      "{empresa}": empresaNome,
      "[EMPRESA]": empresaNome,
      "{nomeEmpresa}": empresaNome,
      "[NOME_EMPRESA]": empresaNome,
      "{cnpj}": target?.cnpj || "",
      "[CNPJ]": target?.cnpj || "",
      "{pin_empresa}": getEmpresaPin(target),
      "[PIN_EMPRESA]": getEmpresaPin(target),
      "{pin}": getEmpresaPin(target),
      "[PIN]": getEmpresaPin(target),
      "{valores_acertados}": target?.valoresDefinidos || target?.valoresAcertados || "Conforme acordado",
      "[VALORES_ACERTADOS]": target?.valoresDefinidos || target?.valoresAcertados || "Conforme acordado",
      "{forma_pagamento}": target?.formaPagamento || "Boleto / Faturamento",
      "[FORMA_PAGAMENTO]": target?.formaPagamento || "Boleto / Faturamento",
      "{plataforma}": "Projeto AcolheMente Saúde",
      "[PLATAFORMA]": "Projeto AcolheMente Saúde",
      "{data}": new Date().toLocaleDateString("pt-BR"),
      "[DATA]": new Date().toLocaleDateString("pt-BR"),
      "{data_nascimento}": dataNascFmt,
      "[DATA_NASCIMENTO]": dataNascFmt,
      "{idade}": idadeAnosStr,
      "[IDADE]": idadeAnosStr,
      "{via_acesso}": viaAcessoLabel,
      "[VIA_ACESSO]": viaAcessoLabel,
    };

    Object.entries(replacements).forEach(([key, val]) => {
      const escaped = key.replace(/[[\]{}]/g, "\\$&");
      res = res.replace(new RegExp(escaped, "g"), val);
    });

    return res;
  };

  // Base Built-in Quick Templates
  const builtInTemplates: QuickTemplate[] = useMemo(() => {
    if (isEmpresa) {
      return [
        {
          id: "ficha_empresa",
          name: "🏢 Ficha de Bordo Cadastral e Colaboradores",
          category: "operacional",
          subject: "AcolheMente - Ficha de Bordo Cadastral da Empresa",
          body: `Olá *{primeiro_nome}*! Tudo bem? 🌿\n\nNós do *Projeto AcolheMente Saúde* gostaríamos de solicitar o preenchimento e conferência da Ficha de Bordo da sua empresa *{empresa}*.\n\n👉 Acesse o link exclusivo da Ficha de Bordo para cadastrar/conferir dados e a planilha de colaboradores e dependentes:\n{link_ficha_empresa}\n\n🔒 *Senha Numérica (PIN de Acesso RH):* *{pin_empresa}*\n\nFicamos à total disposição para tirar qualquer dúvida! ✨`,
        },
        {
          id: "contrato_empresa",
          name: "✍️ Contrato Corporativo de Prestação de Serviços",
          category: "operacional",
          subject: "AcolheMente - Contrato de Parceria Corporativa",
          body: `Olá *{primeiro_nome}*! 👋\n\nSegue o link seguro para a leitura e assinatura digital do Contrato Corporativo de Saúde Mental da empresa *{empresa}* junto ao Projeto AcolheMente:\n\n{link_contrato}\n\nA formalização garante o início imediato dos atendimentos para seus colaboradores!\n\nQualquer dúvida, conte conosco!`,
        },
        {
          id: "faturamento_empresa",
          name: "💳 Faturamento / Emissão de Nota Fiscal",
          category: "operacional",
          subject: "AcolheMente - Faturamento e Nota Fiscal",
          body: `Olá *{primeiro_nome}*! Tudo bem?\n\nEntramos em contato referente ao ciclo de faturamento dos serviços de saúde mental da empresa *{empresa}*.\n\nValores acordados: *{valores_acertados}* ({forma_pagamento}).\n\nFavor nos enviar o comprovante de pagamento ou confirmar o recebimento da Nota Fiscal emitida.\n\nAgradecemos a parceria!`,
        },
        {
          id: "boas_vindas_empresa",
          name: "🎉 Boas-Vindas & Benefício Corporativo",
          category: "operacional",
          subject: "AcolheMente - Boas-Vindas ao Convênio de Saúde Mental",
          body: `Olá *{primeiro_nome}*! Tudo pronto para cuidarmos da saúde mental da sua equipe! 🌿\n\nA parceria da *{empresa}* com o *Projeto AcolheMente Saúde* está oficialmente ativa.\n\nLembramos que o link da Ficha de Bordo pode ser atualizado com novos colaboradores ou dependentes a qualquer momento:\n{link_ficha_empresa}\n\n🔒 *PIN de Segurança (4 dígitos):* *{pin_empresa}*\n\nConte sempre com a gente!`,
        },
      ];
    }

    if (isProfissional) {
      return [
        {
          id: "primeiro_contato",
          name: "👋 Primeiro Contato & Agendamento",
          category: "operacional",
          subject: "AcolheMente - Olá! Seu Atendimento Psicológico com {profissional}",
          body: `Olá, *{primeiro_nome}*! 👋 Tudo bem? 🌿\n\nSou o(a) psicólogo(a) *{profissional}* (CRP: *{profissional_crp}*), responsável pelo seu acolhimento e acompanhamento no *Projeto AcolheMente Saúde*.\n\nEstou entrando em contato para combinarmos o melhor dia e horário da semana para a realização da nossa primeira sessão.\n\nVocê também pode conhecer mais sobre minha trajetória, abordagens e formação visitando a minha página profissional na plataforma:\n{link_perfil_profissional}\n\nQual dia e período da semana fica mais confortável para você? Fico no aguardo!`,
        },
        {
          id: "dicas_primeira_sessao",
          name: "🌿 Recomendações para a 1ª Sessão Online",
          category: "operacional",
          subject: "AcolheMente - Recomendações e Dicas para a sua Primeira Sessão",
          body: `Olá, *{primeiro_nome}*! 🌿\n\nPara que você tenha uma excelente experiência e se sinta totalmente acolhido(a) na nossa primeira sessão de terapia online, separei algumas recomendações importantes:\n\n🎧 *Ambiente e Privacidade:* Escolha um local calmo, privativo e sem interrupções, onde você possa se expressar com total liberdade e acolhimento.\n📶 *Conexão e Fones de Ouvido:* O uso de fones de ouvido garante maior sigilo e nitidez do áudio. Uma conexão Wi-Fi estável também proporciona melhor fluidez.\n☕ *Conforto e Pausa:* Tenha um copo de água por perto e acomode-se alguns minutinhos antes do horário combinado para desacelerar da rotina.\n\nQualquer dúvida estou à total disposição. Até breve!`,
        },
        {
          id: "lembrete_sessao",
          name: "⏰ Lembrete de Sessão de Terapia",
          category: "operacional",
          subject: "AcolheMente - Lembrete da sua Sessão",
          body: `Olá, *{primeiro_nome}*! 👋\n\nEste é um lembrete do nosso atendimento psicológico agendado com o(a) psicólogo(a) *{profissional}*.\n\nLembre-se de reservar um ambiente tranquilo, privativo e com boa conexão.\n\nCaso necessite de reagendamento por algum imprevisto, peço a gentileza de avisar com no mínimo 24h de antecedência para reorganizarmos os horários.\n\nAté a nossa sessão! 🌿`,
        },
        {
          id: "contrato",
          name: "✍️ Termos Terapêuticos / Contrato CFP",
          category: "operacional",
          subject: "AcolheMente - Termos do Contrato Terapêutico",
          body: `Olá, *{primeiro_nome}*! 👋\n\nPara formalizarmos nosso início de acompanhamento psicológico e garantir total conformidade com as diretrizes do Conselho de Psicologia (CFP), por favor confira e assine os termos terapêuticos acessando o link seguro abaixo:\n\n🔗 {link_contrato}\n\nVocê poderá ler com calma todas as cláusulas (sigilo profissional, faltas, horários e agendamento) e assinar digitalmente pelo celular.\n\nQualquer dúvida estou à total disposição!`,
        },
        {
          id: "alta_clinica",
          name: "🎓 Alta Clínica & Encerramento do Ciclo",
          category: "operacional",
          subject: "AcolheMente - Parabéns pela sua Alta Clínica!",
          body: `Olá, *{primeiro_nome}*! 🌿✨\n\nGostaria de parabenizar você pela dedicação e linda trajetória de autoconhecimento percorrida ao longo do nosso processo psicoterapêutico no *Projeto AcolheMente Saúde*.\n\nChegamos ao momento da sua alta clínica — um marco muito especial de fortalecimento, autonomia e consolidação dos seus recursos emocionais.\n\nLembre-se de que todo o repertório e ferramentas desenvolvidos continuam com você em cada passo da sua vida. As portas do projeto e do meu consultório estarão sempre abertas caso sinta necessidade de um novo ciclo no futuro.\n\nDesejo muito sucesso, saúde e bem-estar na sua caminhada!`,
        },
        {
          id: "pagamento",
          name: "💳 Lembrete de Regularização de Sessão",
          category: "operacional",
          subject: "AcolheMente - Lembrete de Sessão",
          body: `Olá, *{primeiro_nome}*! Tudo bem?\n\nPassando para lembrar sobre a regularização referente à nossa última sessão de acompanhamento clínico ({valor_sessao}).\n\nCaso já tenha efetuado a transferência/Pix, favor desconsiderar ou enviar o comprovante.\n\nUm abraço e até o nosso próximo encontro!`,
        },
        {
          id: "aniversario",
          name: "🎂 Feliz Aniversário ao Paciente",
          category: "operacional",
          subject: "Feliz Aniversário, {primeiro_nome}! 🎂🌿 - AcolheMente",
          body: `Olá, *{primeiro_nome}*! 🎂✨\n\nHoje é um dia muito especial e não poderíamos deixar de celebrar a sua vida!\n\nDesejo a você um *Feliz Aniversário*, com muita saúde emocional, leveza, conquistas e momentos significativos neste novo ciclo.\n\nCom carinho,\n*{profissional}* · Projeto AcolheMente Saúde 🌿`,
        },
      ];
    }

    return [
      {
        id: "proposta",
        name: "📋 Proposta de Atendimento Clínico",
        category: "operacional",
        subject: "AcolheMente - Sua Proposta de Atendimento",
        body: `Olá *{primeiro_nome}*! Tudo bem? 🌿\n\nNossa equipe técnica e de triagem do *Projeto AcolheMente Saúde* concluiu a análise do seu formulário de acolhimento.\n\nElaboramos a sua proposta personalizada de atendimento:\n• *Valor por Sessão:* {valor_sessao}\n• *Frequência Sugerida:* {frequencia}\n• *Estimativa Mensal:* {valor_mensal}\n\n👉 Para conferir todos os detalhes e dar o seu aceite online, acesse o link seguro:\n{link_proposta}\n\nFicamos à disposição para quaisquer dúvidas! ✨`,
      },
      {
        id: "boas_vindas",
        name: "🤝 Boas-Vindas & Atribuição de Psicólogo",
        category: "operacional",
        subject: "AcolheMente - Seu Profissional Foi Atribuído",
        body: `Olá *{primeiro_nome}*! Boas notícias! 🎉\n\nO seu acolhimento no *Projeto AcolheMente Saúde* foi atribuído ao(à) profissional *{profissional}* (CRP: {profissional_crp}).\n\nEm até 24h a 48h úteis o(a) psicólogo(a) entrará em contato com você pelo WhatsApp para combinarem o dia e horário da sua primeira sessão.\n\nPara conhecer mais sobre as regras do acompanhamento e assinatura digital do contrato terapêutico, acesse:\n{link_contrato}\n\nSeja muito bem-vindo(a) à sua jornada de autocuidado! 🌿`,
      },
      {
        id: "lembrete_sessao",
        name: "⏰ Lembrete de Sessão de Terapia",
        category: "operacional",
        subject: "AcolheMente - Lembrete da sua Sessão",
        body: `Olá *{primeiro_nome}*! 👋\n\nEste é um lembrete carinhoso sobre a sua sessão de terapia agendada com o(a) psicólogo(a) *{profissional}*.\n\nLembre-se de estar em um local tranquilo, privativo e com boa conexão à internet.\n\nCaso necessite de reagendamento, por favor avise com no mínimo 24h de antecedência. Uma excelente sessão! 🌿`,
      },
      {
        id: "contrato",
        name: "✍️ Link para Assinatura do Contrato",
        category: "operacional",
        subject: "AcolheMente - Contrato de Prestação de Serviços",
        body: `Olá *{primeiro_nome}*!\n\nSegue o link seguro para a leitura e assinatura digital do Contrato de Prestação de Serviços Psicológicos do Projeto AcolheMente:\n\n{link_contrato}\n\nA assinatura leva menos de 2 minutos e garante a formalização do valor acessível de *{valor_sessao}* e a frequência acordada.\n\nFicamos à disposição!`,
      },
      {
        id: "alta_clinica",
        name: "🎓 Alta Clínica & Encerramento do Ciclo",
        category: "operacional",
        subject: "AcolheMente - Parabéns pela sua Alta Clínica!",
        body: `Olá *{primeiro_nome}*! 🌿✨\n\nGostaria de parabenizar você pela dedicação e linda trajetória de autoconhecimento percorrida ao longo do seu processo psicoterapêutico no *Projeto AcolheMente Saúde*.\n\nA alta clínica é um marco muito especial de fortalecimento, autonomia e consolidação dos seus recursos emocionais.\n\nAs portas do projeto continuam abertas sempre que você sentir necessidade de um novo ciclo no futuro.\n\nDesejamos muito sucesso e saúde na sua caminhada!`,
      },
      {
        id: "pagamento",
        name: "💳 Lembrete de Pagamento de Sessão",
        category: "operacional",
        subject: "AcolheMente - Lembrete de Regularização de Sessão",
        body: `Olá *{primeiro_nome}*! Tudo bem?\n\nIdentificamos uma pendência referente ao acerto da sua última sessão no valor acessível acordado de *{valor_sessao}* com o(a) profissional *{profissional}*.\n\nPedimos a gentileza de regularizar o acerto ou enviar o comprovante para mantermos a regularidade do seu acompanhamento clínico.\n\nQualquer dúvida, conte com nossa equipe!`,
      },
      {
        id: "documentos",
        name: "📄 Pendência de Documentos / Ficha de Bordo",
        category: "operacional",
        subject: "AcolheMente - Documentos Pendentes na sua Ficha",
        body: `Olá *{primeiro_nome}*!\n\nConstatamos que há dados complementares ou documentos pendentes no seu cadastro junto à Ficha de Bordo do Projeto AcolheMente.\n\nPara mantermos a conformidade do seu prontuário clínico e a segurança dos seus atendimentos, solicitamos que nos envie as informações solicitadas assim que possível.\n\nMuito obrigado pela colaboração!`,
      },
      {
        id: "aniversario",
        name: "🎂 Feliz Aniversário ao Paciente",
        category: "operacional",
        subject: "Feliz Aniversário, {primeiro_nome}! 🎂🌿 - Projeto AcolheMente Saúde",
        body: `Olá, *{primeiro_nome}*! 🎂✨\n\nHoje é um dia muito especial e toda a equipe do *Projeto AcolheMente Saúde* não poderia deixar de celebrar a sua vida!\n\nDesejamos um *Feliz Aniversário*, repleto de saúde emocional, leveza, conquistas e momentos significativos no seu novo ciclo.\n\nConte sempre conosco! 🌿`,
      },
    ];
  }, [isEmpresa, isProfissional]);

  // Combined Template List (Built-ins + Régua Triggers)
  const allTemplates = useMemo(() => {
    const list: QuickTemplate[] = [...builtInTemplates];

    if (!isProfissional) {
      reguaTriggers.forEach((trg) => {
        // Avoid duplicate keys with built-ins
        if (!list.some((item) => item.id === trg.id)) {
          list.push({
            id: `regua_${trg.id}`,
            name: `⚡ [Régua] ${trg.nome}`,
            category: "regua",
            subject: trg.email.subject || "Notificação Projeto AcolheMente",
            body: trg.whatsapp.messageText || trg.email.bodyHtml.replace(/<[^>]*>/g, ""),
          });
        }
      });
    }

    return list;
  }, [builtInTemplates, reguaTriggers, isProfissional]);

  // Load template content when selected
  useEffect(() => {
    if (mode === "templates") {
      const selected = allTemplates.find((t) => t.id === selectedTemplateId) || allTemplates[0];
      if (selected) {
        setSubject(resolveTemplateVariables(selected.subject));
        setMessage(resolveTemplateVariables(selected.body));
      }
    }
  }, [selectedTemplateId, mode, allTemplates, target, recipientEmail, recipientPhone]);

  // Load patient specific notification history
  const loadPatientHistory = async () => {
    if (!target) return;
    setIsLoadingHistory(true);
    try {
      const historyRef = collection(db, "notificacoes_historico");
      // Search by email or phone
      let q = query(historyRef, orderBy("createdAt", "desc"), limit(20));
      if (recipientEmail) {
        q = query(historyRef, where("recipientEmail", "==", recipientEmail), orderBy("createdAt", "desc"), limit(15));
      }

      const snap = await getDocs(q);
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setPatientHistory(items);
    } catch (err) {
      console.warn("[PatientNotificationModal] Error loading patient history:", err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (isOpen && showHistoryView) {
      loadPatientHistory();
    }
  }, [isOpen, showHistoryView]);

  if (!isOpen || !target) return null;

  // Insert Variable Token into Message Body
  const handleInsertTag = (tag: string) => {
    setMessage((prev) => `${prev} ${tag}`);
  };

  // Main Dispatch Action
  const handleDispatchNotification = async () => {
    if (!sendWhatsApp && !sendEmail) {
      onShowToast("Selecione pelo menos um canal de envio (WhatsApp ou E-mail).", "info");
      return;
    }

    if (selectedTemplateId === "contrato" && !isContratoGerado) {
      onShowToast("Atenção: Por favor, gere o contrato do paciente na ficha de bordo antes de disparar o link de assinatura.", "error");
      return;
    }

    if (sendWhatsApp && !recipientPhone.trim()) {
      onShowToast("Informe o número de telefone do paciente para o WhatsApp.", "error");
      return;
    }

    if (sendEmail && !recipientEmail.trim()) {
      onShowToast("Informe o e-mail do paciente para envio.", "error");
      return;
    }

    if (!message.trim()) {
      onShowToast("A mensagem não pode ficar vazia.", "error");
      return;
    }

    setIsSending(true);
    setSendFeedback(null);

    let whatsSent = false;
    let whatsError: string | undefined;
    let emailSent = false;
    let emailError: string | undefined;

    const patientName = target.nome || target.name || "Paciente";

    // 1. WhatsApp Dispatch
    if (sendWhatsApp) {
      const cleanPhone = recipientPhone.replace(/\D/g, "");
      if (cleanPhone.length >= 10) {
        try {
          const res = await sendEvolutionMessage(cleanPhone, message.trim());
          if (res.success) {
            whatsSent = true;
          } else {
            whatsError = res.error || "Instância do WhatsApp não respondeu.";
          }
        } catch (e: any) {
          whatsError = e?.message || "Erro na conexão com Evolution API.";
        }
      } else {
        whatsError = "Telefone inválido (mínimo 10 dígitos).";
      }
    }

    // 2. Email Dispatch via Brevo / Webhook
    if (sendEmail) {
      try {
        const emailSubject = subject.trim() || "Notificação Projeto AcolheMente";
        const emailHtml = `
          <div style="font-family: Arial, sans-serif; font-size: 15px; color: #1e352f; line-height: 1.6;">
            ${message.trim().replace(/\n/g, "<br>")}
          </div>
        `;

        const res = await triggerEmail(
          recipientEmail.trim(),
          emailSubject,
          emailHtml,
          message.trim(),
          "notificacao_avulsa_paciente",
          patientName
        );

        if (res && res.success) {
          emailSent = true;
        } else {
          emailError = res?.error || "Brevo / Webhook rejeitou a solicitação.";
        }
      } catch (e: any) {
        emailError = e?.message || "Erro interno ao disparar e-mail.";
      }
    }

    // 3. Log Audit in Firestore (notificacoes_historico)
    try {
      await addDoc(collection(db, "notificacoes_historico"), {
        triggerId: `avulsa_${selectedTemplateId || "custom"}`,
        triggerName: `Envio Ficha de Bordo: ${subject || "Comunicação ao Paciente"}`,
        recipientEmail: recipientEmail.trim() || null,
        recipientPhone: recipientPhone.trim() || null,
        recipientName: patientName,
        targetId: target.id || null,
        targetType: "paciente",
        emailSent,
        whatsappSent: whatsSent,
        emailError: emailError || null,
        whatsappError: whatsError || null,
        messagePreview: message.substring(0, 180),
        createdAt: serverTimestamp(),
      });
    } catch (auditErr) {
      console.warn("[PatientNotificationModal] History log failed:", auditErr);
    }

    // 4. Update Target Status if appropriate
    const updates: Record<string, any> = {};
    if (selectedTemplateId === "proposta" || subject.toLowerCase().includes("proposta")) {
      updates.propostaEnviada = true;
      updates.propostaEnviadaEm = new Date().toISOString();
      if (!target.status || target.status === "Aguardando Avaliação") {
        updates.status = "Em Triagem"; // 2ª etapa: "Aguardando aceite de proposta"
      }
      if (!target.propostaStatus) {
        updates.propostaStatus = "Proposta enviada";
      }
    } else if (selectedTemplateId === "boas_vindas" || subject.toLowerCase().includes("atribuição")) {
      updates.contatoEnviado = true;
      updates.contatoEnviadoEm = new Date().toISOString();
      if (target.status === "Aprovado") {
        updates.status = "Em Atendimento";
      }
    } else if (selectedTemplateId === "primeiro_contato") {
      updates.primeiroContatoEnviado = true;
      updates.primeiroContatoEnviadoEm = new Date().toISOString();
      if (target.status === "Aprovado" || target.status === "Em Triagem") {
        updates.status = "Em Atendimento";
      }
    } else if (selectedTemplateId === "alta_clinica") {
      updates.altaClinicaComunicada = true;
      updates.altaClinicaComunicadaEm = new Date().toISOString();
    } else if (
      (selectedTemplateId === "aniversario" ||
        selectedTemplateId === "regua_aniversario_paciente") &&
      (whatsSent || emailSent)
    ) {
      updates.aniversarioUltimoEnvioAno = new Date().getFullYear();
      updates.aniversarioUltimoEnvioEm = new Date().toISOString();
      updates.aniversarioUltimoEnvioCanais = {
        email: emailSent,
        whatsapp: whatsSent,
        automatico: false,
        manual: true,
      };
    }

    const targetCollection =
      target._collection ||
      (target.empresaId && target.servicoId
        ? "triagem_corporativa"
        : target.tipo === "externo"
          ? "pacientes"
          : "acolhimentos");

    if (Object.keys(updates).length > 0 && target.id) {
      try {
        await updateDoc(doc(db, targetCollection, target.id), updates);
        if (onTargetUpdated) onTargetUpdated(updates);
      } catch (e) {
        console.error("Error updating paciente doc:", e);
      }
    }

    setIsSending(false);

    // Feedback
    const isTotalSuccess = (!sendWhatsApp || whatsSent) && (!sendEmail || emailSent);
    setSendFeedback({
      success: isTotalSuccess,
      whatsappResult: sendWhatsApp ? { sent: whatsSent, message: whatsError } : undefined,
      emailResult: sendEmail ? { sent: emailSent, message: emailError } : undefined,
    });

    if (isTotalSuccess) {
      const channels = [];
      if (whatsSent) channels.push("WhatsApp");
      if (emailSent) channels.push("E-mail Brevo");
      onShowToast(`Notificação disparada com sucesso! (${channels.join(" & ")})`, "success");
    } else {
      let errTxt = "Houve falha em um dos canais:";
      if (sendWhatsApp && !whatsSent) errTxt += ` WhatsApp (${whatsError || "erro"});`;
      if (sendEmail && !emailSent) errTxt += ` E-mail (${emailError || "erro"});`;
      onShowToast(errTxt, "error");
    }
  };

  // Open in WhatsApp Web fallback
  const handleOpenWhatsAppWeb = () => {
    if (selectedTemplateId === "contrato" && !isContratoGerado) {
      onShowToast("Atenção: Por favor, gere o contrato do paciente na ficha de bordo antes de abrir o WhatsApp com o link de assinatura.", "error");
      return;
    }

    const cleanPhone = recipientPhone.replace(/\D/g, "");
    const encoded = encodeURIComponent(message);
    const url = cleanPhone ? `https://wa.me/55${cleanPhone.replace(/^55/, "")}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
    window.open(url, "_blank");
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-forest/40 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl border border-soft overflow-hidden animate-in zoom-in-95">
        
        {/* Header */}
        <div className="px-3.5 sm:px-6 py-2.5 sm:py-4 border-b border-soft bg-warm/60 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-forest/10 border border-forest/20 flex items-center justify-center text-forest shrink-0">
              <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5 text-forest" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <h3
                  className="font-serif text-sm sm:text-lg font-bold text-forest leading-tight truncate flex-1"
                  title={target.nome || target.name || "Paciente"}
                >
                  Notificar: {target.nome || target.name || "Paciente"}
                </h3>
                <span className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider px-1.5 sm:px-2 py-0.5 rounded-full bg-forest text-white shrink-0">
                  Ficha
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-forest/70 font-medium truncate mt-0.5">
                {target.status || "Em Triagem"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowHistoryView(!showHistoryView)}
              className={`text-[11px] sm:text-xs font-bold px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl border transition-all flex items-center gap-1 sm:gap-1.5 ${
                showHistoryView
                  ? "bg-forest text-white border-forest shadow-xs"
                  : "bg-white text-forest/80 border-soft hover:text-forest hover:bg-warm"
              }`}
              title="Ver histórico de notificações deste paciente"
            >
              <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span className="hidden xs:inline">Histórico</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 sm:p-2 text-forest/60 hover:text-red-500 rounded-full hover:bg-white/80 transition-colors shrink-0"
              title="Fechar"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 custom-scrollbar">

          {showHistoryView ? (
            /* History Subview */
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-soft">
                <h4 className="text-xs font-bold uppercase tracking-wider text-forest flex items-center gap-2">
                  <Clock className="w-4 h-4 text-forest/70" /> Histórico de Notificações do Paciente
                </h4>
                <button
                  type="button"
                  onClick={loadPatientHistory}
                  disabled={isLoadingHistory}
                  className="text-xs text-forest/70 hover:text-forest flex items-center gap-1 font-semibold"
                >
                  <RefreshCw className={`w-3 h-3 ${isLoadingHistory ? "animate-spin" : ""}`} />
                  Atualizar
                </button>
              </div>

              {isLoadingHistory ? (
                <div className="py-12 text-center text-forest/60 text-xs flex flex-col items-center gap-2">
                  <RefreshCw className="w-5 h-5 animate-spin text-forest/40" />
                  Carregando histórico...
                </div>
              ) : patientHistory.length === 0 ? (
                <div className="py-12 text-center text-forest/60 text-xs bg-warm/30 rounded-2xl border border-soft p-6">
                  Nenhum registro de notificação anterior encontrado para este paciente.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {patientHistory.map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 bg-white border border-soft rounded-2xl text-xs space-y-2 shadow-2xs hover:border-forest/30 transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-forest">
                          {item.triggerName || item.triggerId || "Notificação"}
                        </span>
                        <span className="text-[10px] text-forest/60">
                          {item.createdAt?.toDate ? item.createdAt.toDate().toLocaleString("pt-BR") : "Recentemente"}
                        </span>
                      </div>
                      <p className="text-forest/80 text-[11px] font-mono line-clamp-2 bg-warm/40 p-2 rounded-xl border border-soft">
                        {item.messagePreview || "Mensagem enviada..."}
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 ${
                            item.whatsappSent
                              ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                              : "bg-slate-100 text-slate-500 border border-slate-200"
                          }`}
                        >
                          <Phone className="w-2.5 h-2.5" />
                          WhatsApp: {item.whatsappSent ? "Enviado" : "Não enviado"}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 ${
                            item.emailSent
                              ? "bg-sky-100 text-sky-800 border border-sky-300"
                              : "bg-slate-100 text-slate-500 border border-slate-200"
                          }`}
                        >
                          <Mail className="w-2.5 h-2.5" />
                          E-mail Brevo: {item.emailSent ? "Enviado" : "Não enviado"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Standard Notification Form */
            <>
              {/* 1. Channel Selector Bar */}
              <div className="bg-warm/40 p-3.5 sm:p-4 rounded-2xl border border-soft space-y-3">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-forest/70 block">
                  Canais de Disparo Disponíveis
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* WhatsApp Channel Card */}
                  <label
                    className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                      sendWhatsApp
                        ? "bg-emerald-50/90 border-emerald-300 shadow-2xs"
                        : "bg-white border-soft opacity-70 hover:opacity-100"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className={`p-2 rounded-lg ${sendWhatsApp ? "bg-[#25D366] text-white" : "bg-slate-100 text-slate-400"}`}>
                        <Phone className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="font-bold text-xs text-forest block">
                          WhatsApp Direto
                        </span>
                        <span className="text-[10px] text-forest/70 block">
                          {whatsappConnected ? "Instância Ativa (Evolution API)" : "Instância Desconectada (Fallback wa.me)"}
                        </span>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                      checked={sendWhatsApp}
                      onChange={(e) => setSendWhatsApp(e.target.checked)}
                    />
                  </label>

                  {/* Email Channel Card */}
                  <label
                    className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                      sendEmail
                        ? "bg-sky-50/90 border-sky-300 shadow-2xs"
                        : "bg-white border-soft opacity-70 hover:opacity-100"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className={`p-2 rounded-lg ${sendEmail ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-400"}`}>
                        <Mail className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="font-bold text-xs text-forest block">
                          E-mail Webhook / Brevo
                        </span>
                        <span className="text-[10px] text-forest/70 block">
                          Template oficial em tempo real
                        </span>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-sky-600 rounded cursor-pointer"
                      checked={sendEmail}
                      onChange={(e) => setSendEmail(e.target.checked)}
                    />
                  </label>
                </div>

                {/* Recipient Quick Edit Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-soft/80">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-forest/60 block mb-1">
                      WhatsApp do Paciente
                    </label>
                    <input
                      type="text"
                      className="w-full text-xs font-mono bg-white border border-soft px-3 py-1.5 rounded-lg focus:outline-none focus:border-sun-dark"
                      placeholder="(XX) 9XXXX-XXXX"
                      value={recipientPhone}
                      onChange={(e) => setRecipientPhone(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-forest/60 block mb-1">
                      E-mail do Paciente
                    </label>
                    <input
                      type="email"
                      className="w-full text-xs font-mono bg-white border border-soft px-3 py-1.5 rounded-lg focus:outline-none focus:border-sun-dark"
                      placeholder="paciente@email.com"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* 2. Mode Selector: Templates vs Custom Message */}
              <div className="space-y-3">
                <div className="flex items-center justify-between pb-1 border-b border-soft">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-forest/70">
                    Origem da Notificação
                  </span>
                  <div className="flex items-center gap-1 bg-warm/80 p-1 rounded-xl border border-soft text-xs">
                    <button
                      type="button"
                      onClick={() => setMode("templates")}
                      className={`px-3 py-1 rounded-lg font-bold transition-all ${
                        mode === "templates"
                          ? "bg-white text-forest shadow-xs"
                          : "text-forest/60 hover:text-forest"
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-forest/70" />
                        Modelos & Régua
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("custom")}
                      className={`px-3 py-1 rounded-lg font-bold transition-all ${
                        mode === "custom"
                          ? "bg-white text-forest shadow-xs"
                          : "text-forest/60 hover:text-forest"
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-sun-dark-dark" />
                        Mensagem Eventual / Específica
                      </span>
                    </button>
                  </div>
                </div>

                {mode === "templates" ? (
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-forest/60 block mb-1">
                      Selecione um Modelo Pré-configurado ou Gatilho da Régua:
                    </label>
                    <select
                      value={selectedTemplateId}
                      onChange={(e) => setSelectedTemplateId(e.target.value)}
                      className="w-full text-xs font-medium bg-white border border-soft px-3.5 py-2.5 rounded-xl focus:outline-none focus:border-sun-dark shadow-2xs"
                    >
                      <optgroup label={isProfissional ? "Modelos Clínicos do Profissional" : "Modelos Operacionais Rápidos"}>
                        {builtInTemplates.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.name}
                          </option>
                        ))}
                      </optgroup>
                      {!isProfissional && reguaTriggers.length > 0 && (
                        <optgroup label="Gatilhos Ativos da Régua / Central">
                          {reguaTriggers.map((trg) => (
                            <option key={`regua_${trg.id}`} value={`regua_${trg.id}`}>
                              ⚡ [Régua Oficial] {trg.nome}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>

                    {/* Alerta de Contrato Pendente */}
                    {selectedTemplateId === "contrato" && !isContratoGerado && (
                      <div className="mt-3 bg-amber-50 border border-amber-300 rounded-2xl p-3.5 text-xs text-amber-950 flex items-start gap-2.5 shadow-2xs animate-in fade-in">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div className="flex-1 space-y-1">
                          <p className="font-bold text-amber-950">Aviso: Contrato ainda não gerado para este paciente!</p>
                          <p className="text-[11px] text-amber-900/90 leading-relaxed">
                            Para que o link de assinatura digital contenha os dados clínicos, frequência e honorários corretos, é obrigatório gerar o contrato antes de enviar esta mensagem.
                          </p>
                          {onOpenContrato && (
                            <button
                              type="button"
                              onClick={onOpenContrato}
                              className="mt-1 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-all shadow-2xs inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              Gerar Contrato Agora
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-amber-50/60 border border-amber-200/80 p-3 rounded-xl text-xs text-amber-900 flex items-start gap-2">
                    <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Mensagem Específica / Eventual:</strong> Escreva um texto pontual para este paciente. As tags dinâmicas como <code className="bg-white/80 px-1 py-0.5 rounded text-[11px] font-mono">&#123;nome&#125;</code> serão substituídas automaticamente.
                    </span>
                  </div>
                )}
              </div>

              {/* 3. Subject (if email is selected) */}
              {sendEmail && (
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-forest/60 block mb-1">
                    Assunto do E-mail (Brevo / Webhook)
                  </label>
                  <input
                    type="text"
                    className="w-full text-xs bg-white border border-soft px-3.5 py-2.5 rounded-xl focus:outline-none focus:border-sun-dark font-medium"
                    placeholder="Ex: AcolheMente - Notificação Importante"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  />
                </div>
              )}

              {/* 4. Message Body & Tag inserters */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-forest/60">
                    Mensagem da Notificação (WhatsApp & E-mail)
                  </label>
                  <span className="text-[10px] text-forest/50 font-mono">
                    {message.length} caracteres
                  </span>
                </div>

                {/* Quick Variable Tag Pills */}
                <div className="flex flex-wrap items-center gap-1.5 mb-2 pb-1">
                  <span className="text-[10px] text-forest/60 font-semibold mr-1">
                    Inserir tag:
                  </span>
                  {(isProfissional
                    ? [
                        { label: "Primeiro Nome", tag: "{primeiro_nome}" },
                        { label: "Meu Nome", tag: "{profissional}" },
                        { label: "Minha Página", tag: "{link_perfil_profissional}" },
                        { label: "Link Contrato", tag: "{link_contrato}" },
                        { label: "Valor", tag: "{valor_sessao}" },
                      ]
                    : [
                        { label: "Nome", tag: "{nome}" },
                        { label: "Profissional", tag: "{profissional}" },
                        { label: "Valor", tag: "{valor_sessao}" },
                        { label: "Frequência", tag: "{frequencia}" },
                        { label: "Link Proposta", tag: "{link_proposta}" },
                        { label: "Link Contrato", tag: "{link_contrato}" },
                      ]
                  ).map((t) => (
                    <button
                      key={t.tag}
                      type="button"
                      onClick={() => handleInsertTag(t.tag)}
                      className="text-[10px] font-mono font-bold bg-warm/80 hover:bg-forest hover:text-white px-2 py-0.5 rounded-md border border-soft transition-colors text-forest cursor-pointer"
                    >
                      +{t.label}
                    </button>
                  ))}
                </div>

                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={6}
                  placeholder="Digite o conteúdo da mensagem que será disparada..."
                  className="w-full text-xs font-sans bg-white border border-soft px-3.5 py-3 rounded-2xl focus:outline-none focus:border-sun-dark resize-none leading-relaxed shadow-2xs font-normal text-forest"
                />
              </div>

              {/* Feedback Alert if present */}
              {sendFeedback && (
                <div
                  className={`p-3.5 rounded-2xl border text-xs space-y-1 ${
                    sendFeedback.success
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-rose-50 border-rose-200 text-rose-900"
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    {sendFeedback.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                    )}
                    <span>
                      {sendFeedback.success
                        ? "Notificação processada com sucesso!"
                        : "Ocorreram alertas no disparo da notificação:"}
                    </span>
                  </div>
                  {sendFeedback.whatsappResult && (
                    <div className="text-[11px] pl-6">
                      • WhatsApp:{" "}
                      {sendFeedback.whatsappResult.sent
                        ? "Enviado via Evolution API"
                        : `Falha (${sendFeedback.whatsappResult.message})`}
                    </div>
                  )}
                  {sendFeedback.emailResult && (
                    <div className="text-[11px] pl-6">
                      • E-mail:{" "}
                      {sendFeedback.emailResult.sent
                        ? "Enviado via Brevo / Webhook"
                        : `Falha (${sendFeedback.emailResult.message})`}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

        </div>

        {/* Footer Actions */}
        <div className="px-5 sm:px-6 py-4 border-t border-soft bg-warm/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenWhatsAppWeb}
              disabled={isContratoBloqueado}
              className={`text-xs font-semibold flex items-center gap-1.5 ${
                isContratoBloqueado
                  ? "text-slate-400 cursor-not-allowed opacity-60"
                  : "text-emerald-800 hover:text-emerald-900 hover:underline cursor-pointer"
              }`}
              title={isContratoBloqueado ? "Gere o contrato do paciente na ficha de bordo antes de enviar o link de assinatura" : "Abrir mensagem pré-carregada no WhatsApp Web"}
            >
              <ExternalLink className="w-3.5 h-3.5 text-emerald-700" />
              <span>Abrir WhatsApp Web Manual</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSending}
              className="px-4 py-2 text-xs font-bold text-forest/70 hover:text-forest transition-colors cursor-pointer"
            >
              Cancelar
            </button>

            <button
              type="button"
              disabled={isSending || (!sendWhatsApp && !sendEmail) || isContratoBloqueado}
              onClick={handleDispatchNotification}
              className="px-5 py-2.5 bg-forest hover:bg-forest/90 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              title={isContratoBloqueado ? "Gere o contrato do paciente na ficha de bordo antes de disparar o link de assinatura" : undefined}
            >
              {isSending ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-sun" />
                  <span>Disparando...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4 text-sun" />
                  <span>
                    Disparar Notificação
                    {sendWhatsApp && sendEmail
                      ? " (Whats & E-mail)"
                      : sendWhatsApp
                        ? " (via WhatsApp)"
                        : " (via E-mail Brevo)"}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};

export default PatientNotificationModal;
