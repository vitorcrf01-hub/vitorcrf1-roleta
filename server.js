```javascript
import express from "express";
import dotenv from "dotenv";
import fs from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "troque-esta-senha";
const DATA_FILE = path.join(__dirname, "data.json");

app.use(express.json({ limit: "30kb" }));
app.use(express.static(path.join(__dirname, "public")));

let state = {
  participants: [],
  eliminated: [],
  winner: null,
  round: 0,
  status: "registration"
};

async function loadState() {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    state = { ...state, ...parsed };
  } catch {
    await saveState();
  }
}

async function saveState() {
  await fs.writeFile(DATA_FILE, JSON.stringify(state, null, 2), "utf8");
}

function isAdmin(req) {
  const supplied = req.headers["x-admin-password"];

  if (typeof supplied !== "string") return false;

  const a = Buffer.from(supplied);
  const b = Buffer.from(ADMIN_PASSWORD);

  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) {
    return res.status(401).json({
      error: "Senha administrativa inválida."
    });
  }

  next();
}

function publicState() {
  return {
    participants: state.participants,
    eliminated: state.eliminated,
    winner: state.winner,
    round: state.round,
    status: state.status
  };
}

// Estado público utilizado pelo cadastro e painel.
app.get("/api/state", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(publicState());
});

// Cadastro de participantes.
app.post("/api/register", async (req, res) => {
  const nick = String(req.body?.nick || "")
    .trim()
    .replace(/\s+/g, " ");

  if (nick.length < 2 || nick.length > 24) {
    return res.status(400).json({
      error: "O nick precisa ter entre 2 e 24 caracteres."
    });
  }

  if (state.status !== "registration") {
    return res.status(409).json({
      error: "As inscrições estão encerradas no momento."
    });
  }

  const exists = state.participants.some(
    p => p.nick.toLocaleLowerCase("pt-BR") ===
         nick.toLocaleLowerCase("pt-BR")
  );

  if (exists) {
    return res.status(409).json({
      error: "Esse nick já está cadastrado."
    });
  }

  const participant = {
    id: crypto.randomUUID(),
    nick,
    registeredAt: new Date().toISOString()
  };

  state.participants.push(participant);

  await saveState();

  res.json({
    ok: true,
    participant
  });
});

// Verificação de senha administrativa.
app.post("/api/admin/check", (req, res) => {
  if (!isAdmin(req)) {
    return res.status(401).json({ ok: false });
  }

  res.json({ ok: true });
});

// Controle interno de inscrições.
app.post("/api/admin/registration", requireAdmin, async (req, res) => {
  const open = Boolean(req.body?.open);

  if (state.winner || state.status === "finished") {
    return res.status(409).json({
      error: "A rodada terminou. Reinicie para abrir novas inscrições."
    });
  }

  state.status = open ? "registration" : "ready";

  await saveState();

  res.json(publicState());
});

// Sorteio e eliminação de participante.
app.post("/api/admin/eliminate", requireAdmin, async (_req, res) => {
  if (state.status === "registration") {
    return res.status(409).json({
      error: "Feche as inscrições antes de iniciar a eliminação."
    });
  }

  if (state.winner || state.participants.length <= 1) {
    return res.status(409).json({
      error: "Não há participantes suficientes para outra eliminação."
    });
  }

  const index = crypto.randomInt(0, state.participants.length);
  const [removed] = state.participants.splice(index, 1);

  state.round += 1;

  state.eliminated.push({
    ...removed,
    round: state.round,
    eliminatedAt: new Date().toISOString()
  });

  if (state.participants.length === 1) {
    state.winner = state.participants[0];
    state.status = "finished";
  } else {
    state.status = "ready";
  }

  await saveState();

  res.json({
    eliminated: removed,
    ...publicState()
  });
});

// Reiniciar rodada.
app.post("/api/admin/reset", requireAdmin, async (_req, res) => {
  state = {
    participants: [],
    eliminated: [],
    winner: null,
    round: 0,
    status: "registration"
  };

  await saveState();

  res.json(publicState());
});

// Painel administrativo.
app.get("/admin", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

// Qualquer tentativa de acessar a antiga roleta pública
// será redirecionada para a página de inscrições.
app.get("/roleta", (_req, res) => {
  res.redirect("/");
});

await loadState();

app.listen(PORT, () => {
  console.log(`Vitorcrf1 Roleta rodando em http://localhost:${PORT}`);
});
```
