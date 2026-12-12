#!/usr/bin/env bash
# Gera certificado autoassinado para localhost (dev HTTPS do Autofill).
# Não usa mkcert/CA do sistema: o navegador mostra aviso na 1ª visita —
# a origem continua https://localhost:3000 para o projeto Autofill.
set -euo pipefail
mkdir -p certificates
if [ ! -f certificates/localhost.pem ] || [ ! -f certificates/localhost-key.pem ]; then
  openssl req -x509 -newkey rsa:2048 \
    -keyout certificates/localhost-key.pem \
    -out certificates/localhost.pem \
    -days 365 -nodes -subj "/CN=localhost" \
    -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" >/dev/null 2>&1
  echo "[dev:https] certificado localhost gerado em certificates/"
fi
