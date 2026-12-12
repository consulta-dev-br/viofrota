// Serviços fake para o E2E: API VIO (porta 4010), SMTP mínimo (4025)
// e controle HTTP (4026) para o teste ler o último OTP capturado.
import http from "node:http";
import net from "node:net";

// Foto mock visível (gradiente + silhueta) — PNG 240x300 em base64.
const PNG_PHOTO =
  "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";

function validadeDinamica(dias) {
  const d = new Date(Date.now() + dias * 86_400_000);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

// ── API VIO fake ──────────────────────────────────────
const vio = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    let body = {};
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch { /* corpo vazio */ }
    const marker = Buffer.from(body.payload_base64 || "", "base64").toString("utf8");
    const vencendo = marker.includes("VENCENDO");
    res.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        success: true,
        data: {
          nome: "Maria E2E",
          cpf: "529.982.247-25",
          data_nascimento: "15/03/1990",
          registro: "12345678900",
          categoria: "B",
          validade: vencendo ? validadeDinamica(30) : validadeDinamica(900),
        },
        metadata: { template_id: "cnh-e2e", template_name: "CNH Digital" },
        photo_base64: body.include_photo_base64 ? PNG_PHOTO : null,
      }),
    );
  });
});

// ── SMTP mínimo (captura mensagens e extrai o OTP) ───
let lastCode = null;
let lastMessage = "";
const smtp = net.createServer((socket) => {
  socket.write("220 mock-smtp ready\r\n");
  let inData = false;
  let buffer = "";
  socket.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    if (inData) {
      if (buffer.includes("\r\n.\r\n")) {
        lastMessage = buffer;
        const match = /\b(\d{6})\b/.exec(buffer.split("Seu código")[1] || buffer);
        lastCode = match ? match[1] : null;
        buffer = "";
        inData = false;
        socket.write("250 OK queued\r\n");
      }
      return;
    }
    const lines = buffer.split("\r\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const cmd = line.split(" ")[0].toUpperCase();
      if (cmd === "EHLO" || cmd === "HELO") socket.write("250 mock-smtp\r\n");
      else if (cmd === "MAIL" || cmd === "RCPT") socket.write("250 OK\r\n");
      else if (cmd === "DATA") {
        inData = true;
        socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
      } else if (cmd === "QUIT") socket.end("221 Bye\r\n");
      else if (cmd === "RSET") socket.write("250 OK\r\n");
      else socket.write("250 OK\r\n");
    }
  });
});

// ── Controle ──────────────────────────────────────────
const control = http.createServer((req, res) => {
  if (req.url === "/last-code") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ code: lastCode, message: lastMessage.slice(0, 500) }));
  } else if (req.url === "/health") {
    res.writeHead(200).end("ok");
  } else {
    res.writeHead(404).end();
  }
});

await Promise.all([
  new Promise((r) => vio.listen(4010, "127.0.0.1", r)),
  new Promise((r) => smtp.listen(4025, "127.0.0.1", r)),
  new Promise((r) => control.listen(4026, "127.0.0.1", r)),
]);
console.log("[e2e-mocks] vio:4010 smtp:4025 control:4026 prontos");
