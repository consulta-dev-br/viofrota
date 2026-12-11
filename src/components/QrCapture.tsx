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
        const { readBarcodes } = await import("zxing-wasm/reader");
        const results = await readBarcodes(file, { formats: ["QRCode"] });
        const result = results[0];
        if (!result) {
          setError("Nenhum QR Code encontrado na imagem. Tente uma foto mais nítida.");
          return;
        }
        // Base64 do BYTES do QR (payload), como espera a API
        const bytes = new TextEncoder().encode(result.text);
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        onPayload(btoa(binary));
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
