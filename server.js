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
const PUBLIC_DIR = path.join(__dirname, "public");

// Render utiliza proxy. Confia no proxy imediatamente anterior.
app.set("trust proxy", 1);

app.use(express.json({ limit: "30kb" }));
app.use(express.static(PUBLIC_DIR));

let state = {
  participants: [],
  eliminated: [],
  winner: null,
  round: 0,
  status: "registration",
  registeredIps: []
};

// Cria uma identificação protegida do IP.
function hashIp(ip) {
  return crypto
    .createHash("sha256")
    .update(String(ip).trim())
    .digest("hex");
}

// Obtém o IP informado pelo Express.
function getClientIp(req) {
  return req.ip || req.socket.remoteAddress || "";
}

async function loadState() {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);

    state = {
      participants: Array.isArray(parsed.participants)
        ? parsed.participants : [],
      eliminated: Array.isArray(parsed.eliminated)
        ? parsed.eliminated : [],
      winner: parsed.winner || null,
      round: Number(parsed.round) || 0,
      status: parsed.status || "registration",
      registeredIps: Array.isArray(parsed.registeredIps)
        ? parsed.registeredIps : []
    };

  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Erro ao carregar data.json:", error);
    }

    await saveState();
  }
}

async function saveState() {
  await fs.writeFile(
    DATA_FILE,
    JSON.stringify(state, null, 2),
    "utf8"
  );
}

function isAdmin(req) {
  const supplied = req.headers["x-admin-password"];

  if (typeof supplied !== "string") {
    return false;
  }

  const a = Buffer.from(supplied);
  const b = Buffer.from(ADMIN_PASSWORD);

  return (
    a.length === b.length &&
    crypto.timingSafeEqual(a, b)
  );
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

app.get("/api/state", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(publicState());
});

app.post("/api/register", async (req, res) => {
  try {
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

    // Identifica o IP e gera seu hash.
    const clientIp = getClientIp(req);

    if (!clientIp) {
      return res.status(400).json({
        error: "Não foi possível identificar sua conexão."
      });
    }

    const ipHash = hashIp(clientIp);

    // Impede mais de um cadastro pelo mesmo IP.
    if (state.registeredIps.includes(ipHash)) {
      return res.status(409).json({
        error: "Você já realizou seu cadastro! Não é permitido cadastrar mais de um participante."
      });
    }

    const exists = state.participants.some(
      p =>
        p.nick.toLocaleLowerCase("pt-BR") ===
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

    // Registra o IP mesmo se o participante for eliminado.
    state.registeredIps.push(ipHash);

    await saveState();

    return res.json({
      ok: true,
      participant
    });

  } catch (error) {
    console.error("Erro no cadastro:", error);

    return res.status(500).json({
      error: "Erro interno ao realizar cadastro."
    });
  }
});

app.post("/api/admin/check", (req, res) => {
  if (!isAdmin(req)) {
    return res.status(401).json({
      ok: false
    });
  }

  return res.json({
    ok: true
  });
});

app.post(
  "/api/admin/registration",
  requireAdmin,
  async (req, res) => {
    try {
      const open = Boolean(req.body?.open);

      if (state.winner || state.status === "finished") {
        return res.status(409).json({
          error: "A rodada terminou. Reinicie para abrir novas inscrições."
        });
      }

      state.status = open ? "registration" : "ready";

      await saveState();

      return res.json(publicState());

    } catch (error) {
      console.error("Erro ao alterar inscrições:", error);

      return res.status(500).json({
        error: "Não foi possível alterar as inscrições."
      });
    }
  }
);

app.post(
  "/api/admin/eliminate",
  requireAdmin,
  async (req, res) => {
    try {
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

      const participantId = req.body?.participantId;

      if (!participantId || typeof participantId !== "string") {
        return res.status(400).json({
          error: "ID do participante não informado."
        });
      }

      const index = state.participants.findIndex(
        p => p.id === participantId
      );

      if (index === -1) {
        return res.status(409).json({
          error: "O participante apontado não está mais na rodada."
        });
      }

      const removed = state.participants.splice(index, 1)[0];

      state.round += 1;

      const eliminatedParticipant = {
        ...removed,
        round: state.round,
        eliminatedAt: new Date().toISOString()
      };

      state.eliminated.push(eliminatedParticipant);

      if (state.participants.length === 1) {
        state.winner = state.participants[0];
        state.status = "finished";
      } else {
        state.status = "ready";
      }

      await saveState();

      return res.json({
        ok: true,
        eliminated: eliminatedParticipant,
        eliminatedNick: eliminatedParticipant.nick,
        ...publicState()
      });

    } catch (error) {
      console.error("Erro na eliminação:", error);

      return res.status(500).json({
        error: "Não foi possível realizar a eliminação."
      });
    }
  }
);

app.post(
  "/api/admin/reset",
  requireAdmin,
  async (_req, res) => {
    try {
      state = {
        participants: [],
        eliminated: [],
        winner: null,
        round: 0,
        status: "registration",
        registeredIps: []
      };

      await saveState();

      return res.json(publicState());

    } catch (error) {
      console.error("Erro ao resetar rodada:", error);

      return res.status(500).json({
        error: "Não foi possível resetar a rodada."
      });
    }
  }
);

app.get("/admin", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "admin.html"));
});

app.get("/roleta", (_req, res) => {
  res.redirect("/");
});

await loadState();

app.listen(PORT, () => {
  console.log(
    "Vitorcrf1 Roleta rodando em http://localhost:" + PORT
  );
});
