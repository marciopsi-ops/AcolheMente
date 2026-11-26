import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./firebase";
import {
  dispatchNotificationEvent,
  getNotificationTriggers,
} from "./notificationRulesService";
import { AniversariantePaciente } from "../utils/aniversarios";

const memoryAttemptCooldown = new Map<string, number>();
const COOLDOWN_MS = 30 * 60 * 1000; // 30 minutos entre tentativas falhas na mesma sessão

function getCooldownStorageKey(
  paciente: AniversariantePaciente,
  year: number,
  month: number,
  day: number
): string {
  return `acolhe_bday_attempt_${year}_${month}_${day}_${paciente.collectionName}_${paciente.id}`;
}

function isInAttemptCooldown(
  paciente: AniversariantePaciente,
  refDate: Date = new Date()
): boolean {
  const key = getCooldownStorageKey(
    paciente,
    refDate.getFullYear(),
    refDate.getMonth() + 1,
    refDate.getDate()
  );
  const now = Date.now();
  const memTs = memoryAttemptCooldown.get(key);
  if (memTs && now - memTs < COOLDOWN_MS) return true;

  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!Number.isNaN(parsed) && now - parsed < COOLDOWN_MS) {
          memoryAttemptCooldown.set(key, parsed);
          return true;
        }
      }
    } catch {
      // ignora erro de localStorage
    }
  }
  return false;
}

function markAttemptCooldown(
  paciente: AniversariantePaciente,
  refDate: Date = new Date()
): void {
  const key = getCooldownStorageKey(
    paciente,
    refDate.getFullYear(),
    refDate.getMonth() + 1,
    refDate.getDate()
  );
  const now = Date.now();
  memoryAttemptCooldown.set(key, now);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(key, String(now));
    } catch {
      // ignora
    }
  }
}

export interface BirthdayDispatchResult {
  success: boolean;
  emailSent: boolean;
  whatsappSent: boolean;
  triggerInactive?: boolean;
  error?: string;
}

/**
 * Dispara a mensagem oficial de aniversário (trigger "aniversario_paciente") via WhatsApp / E-mail
 * e persiste a confirmação no documento do paciente caso ao menos 1 canal tenha sucesso.
 */
export async function enviarMensagemAniversarioPaciente(
  paciente: AniversariantePaciente,
  options?: {
    profissionalNomeOverride?: string;
    refDate?: Date;
  }
): Promise<BirthdayDispatchResult> {
  const refDate = options?.refDate || new Date();
  const anoAtual = refDate.getFullYear();

  try {
    const triggers = await getNotificationTriggers();
    const trigger = triggers.find((t) => t.id === "aniversario_paciente");
    if (trigger && !trigger.active) {
      return {
        success: false,
        emailSent: false,
        whatsappSent: false,
        triggerInactive: true,
        error: "O gatilho 'aniversario_paciente' está desativado na Régua de Comunicação.",
      };
    }

    const profNome =
      options?.profissionalNomeOverride ||
      paciente.profissionalNome ||
      "Equipe AcolheMente Saúde";

    const res = await dispatchNotificationEvent({
      eventId: "aniversario_paciente",
      recipientEmail: paciente.email || undefined,
      recipientPhone: paciente.telefone || undefined,
      recipientName: paciente.nome,
      forceImmediate: true,
      variables: {
        nome: paciente.nome,
        primeiro_nome: paciente.primeiroNome,
        email: paciente.email || "",
        telefone: paciente.telefone || "",
        profissional: profNome,
        empresa: paciente.empresaNome || "",
        idade:
          paciente.idadeAoCompletar !== null
            ? `${paciente.idadeAoCompletar} anos`
            : "",
        data_nascimento: paciente.dataNascimentoFmt,
        via_acesso: paciente.viaLabel,
      },
    });

    const emailSent = Boolean(res.emailSent);
    const whatsappSent = Boolean(res.whatsappSent);

    if (emailSent || whatsappSent) {
      const payload = {
        aniversarioUltimoEnvioAno: anoAtual,
        aniversarioUltimoEnvioEm: new Date().toISOString(),
        aniversarioUltimoEnvioCanais: {
          email: emailSent,
          whatsapp: whatsappSent,
          automatico: true,
        },
        updatedAt: serverTimestamp(),
      };

      try {
        await updateDoc(
          doc(db, paciente.collectionName, paciente.id),
          payload
        );
      } catch (fsErr) {
        try {
          handleFirestoreError(
            fsErr,
            OperationType.UPDATE,
            `${paciente.collectionName}/${paciente.id}`
          );
        } catch {
          // não bloqueia o retorno do envio já efetuado
        }
      }

      return {
        success: true,
        emailSent,
        whatsappSent,
      };
    }

    return {
      success: false,
      emailSent: false,
      whatsappSent: false,
      error:
        res.error ||
        "Nenhum canal automático (WhatsApp conectado ou E-mail configurado) conseguiu concluir o disparo.",
    };
  } catch (err: any) {
    return {
      success: false,
      emailSent: false,
      whatsappSent: false,
      error: err?.message || "Erro ao processar mensagem de aniversário.",
    };
  }
}

/**
 * Registra no documento do paciente que o parabéns foi enviado manualmente (ex.: via link wa.me).
 */
export async function marcarAniversarioEnviadoManualmente(
  paciente: AniversariantePaciente,
  canal: "whatsapp_web" | "manual" = "whatsapp_web",
  refDate: Date = new Date()
): Promise<boolean> {
  const anoAtual = refDate.getFullYear();
  try {
    await updateDoc(doc(db, paciente.collectionName, paciente.id), {
      aniversarioUltimoEnvioAno: anoAtual,
      aniversarioUltimoEnvioEm: new Date().toISOString(),
      aniversarioUltimoEnvioCanais: {
        whatsapp: canal === "whatsapp_web",
        email: false,
        manual: true,
        automatico: false,
      },
      updatedAt: serverTimestamp(),
    });

    try {
      await addDoc(collection(db, "notificacoes_historico"), {
        triggerId: "aniversario_paciente_manual",
        triggerName: `Parabéns Manual (${paciente.viaLabel})`,
        recipientEmail: paciente.email || null,
        recipientPhone: paciente.telefone || null,
        recipientName: paciente.nome,
        emailSent: false,
        whatsappSent: canal === "whatsapp_web",
        createdAt: serverTimestamp(),
      });
    } catch {
      // auditoria best-effort
    }

    return true;
  } catch (err) {
    console.warn("[birthdayReminderService] Erro ao marcar aniversário enviado:", err);
    return false;
  }
}

/**
 * Processa automaticamente os aniversariantes DO DIA ainda não felicitados no ano corrente,
 * com trava contra envios duplicados e cooldown para evitar repetição em falhas de conexão.
 */
export async function executarDisparoAutomaticoAniversariantes(
  listaAniversariantes: AniversariantePaciente[],
  options?: {
    profissionalNomeOverride?: string;
    refDate?: Date;
    ignoreCooldown?: boolean;
  }
): Promise<{
  dispatchedCount: number;
  attemptedCount: number;
  triggerInactive: boolean;
  sentPatients: AniversariantePaciente[];
}> {
  const refDate = options?.refDate || new Date();
  const triggers = await getNotificationTriggers();
  const trigger = triggers.find((t) => t.id === "aniversario_paciente");

  if (trigger && !trigger.active) {
    return {
      dispatchedCount: 0,
      attemptedCount: 0,
      triggerInactive: true,
      sentPatients: [],
    };
  }

  const elegiveisHoje = listaAniversariantes.filter((p) => {
    if (p.diasRestantes !== 0) return false;
    if (p.enviadoEsteAno) return false;
    const hasContact = Boolean(p.telefone || p.email);
    if (!hasContact) return false;
    if (!options?.ignoreCooldown && isInAttemptCooldown(p, refDate)) {
      return false;
    }
    return true;
  });

  if (elegiveisHoje.length === 0) {
    return {
      dispatchedCount: 0,
      attemptedCount: 0,
      triggerInactive: false,
      sentPatients: [],
    };
  }

  let dispatchedCount = 0;
  const sentPatients: AniversariantePaciente[] = [];

  for (const pac of elegiveisHoje) {
    markAttemptCooldown(pac, refDate);
    const res = await enviarMensagemAniversarioPaciente(pac, {
      profissionalNomeOverride: options?.profissionalNomeOverride,
      refDate,
    });
    if (res.success) {
      dispatchedCount++;
      sentPatients.push(pac);
    }
  }

  return {
    dispatchedCount,
    attemptedCount: elegiveisHoje.length,
    triggerInactive: false,
    sentPatients,
  };
}
