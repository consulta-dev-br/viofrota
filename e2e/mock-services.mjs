// Serviços fake para o E2E: API VIO (porta 4010), SMTP mínimo (4025)
// e controle HTTP (4026) para o teste ler o último OTP capturado.
import http from "node:http";
import net from "node:net";

const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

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
        photo_base64: body.include_photo_base64 ? PNG_1PX : null,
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
