"use client";

import { useCallback, useRef, useState } from "react";

interface Props {
  label?: string;
  onPayload: (payloadBase64: string) => void;
  disabled?: boolean;
}

/**
 * Captura o QR Code de uma imagem (arquivo ou câmera do celular)
 * e devolve o payload em Base64 — pronta para enviar à API.
 * Decodificação local no navegador com zxing-wasm (nada sai daqui).
 */
export default function QrCapture({ label = "Enviar foto/QR Code", onPayload, disabled }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  const decode = useCallback(
    async (file: File) => {
      setBusy(true);
      setError(null);
      setFileName(file.name);
      try {
        // Scanner portado do Autofill (consulta.dev.br): retries exaustivos
        // com outros binarizadores/escalas + bytes brutos do payload.
        const { scanQrPayloadBase64 } = await import("@/lib/qr-scanner");
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("canvas indisponível");
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const payloadBase64 = await scanQrPayloadBase64(imageData, { exhaustive: true });
        if (!payloadBase64) {
          setError("Nenhum QR Code encontrado na imagem. Tente uma foto mais nítida.");
          return;
        }
        onPayload(payloadBase64);
      } catch (err) {
        console.error("[qr] falha na decodificação", err);
        setError("Não foi possível ler a imagem. Envie PNG ou JPG nítido.");
      } finally {
        setBusy(false);
      }
    },
    [onPayload],
  );

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void decode(file);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => inputRef.current?.click()}
        className="w-full rounded-xl border border-dashed border-border bg-muted/50 px-4 py-6 text-sm font-semibold transition hover:bg-muted disabled:opacity-50"
      >
        {busy ? "Lendo QR Code..." : `📷 ${label}`}
      </button>
      {fileName && !busy && (
        <p className="text-xs text-muted-foreground">
          {error ? `⚠️ ${error}` : `✓ ${fileName} — QR Code lido com sucesso`}
        </p>
      )}
      {error && busy === false && fileName === null && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
