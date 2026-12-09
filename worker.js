
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname !== "/api/chat") {
      return Response.json({
        name: "N62 SC Casino Chat",
        status: "online"
      });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket required", {
        status: 426
      });
    }

    const id = env.CHAT_ROOM.idFromName("global-room");
    const room = env.CHAT_ROOM.get(id);

    return room.fetch(request);
  }
};

export class n62_sc_casino_ChatRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.lastSent = new WeakMap();
  }

  async fetch(request) {
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    this.ctx.acceptWebSocket(server);

    const stored = await this.ctx.storage.list({
      prefix: "msg:",
      reverse: true,
      limit: 50
    });

    server.send(JSON.stringify({
      type: "history",
      messages: [...stored.values()].reverse()
    }));

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }

  async webSocketMessage(socket, raw) {
    let data;

    try {
      data = JSON.parse(raw);
    } catch {
      return;
    }

    if (data.type !== "chat") return;

    const now = Date.now();

    if (now - (this.lastSent.get(socket) || 0) < 700) {
      return;
    }

    const name = String(data.name || "Игрок")
      .replace(/[<>]/g, "")
      .trim()
      .slice(0, 20) || "Игрок";

    const text = String(data.text || "")
      .trim()
      .slice(0, 300);

    if (!text) return;

    this.lastSent.set(socket, now);

    const message = {
      name,
      text,
      time: now
    };

    const key =
      "msg:" +
      String(now).padStart(16, "0") +
      ":" +
      crypto.randomUUID();

    await this.ctx.storage.put(key, message);

    const stored = await this.ctx.storage.list({
      prefix: "msg:",
      reverse: true
    });

    const oldKeys = [...stored.keys()].slice(50);

    if (oldKeys.length) {
      await this.ctx.storage.delete(oldKeys);
    }

    const payload = JSON.stringify({
      type: "message",
      ...message
    });

    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // Соединение могло закрыться.
      }
    }
  }

  async webSocketClose(socket) {
    this.lastSent.delete(socket);
  }

  async webSocketError(socket) {
    this.lastSent.delete(socket);
  }
}
