import React, { useState, useRef, useEffect } from "react";
import {
  Sparkles,
  X,
  Send,
  Bot,
  User,
  Copy,
  Check,
  FileText,
  HelpCircle,
  Settings,
  RefreshCw,
  ChevronDown,
} from "lucide-react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../lib/firebase";

interface Message {
  id: string;
  sender: "user" | "assistant";
  text: string;
  timestamp: string;
}

interface AISecretaryWidgetProps {
  userRole?: string;
  userProfile?: any;
  userEmail?: string;
  currentTabContext?: string;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export const AISecretaryWidget: React.FC<AISecretaryWidgetProps> = ({
  userRole = "profissional",
  userProfile,
  userEmail,
  currentTabContext = "dashboard",
  showToast,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<"geral" | "documento" | "perfil" | "navegacao">("geral");
  const [inputMessage, setInputMessage] = useState("");
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      sender: "assistant",
      text: "Olá! Sou seu assistente virtual na AcolheMente. Posso ajudar a redigir e organizar registros clínicos, dar dicas para o seu 'Meu Perfil' ou orientá-lo pelas abas do sistema. Como posso ajudar hoje?",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Global IA status configuration from Firestore
  const [iaStatus, setIaStatus] = useState<string>("ativado");
  const [configLoaded, setConfigLoaded] = useState(false);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "configuracoes", "master"),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setIaStatus(data.iaStatus || "ativado");
        }
        setConfigLoaded(true);
      },
      (err) => {
        console.warn("Erro ao carregar status da IA do master:", err);
        setConfigLoaded(true);
      }
    );
    return () => unsub();
  }, []);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [isOpen, messages]);

  // Authorization check for test mode
  const effectiveEmail = (userEmail || userProfile?.email || "").toLowerCase().trim();
  const isMaster =
    userRole === "master" ||
    userProfile?.role === "master" ||
    effectiveEmail === "marciopsi@elosolucoeshumanas.com";
  const isTester = Boolean(
    userProfile?.isTester || userProfile?.testador || userProfile?.roles?.includes("tester")
  );

  if (configLoaded) {
    if (iaStatus === "desativado") return null;
    if (iaStatus === "teste" && !isMaster && !isTester) return null;
  }

  const handleSend = async (customText?: string) => {
    const textToSend = customText || inputMessage;
    if (!textToSend.trim() || loading) return;

    const userMsg: Message = {
      id: "u_" + Date.now(),
      sender: "user",
      text: textToSend.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!customText) setInputMessage("");
    setLoading(true);

    try {
      const contextData = {
        role: userRole,
        profileName: userProfile?.name || userProfile?.nome || "Profissional",
        currentTab: currentTabContext,
      };

      const res = await fetch("/api/ai-secretary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: textToSend,
          mode,
          contextData,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha na comunicação com o assistente.");
      }

      const assistantMsg: Message = {
        id: "a_" + Date.now(),
        sender: "assistant",
        text: data.text,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      console.error("Erro no chat do assistente:", err);
      showToast(err.message || "Erro ao gerar resposta do assistente.", "error");
      setMessages((prev) => [
        ...prev,
        {
          id: "err_" + Date.now(),
          sender: "assistant",
          text: "Desculpe, ocorreu um erro ao processar sua solicitação no momento. Por favor, tente novamente.",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    showToast("Texto copiado para a área de transferência!", "success");
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="fixed bottom-6 right-6 z-50">
      {!isOpen ? (
        <button
          onClick={() => setIsOpen(true)}
          className="group bg-forest hover:bg-forest/90 text-white p-4 rounded-full shadow-2xl flex items-center gap-3 transition-all duration-300 hover:scale-105 border border-sun/30 cursor-pointer"
          title="Abrir Assistente Virtual"
        >
          <div className="relative">
            <Sparkles className="w-6 h-6 text-sun animate-pulse" />
          </div>
          <span className="font-serif font-medium text-sm pr-1 hidden sm:inline">
            Assistente Elo IA
          </span>
        </button>
      ) : (
        <div className="w-[380px] max-w-[calc(100vw-2rem)] h-[540px] bg-white rounded-[2rem] shadow-2xl border border-soft flex flex-col overflow-hidden animate-[scaleUp_0.2s_ease-out]">
          {/* Header */}
          <div className="bg-forest text-white px-5 py-4 flex items-center justify-between border-b border-forest/20">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-sun/20 flex items-center justify-center border border-sun/30 text-sun">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-serif font-bold text-base">Assistente Elo IA</h3>
                <p className="text-[11px] text-white/70">Secretário clínico inteligente</p>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="p-2 text-white/70 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer"
              title="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mode Selector / Quick Pills */}
          <div className="bg-warm/60 px-4 py-2.5 border-b border-soft flex gap-1.5 overflow-x-auto no-scrollbar">
            <button
              onClick={() => setMode("geral")}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-transition-all flex items-center gap-1.5 cursor-pointer ${
                mode === "geral"
                  ? "bg-forest text-white shadow-xs"
                  : "bg-white text-forest/70 hover:bg-white/80 border border-soft"
              }`}
            >
              <Bot className="w-3.5 h-3.5" /> Geral
            </button>
            <button
              onClick={() => setMode("documento")}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-transition-all flex items-center gap-1.5 cursor-pointer ${
                mode === "documento"
                  ? "bg-forest text-white shadow-xs"
                  : "bg-white text-forest/70 hover:bg-white/80 border border-soft"
              }`}
            >
              <FileText className="w-3.5 h-3.5" /> Prontuário / Texto
            </button>
            <button
              onClick={() => setMode("perfil")}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-transition-all flex items-center gap-1.5 cursor-pointer ${
                mode === "perfil"
                  ? "bg-forest text-white shadow-xs"
                  : "bg-white text-forest/70 hover:bg-white/80 border border-soft"
              }`}
            >
              <Settings className="w-3.5 h-3.5" /> Meu Perfil
            </button>
            <button
              onClick={() => setMode("navegacao")}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-transition-all flex items-center gap-1.5 cursor-pointer ${
                mode === "navegacao"
                  ? "bg-forest text-white shadow-xs"
                  : "bg-white text-forest/70 hover:bg-white/80 border border-soft"
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" /> Ajuda
            </button>
          </div>

          {/* Messages Container */}
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3.5 bg-warm/20">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 max-w-[88%] ${
                  msg.sender === "user" ? "ml-auto flex-row-reverse" : "mr-auto"
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                    msg.sender === "user"
                      ? "bg-forest text-white"
                      : "bg-sun-light text-forest border border-sun"
                  }`}
                >
                  {msg.sender === "user" ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                </div>

                <div className="flex flex-col gap-1">
                  <div
                    className={`p-3.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                      msg.sender === "user"
                        ? "bg-forest text-white rounded-tr-none"
                        : "bg-white text-forest border border-soft shadow-2xs rounded-tl-none"
                    }`}
                  >
                    {msg.text}
                  </div>
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[10px] text-forest/45">{msg.timestamp}</span>
                    {msg.sender === "assistant" && (
                      <button
                        onClick={() => handleCopyText(msg.text, msg.id)}
                        className="text-[10px] text-forest/60 hover:text-forest flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" /> Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" /> Copiar
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex gap-2.5 mr-auto items-center text-forest/60 text-xs py-2 px-3 bg-white rounded-2xl border border-soft shadow-2xs">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-forest" />
                <span>Secretário IA pensando...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick Suggestions based on mode */}
          {mode === "documento" && messages.length <= 2 && (
            <div className="px-3 py-2 bg-sun-light/50 border-t border-soft/60 flex gap-1.5 overflow-x-auto no-scrollbar">
              <button
                onClick={() => handleSend("Organize este rascunho de evolução clínica em tópicos objetivos: paciente relatou melhora na ansiedade mas instabilidade no sono devido ao trabalho.")}
                className="text-[11px] bg-white hover:bg-warm border border-soft px-2.5 py-1 rounded-full text-forest/80 shrink-0 transition-colors cursor-pointer"
              >
                📝 Organizar evolução clínica
              </button>
              <button
                onClick={() => handleSend("Escreva um rascunho formal de declaração de comparecimento para esta data.")}
                className="text-[11px] bg-white hover:bg-warm border border-soft px-2.5 py-1 rounded-full text-forest/80 shrink-0 transition-colors cursor-pointer"
              >
                📄 Gerar declaração
              </button>
            </div>
          )}

          {/* Input Footer */}
          <div className="p-3 bg-white border-t border-soft flex items-center gap-2">
            <input
              type="text"
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSend()}
              placeholder={
                mode === "documento"
                  ? "Digite seus apontamentos livres..."
                  : mode === "perfil"
                  ? "Pergunte sobre como melhorar seu perfil..."
                  : "Digite sua dúvida ou comando..."
              }
              className="flex-1 px-4 py-2.5 rounded-full border border-soft text-xs text-forest placeholder:text-forest/40 focus:outline-none focus:border-forest/40 bg-warm/30"
            />
            <button
              onClick={() => handleSend()}
              disabled={!inputMessage.trim() || loading}
              className="bg-forest hover:bg-forest/90 disabled:opacity-50 text-white p-2.5 rounded-full transition-colors cursor-pointer shrink-0 shadow-sm"
              title="Enviar"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
