import { doc, getDoc, setDoc, deleteDoc } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../lib/firebase";
import { EmpresaFaturaAnexo, FaturaHistoricoItem } from "../types/corporativo";

export const FATURA_ANEXO_COLLECTION = "empresa_fatura_anexos";
export const MAX_FATURA_PDF_BYTES = 550 * 1024; // ~550 KB binário (~735 KB em base64, abaixo de 1 MB)
export const MAX_FATURA_DATAURL_CHARS = 800_000;

export interface ProcessedFaturaFile {
  dataUrl: string;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  originalSizeBytes: number;
  compressed: boolean;
}

export function formatBytesCompact(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildFaturaAnexoDocId(
  empresaId: string,
  faturaId: string,
  tipo: "nf" | "comprovante"
): string {
  const safeEmp = (empresaId || "emp").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 42);
  const safeFat = (faturaId || "fat").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
  return `${safeEmp}__${safeFat}__${tipo}`.slice(0, 128);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Falha ao ler arquivo selecionado."));
      }
    };
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo selecionado."));
    reader.readAsDataURL(file);
  });
}

function compressImageToCompactDataUrl(file: File): Promise<{ dataUrl: string; mimeType: string; sizeBytes: number }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl);
        const maxDim = 1400;
        let width = img.naturalWidth || img.width || 1000;
        let height = img.naturalHeight || img.height || 1000;

        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Navegador não suporta processamento de imagem."));
          return;
        }

        // Fundo branco para evitar transparência preta caso seja PNG
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const qualities = [0.78, 0.64, 0.5, 0.38];
        let bestDataUrl = "";
        const targetMime = "image/jpeg";

        for (const q of qualities) {
          const candidate = canvas.toDataURL(targetMime, q);
          bestDataUrl = candidate;
          if (candidate.length <= 320_000) {
            break;
          }
        }

        if (!bestDataUrl || bestDataUrl.length > MAX_FATURA_DATAURL_CHARS) {
          // Reduz dimensões extras caso a imagem seja extremamente densa
          const smallCanvas = document.createElement("canvas");
          smallCanvas.width = Math.max(1, Math.round(canvas.width * 0.65));
          smallCanvas.height = Math.max(1, Math.round(canvas.height * 0.65));
          const sCtx = smallCanvas.getContext("2d");
          if (sCtx) {
            sCtx.fillStyle = "#ffffff";
            sCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
            sCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
            bestDataUrl = smallCanvas.toDataURL(targetMime, 0.55);
          }
        }

        const approxBytes = Math.round(((bestDataUrl.split(",")[1] || "").length * 3) / 4);
        resolve({
          dataUrl: bestDataUrl,
          mimeType: targetMime,
          sizeBytes: approxBytes,
        });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Não foi possível carregar a imagem para compressão."));
    };
    img.src = objectUrl;
  });
}

export async function processarArquivoFaturaAnexo(file: File): Promise<ProcessedFaturaFile> {
  const mime = (file.type || "").toLowerCase();
  const isImage = mime.startsWith("image/");
  const isPdf = mime === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

  if (!isImage && !isPdf) {
    throw new Error("Formato não suportado. Envie PDF, JPG, PNG ou WEBP.");
  }

  if (isImage) {
    const compressed = await compressImageToCompactDataUrl(file);
    if (compressed.dataUrl.length > MAX_FATURA_DATAURL_CHARS) {
      throw new Error("A imagem ainda ficou muito pesada após compressão. Utilize a opção de Link Externo.");
    }
    const baseName = file.name.replace(/\.[^.]+$/, "") || "comprovante";
    return {
      dataUrl: compressed.dataUrl,
      mimeType: compressed.mimeType,
      fileName: `${baseName}.jpg`,
      sizeBytes: compressed.sizeBytes,
      originalSizeBytes: file.size,
      compressed: true,
    };
  }

  // PDF
  if (file.size > MAX_FATURA_PDF_BYTES) {
    throw new Error(
      `PDF acima de ${formatBytesCompact(MAX_FATURA_PDF_BYTES)} (enviado: ${formatBytesCompact(file.size)}). Para economizar armazenamento, envie um print/imagem ou use a opção Link Externo / Dados da Transação.`
    );
  }

  const dataUrl = await readFileAsDataUrl(file);
  if (dataUrl.length > MAX_FATURA_DATAURL_CHARS) {
    throw new Error("O PDF excede o limite compacto permitido. Utilize a opção Link Externo ou print em imagem.");
  }

  return {
    dataUrl,
    mimeType: "application/pdf",
    fileName: file.name || "documento.pdf",
    sizeBytes: file.size,
    originalSizeBytes: file.size,
    compressed: false,
  };
}

export async function salvarFaturaAnexoFirestore(params: {
  empresaId: string;
  faturaId: string;
  competencia: string;
  tipo: "nf" | "comprovante";
  file: ProcessedFaturaFile;
  uploadedBy?: string;
}): Promise<string> {
  const docId = buildFaturaAnexoDocId(params.empresaId, params.faturaId, params.tipo);
  const payload: Omit<EmpresaFaturaAnexo, "id"> = {
    empresaId: params.empresaId.slice(0, 128),
    faturaId: params.faturaId.slice(0, 128),
    competencia: (params.competencia || "").slice(0, 40),
    tipo: params.tipo,
    fileName: (params.file.fileName || "anexo").slice(0, 200),
    mimeType: (params.file.mimeType || "application/octet-stream").slice(0, 100),
    sizeBytes: Math.max(1, Math.round(params.file.sizeBytes || 0)),
    dataUrl: params.file.dataUrl,
    uploadedBy: (params.uploadedBy || "Sistema").slice(0, 150),
    createdAt: new Date().toISOString().slice(0, 50),
  };

  try {
    await setDoc(doc(db, FATURA_ANEXO_COLLECTION, docId), payload);
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${FATURA_ANEXO_COLLECTION}/${docId}`);
    throw error;
  }
}

export async function removerAnexoFaturaFirestore(anexoId?: string | null): Promise<void> {
  if (!anexoId) return;
  try {
    await deleteDoc(doc(db, FATURA_ANEXO_COLLECTION, anexoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${FATURA_ANEXO_COLLECTION}/${anexoId}`);
  }
}

export async function abrirOuBaixarAnexoFatura(params: {
  anexoId?: string | null;
  fallbackUrl?: string | null;
  fileName?: string | null;
  download?: boolean;
}): Promise<void> {
  const { anexoId, fallbackUrl, fileName, download } = params;

  if (anexoId) {
    let snap;
    try {
      snap = await getDoc(doc(db, FATURA_ANEXO_COLLECTION, anexoId));
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `${FATURA_ANEXO_COLLECTION}/${anexoId}`);
      return;
    }

    if (snap.exists()) {
      const data = snap.data() as EmpresaFaturaAnexo;
      if (data?.dataUrl) {
        const res = await fetch(data.dataUrl);
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);

        if (download) {
          const link = document.createElement("a");
          link.href = blobUrl;
          link.download = fileName || data.fileName || "documento";
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        } else {
          window.open(blobUrl, "_blank", "noopener,noreferrer");
        }
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
        return;
      }
    }
  }

  if (fallbackUrl) {
    window.open(fallbackUrl, "_blank", "noopener,noreferrer");
    return;
  }

  throw new Error("Arquivo não encontrado ou já foi removido após conferência.");
}

export function getHistoricoFaturasEmpresa(empresa: any): FaturaHistoricoItem[] {
  const list =
    (Array.isArray(empresa?.faturamentoConfig?.historicoFaturas) &&
      empresa.faturamentoConfig.historicoFaturas.length > 0
      ? empresa.faturamentoConfig.historicoFaturas
      : empresa?.historicoFaturas) || [];
  return Array.isArray(list) ? list : [];
}

export function isFaturaComNfPendente(fat: FaturaHistoricoItem): boolean {
  if (!fat || fat.status === "cancelado") return false;
  if (fat.nfStatus === "dispensada" || fat.nfStatus === "emitida") return false;
  if (fat.nfUrl || fat.nfAnexoId) return false;
  return fat.nfStatus === "pendente_emissao";
}

export function isFaturaComComprovantePendenteConferencia(fat: FaturaHistoricoItem): boolean {
  if (!fat || fat.status === "cancelado" || fat.status === "pago") return false;
  return fat.comprovanteStatus === "enviado";
}
