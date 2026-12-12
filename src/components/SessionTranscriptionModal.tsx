import React, { useState, useRef, useEffect } from "react";
import {
  Mic,
  Square,
  Upload,
  Sparkles,
  FileText,
  CheckCircle2,
  AlertTriangle,
  X,
  Copy,
  Check,
  Download,
  RefreshCw,
  Clock,
  Volume2,
  Calendar,
} from "lucide-react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../lib/firebase";

interface SessionTranscriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  pacienteId?: string;
  pacienteNome?: string;
  agendamentoId?: string;
  profissionalLogado?: {
    uid?: string;
    nome?: string;
    crp?: string;
  };
  onSaveProntuarioItem?: (item: {
    titulo: string;
    conteudo: string;
    planoTerapeutico?: string;
    tipoRegistro: string;
  }) => Promise<void> | void;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export const SessionTranscriptionModal: React.FC<SessionTranscriptionModalProps> = ({
  isOpen,
  onClose,
  pacienteId,
  pacienteNome = "Paciente",
  agendamentoId,
  profissionalLogado,
  onSaveProntuarioItem,
  showToast,
}) => {
  const [transcricaoStatusConfig, setTranscricaoStatusConfig] = useState<string>("ativado");
  const [configLoaded, setConfigLoaded] = useState(false);

  // Audio recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Processing state
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState<string>("");

  // Results state
  const [resultData, setResultData] = useState<{
    transcription: string;
    summary: string;
    pendencias: string;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<"resumo" | "transcricao" | "pendencias">("resumo");
  const [copiedTab, setCopiedTab] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "configuracoes", "master"),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setTranscricaoStatusConfig(data.transcricaoStatus || "ativado");
        }
        setConfigLoaded(true);
      },
      (err) => {
        console.warn("Erro ao carregar status de transcrição:", err);
        setConfigLoaded(true);
      }
    );
    return () => unsub();
  }, []);

  // Timer for recording
  useEffect(() => {
    if (isRecording) {
      setRecordingTime(0);
      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording]);

  if (!isOpen) return null;

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const startRecording = async () => {
    audioChunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        setAudioBlob(blob);
        setAudioUrl(URL.createObjectURL(blob));
        // Stop all mic tracks
        stream.getTracks().forEach((track) => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      showToast("Gravação de áudio iniciada...", "info");
    } catch (err: any) {
      console.error("Erro ao acessar microfone:", err);
      showToast("Não foi possível acessar o microfone. Verifique as permissões do navegador.", "error");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      showToast("Gravação finalizada com sucesso!", "success");
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setAudioBlob(file);
      setAudioUrl(URL.createObjectURL(file));
      showToast(`Arquivo "${file.name}" carregado com sucesso.`, "success");
    }
  };

  const handleProcessAudio = async () => {
    if (!audioBlob) {
      showToast("Por favor, grave um áudio ou selecione um arquivo de áudio primeiro.", "error");
      return;
    }

    setIsProcessing(true);
    setProcessingStep("Convertendo áudio e enviando para análise da IA...");

    try {
      // Convert blob/file to base64
      const reader = new FileReader();
      reader.readAsDataURL(audioBlob);
      reader.onloadend = async () => {
        const base64Data = reader.result as string;
        const base64Content = base64Data.split(",")[1];
        const mimeType = audioBlob.type || "audio/webm";

        setProcessingStep("Transcrevendo sessão e gerando resumo clínico com Gemini...");

        const res = await fetch("/api/transcribe-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            audioBase64: base64Content,
            mimeType,
            pacienteNome,
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Erro ao transcrever áudio.");
        }

        setResultData({
          transcription: data.transcription || "Transcrição não disponível.",
          summary: data.summary || "Resumo não disponível.",
          pendencias: data.pendencias || "Sem pendências registradas.",
        });
        showToast("Sessão transcrita e resumida com sucesso!", "success");
        setIsProcessing(false);
      };
      reader.onerror = (error) => {
        throw error;
      };
    } catch (err: any) {
      console.error("Erro no processamento da transcrição:", err);
      showToast(err.message || "Falha ao processar áudio da sessão.", "error");
      setIsProcessing(false);
    }
  };

  const handleSaveToProntuario = async () => {
    if (!resultData) return;
    setIsSaving(true);
    try {
      if (onSaveProntuarioItem) {
        await onSaveProntuarioItem({
          titulo: `Evolução & Resumo de Sessão (IA) - ${new Date().toLocaleDateString("pt-BR")}`,
          conteudo: resultData.summary,
          planoTerapeutico: resultData.pendencias,
          tipoRegistro: "evolucao",
        });
      }
      showToast("Resumo e evolução salvos com sucesso no prontuário do paciente!", "success");
      onClose();
    } catch (err: any) {
      console.error("Erro ao salvar no prontuário:", err);
      showToast("Erro ao salvar no prontuário.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopy = (text: string, tabName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedTab(tabName);
    showToast("Texto copiado para a área de transferência!", "success");
    setTimeout(() => setCopiedTab(null), 2000);
  };

  const handleDownloadTxt = (text: string, filename: string) => {
    const element = document.createElement("a");
    const file = new Blob([text], { type: "text/plain;charset=utf-8" });
    element.href = URL.createObjectURL(file);
    element.download = filename;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    showToast("Arquivo de texto baixado com sucesso!", "success");
  };

  return (
    <div className="fixed inset-0 bg-forest/50 backdrop-blur-sm flex items-center justify-center z-[9999] p-4">
      <div className="max-w-3xl w-full bg-white rounded-[2.5rem] p-6 md:p-8 border border-soft shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-[scaleUp_0.2s_ease-out]">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-soft shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-sun-light flex items-center justify-center text-forest border border-sun shadow-xs">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-serif text-xl font-bold text-forest">
                Transcrição & Resumo Inteligente de Sessão
              </h3>
              <p className="text-xs text-forest/70">
                Paciente: <span className="font-semibold text-forest">{pacienteNome}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-forest/40 hover:text-forest hover:bg-forest/5 rounded-full transition-colors cursor-pointer"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto py-6 space-y-6">
          {!resultData && !isProcessing && (
            <div className="space-y-6">
              <div className="bg-warm/40 p-5 rounded-2xl border border-soft text-center space-y-3">
                <h4 className="font-serif text-base font-semibold text-forest">
                  Modo Híbrido: Gravação de Áudio ou Upload
                </h4>
                <p className="text-xs text-forest/70 max-w-lg mx-auto">
                  Grave a sessão inteira ou faça um ditado rápido por voz. O Gemini transcreverá a fala, estruturará o resumo clínico para o prontuário e listará as pendências.
                </p>

                {/* Recorder Controls */}
                <div className="flex flex-col items-center justify-center pt-4 pb-2 gap-4">
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={startRecording}
                      className="w-20 h-20 bg-forest hover:bg-forest/90 text-sun rounded-full flex items-center justify-center shadow-lg hover:scale-105 transition-all cursor-pointer group border-2 border-sun"
                      title="Iniciar Gravação"
                    >
                      <Mic className="w-8 h-8 group-hover:scale-110 transition-transform" />
                    </button>
                  ) : (
                    <div className="flex flex-col items-center gap-3">
                      <button
                        type="button"
                        onClick={stopRecording}
                        className="w-20 h-20 bg-red-600 hover:bg-red-500 text-white rounded-full flex items-center justify-center shadow-lg hover:scale-105 transition-all cursor-pointer animate-pulse border-2 border-white"
                        title="Parar Gravação"
                      >
                        <Square className="w-7 h-7 fill-white" />
                      </button>
                      <div className="flex items-center gap-2 text-red-600 font-mono font-bold text-sm bg-red-50 px-3 py-1 rounded-full border border-red-200">
                        <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-ping" />
                        Gravando: {formatTime(recordingTime)}
                      </div>
                    </div>
                  )}

                  <span className="text-xs text-forest/60">
                    {isRecording ? "Gravando áudio da sessão..." : "Clique no microfone para iniciar a gravação"}
                  </span>
                </div>

                {/* Or Upload Audio File */}
                <div className="pt-3 border-t border-soft/80 flex flex-col items-center gap-2">
                  <span className="text-xs font-semibold text-forest/70">Ou envie um arquivo de áudio gravado (.mp3, .wav, .webm, .m4a):</span>
                  <label className="px-4 py-2 bg-white hover:bg-warm border border-soft rounded-xl text-xs font-bold text-forest cursor-pointer shadow-2xs transition-all flex items-center gap-2">
                    <Upload className="w-4 h-4 text-forest/70" />
                    <span>{selectedFile ? selectedFile.name : "Selecionar Arquivo de Áudio"}</span>
                    <input type="file" accept="audio/*" onChange={handleFileChange} className="hidden" />
                  </label>
                </div>
              </div>

              {/* Audio Preview & Process Button */}
              {audioUrl && (
                <div className="bg-white p-4 rounded-2xl border border-soft flex flex-col sm:flex-row items-center justify-between gap-4 shadow-xs">
                  <div className="flex items-center gap-3 w-full sm:w-auto">
                    <div className="w-10 h-10 rounded-xl bg-forest/10 flex items-center justify-center text-forest">
                      <Volume2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h5 className="text-xs font-bold text-forest">Áudio pronto para transcrição</h5>
                      <p className="text-[11px] text-forest/60">Tamanho e formato compactados para processamento rápido</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <audio controls src={audioUrl} className="h-10 w-full sm:w-48" />
                    <button
                      type="button"
                      onClick={handleProcessAudio}
                      className="px-5 py-2.5 bg-forest hover:bg-forest/90 text-white font-bold rounded-xl text-xs shadow-md shadow-forest/10 hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-4 h-4 text-sun" />
                      <span>Transcrever com IA</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {isProcessing && (
            <div className="py-16 flex flex-col items-center justify-center text-center gap-4">
              <div className="w-16 h-16 rounded-full bg-forest/10 flex items-center justify-center text-forest animate-spin">
                <RefreshCw className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h4 className="font-serif text-lg font-bold text-forest">Processando Áudio com Gemini</h4>
                <p className="text-xs text-forest/70 max-w-sm animate-pulse">{processingStep}</p>
              </div>
            </div>
          )}

          {resultData && !isProcessing && (
            <div className="space-y-4">
              {/* Tabs */}
              <div className="flex gap-2 border-b border-soft pb-3">
                <button
                  type="button"
                  onClick={() => setActiveTab("resumo")}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                    activeTab === "resumo"
                      ? "bg-forest text-white shadow-sm"
                      : "bg-warm/60 text-forest/70 hover:bg-warm"
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>Resumo para Prontuário</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("transcricao")}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                    activeTab === "transcricao"
                      ? "bg-forest text-white shadow-sm"
                      : "bg-warm/60 text-forest/70 hover:bg-warm"
                  }`}
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Transcrição Completa</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("pendencias")}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                    activeTab === "pendencias"
                      ? "bg-forest text-white shadow-sm"
                      : "bg-warm/60 text-forest/70 hover:bg-warm"
                  }`}
                >
                  <Calendar className="w-4 h-4" />
                  <span>Pendências & Próxima Sessão</span>
                </button>
              </div>

              {/* Tab Content */}
              <div className="bg-warm/30 p-5 rounded-2xl border border-soft space-y-3 relative">
                <div className="flex items-center justify-between pb-2 border-b border-soft/60">
                  <span className="text-xs font-bold uppercase tracking-wider text-forest/70">
                    {activeTab === "resumo" && "Resumo Estruturado para o Prontuário"}
                    {activeTab === "transcricao" && "Transcrição Integral da Sessão"}
                    {activeTab === "pendencias" && "Pendências e Combinados para a Próxima Sessão"}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          activeTab === "resumo"
                            ? resultData.summary
                            : activeTab === "transcricao"
                            ? resultData.transcription
                            : resultData.pendencias,
                          activeTab
                        )
                      }
                      className="px-3 py-1.5 bg-white hover:bg-soft text-forest font-semibold rounded-lg border border-soft text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      {copiedTab === activeTab ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>Copiar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadTxt(
                          activeTab === "resumo"
                            ? resultData.summary
                            : activeTab === "transcricao"
                            ? resultData.transcription
                            : resultData.pendencias,
                          `sessao_${pacienteNome.toLowerCase().replace(/\s+/g, "_")}_${activeTab}.txt`
                        )
                      }
                      className="px-3 py-1.5 bg-white hover:bg-soft text-forest font-semibold rounded-lg border border-soft text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Baixar TXT</span>
                    </button>
                  </div>
                </div>

                <div className="p-4 bg-white rounded-xl border border-soft text-xs text-forest/80 font-mono whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
                  {activeTab === "resumo" && resultData.summary}
                  {activeTab === "transcricao" && resultData.transcription}
                  {activeTab === "pendencias" && resultData.pendencias}
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setResultData(null)}
                  className="px-4 py-2.5 border border-soft hover:bg-warm text-forest/70 rounded-xl font-semibold text-xs transition-colors cursor-pointer"
                >
                  Gravar Outro Áudio
                </button>

                <button
                  type="button"
                  onClick={handleSaveToProntuario}
                  disabled={isSaving}
                  className="px-6 py-3 bg-forest hover:bg-forest/90 text-white font-bold rounded-xl text-xs shadow-md shadow-forest/10 hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4 text-sun" />
                  <span>{isSaving ? "Salvando..." : "Aprovar e Salvar no Prontuário"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
