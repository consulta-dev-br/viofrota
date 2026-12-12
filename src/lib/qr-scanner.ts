import type { ReadResult, ReaderOptions } from "zxing-wasm/reader";

/**
 * Scanner de QR do viofrota — port do `client-qr-scanner` do consulta.dev.br
 * (Autofill): retries exaustivos com outros binarizadores e escalas para
 * fotos de documentos (fundos texturizados/guilloché e QRs densos), e payload
 * a partir dos **bytes brutos** (result.text corrompe payloads binários VIO).
 */

const ZXING_READER_WASM_URL = "/wasm/zxing_reader.wasm";

const readerOptions: ReaderOptions = {
  formats: ["QRCode"],
  maxNumberOfSymbols: 1,
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  textMode: "Plain",
};

const zxingOverrides = {
  locateFile(fileName: string, prefix: string) {
    return fileName.endsWith(".wasm") ? ZXING_READER_WASM_URL : `${prefix}${fileName}`;
  },
};

type ZxingReaderModule = typeof import("zxing-wasm/reader");
type QrReadResult = Pick<ReadResult, "bytes" | "format" | "isValid" | "symbology">;

let readerModulePromise: Promise<ZxingReaderModule> | null = null;

export function rawBytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function qrResultsToPayloadBase64(results: readonly QrReadResult[]): string | null {
  const qrResult = results.find(
    (result) =>
      result.isValid &&
      result.symbology === "QRCode" &&
      result.bytes instanceof Uint8Array &&
      result.bytes.byteLength > 0,
  );
  return qrResult ? rawBytesToBase64(qrResult.bytes) : null;
}

export async function warmQrScanner(): Promise<void> {
  if (!readerModulePromise) {
    const pending = import("zxing-wasm/reader").then(async (readerModule) => {
      await readerModule.prepareZXingModule({
        overrides: zxingOverrides,
        fireImmediately: true,
      });
      return readerModule;
    });
    readerModulePromise = pending.catch((error) => {
      readerModulePromise = null;
      throw error;
    });
  }
  await readerModulePromise;
}

function rescaleImageData(image: ImageData, scale: number): ImageData | null {
  if (typeof document === "undefined") return null;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  if (width === image.width && height === image.height) return null;
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = image.width;
  sourceCanvas.height = image.height;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const sourceContext = sourceCanvas.getContext("2d", { willReadFrequently: true });
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!sourceContext || !context) return null;
    sourceContext.putImageData(image, 0, 0);
    context.drawImage(sourceCanvas, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  } finally {
    sourceCanvas.width = 1;
    sourceCanvas.height = 1;
    canvas.width = 1;
    canvas.height = 1;
  }
}

export interface ScanQrPayloadOptions {
  /** Retries com binarizadores/escalas alternativos (fotos de documento). */
  exhaustive?: boolean;
}

export async function scanQrPayloadBase64(
  input: Blob | ArrayBuffer | Uint8Array | ImageData,
  options?: ScanQrPayloadOptions,
): Promise<string | null> {
  await warmQrScanner();
  const readerModule = await readerModulePromise!;
  const attempt = async (
    attemptInput: Blob | ArrayBuffer | Uint8Array | ImageData,
    binarizer: "LocalAverage" | "GlobalHistogram" | "FixedThreshold",
  ): Promise<string | null> => {
    const results = await readerModule.readBarcodes(attemptInput, { ...readerOptions, binarizer });
    return qrResultsToPayloadBase64(results);
  };

  const first = await attempt(input, "LocalAverage");
  if (first || !options?.exhaustive) return first;

  // Fotos de documentos: fundo guilloché e QR denso costumam exigir outro
  // binarizador ou escala do que o passe rápido de câmera.
  for (const binarizer of ["GlobalHistogram", "FixedThreshold"] as const) {
    const result = await attempt(input, binarizer);
    if (result) return result;
  }

  const image = input as ImageData;
  if (typeof image?.width !== "number" || typeof image?.height !== "number" || !image.data) return null;
  const scales = [0.5, ...(Math.max(image.width, image.height) < 1400 ? [2] : [])];
  for (const scale of scales) {
    const variant = rescaleImageData(image, scale);
    if (!variant) continue;
    for (const binarizer of ["LocalAverage", "GlobalHistogram"] as const) {
      const result = await attempt(variant, binarizer);
      if (result) return result;
    }
  }
  return null;
}
