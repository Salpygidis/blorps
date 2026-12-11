export function attachSockets(io, rooms) {
  io.on("connection", (socket) => {
    safeOn(socket, "room:create", (payload, cb) => {
      const { room, player, error } = rooms.create(socket, payload);
      if (error) return ack(cb, { error });
      ack(cb, joinedPayload(room, player));
      rooms.broadcast(room);
    });

    safeOn(socket, "room:join", (payload, cb) => {
      const result = rooms.join(socket, payload);
      if (result.error) return ack(cb, { error: result.error });
      ack(cb, joinedPayload(result.room, result.player));
      rooms.broadcast(result.room);
    });

    safeOn(socket, "room:rejoin", (payload, cb) => {
      const result = rooms.rejoin(socket, payload);
      if (result.error) return ack(cb, { error: result.error });
      ack(cb, joinedPayload(result.room, result.player));
      rooms.broadcast(result.room);
    });

    safeOn(socket, "room:start", (_payload, cb) => {
      const result = rooms.start(socket);
      if (result.error) return ack(cb, { error: result.error });
      ack(cb, { ok: true });
      rooms.broadcast(result.room, result.room.game?.events || []);
    });

    safeOn(socket, "room:bots", (payload, cb) => {
      const result = rooms.setBots(socket, payload);
      if (result.error) return ack(cb, { error: result.error });
      ack(cb, { ok: true, count: result.room.lobby.filter((p) => p.isBot).length });
      rooms.broadcast(result.room);
    });

    safeOn(socket, "room:again", (_payload, cb) => {
      const result = rooms.again(socket);
      if (result.error) return ack(cb, { error: result.error });
      ack(cb, { ok: true });
      rooms.broadcast(result.room, result.room.game?.events || []);
    });

    safeOn(socket, "game:hex", (payload, cb) => {
      const { q, r } = payload;
      const { room, result, error } = rooms.act(socket, (game, id) =>
        game.clickHex(id, Number(q), Number(r))
      );
      if (error) return ack(cb, { error });
      if (result && !result.ok) return ack(cb, { error: result.error });
      ack(cb, { ok: true });
      rooms.broadcast(room, room.game.events);
    });

    safeOn(socket, "game:contact", (payload, cb) => {
      const { room, result, error } = rooms.act(socket, (game, id) =>
        game.chooseContact(id, payload.action)
      );
      if (error) return ack(cb, { error });
      if (result && !result.ok) return ack(cb, { error: result.error });
      ack(cb, { ok: true });
      rooms.broadcast(room, room.game.events);
    });

    safeOn(socket, "game:ack", (_payload, cb) => {
      const { room, result, error } = rooms.act(socket, (game, id) =>
        game.ackUpgrade(id)
      );
      if (error) return ack(cb, { error });
      if (result && !result.ok) return ack(cb, { error: result.error });
      ack(cb, { ok: true });
      rooms.broadcast(room, room.game.events);
    });

    safeOn(socket, "game:endTurn", (_payload, cb) => {
      const { room, result, error } = rooms.act(socket, (game, id) =>
        game.skipTurn(id)
      );
      if (error) return ack(cb, { error });
      if (result && !result.ok) return ack(cb, { error: result.error });
      ack(cb, { ok: true });
      rooms.broadcast(room, room.game.events);
    });

    socket.on("disconnect", () => {
      rooms.disconnect(socket);
    });
  });
}

function safeOn(socket, event, handler) {
  socket.on(event, (rawPayload, rawCb) => {
    const [payload, cb] = normalizeArgs(rawPayload, rawCb);
    if (!allowEvent(socket, cb)) return;
    try {
      handler(payload, cb);
    } catch (err) {
      console.error(`${event} failed`, err);
      ack(cb, { error: "Something went wrong." });
    }
  });
}

/** Per-socket soft rate limit so one client cannot flood room/game events. */
const RATE = {
  windowMs: 1000,
  max: 40,
};
const rates = new WeakMap();

function allowEvent(socket, cb) {
  let bucket = rates.get(socket);
  const now = Date.now();
  if (!bucket || now - bucket.start >= RATE.windowMs) {
    bucket = { start: now, count: 0 };
    rates.set(socket, bucket);
  }
  bucket.count += 1;
  if (bucket.count > RATE.max) {
    ack(cb, { error: "Too many requests. Slow down a bit." });
    return false;
  }
  return true;
}

function normalizeArgs(payload, cb) {
  if (typeof payload === "function") return [{}, payload];
  const data =
    payload != null && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  return [data, typeof cb === "function" ? cb : undefined];
}

function joinedPayload(room, player) {
  return {
    playerId: player.id,
    seatToken: player.seatToken,
    code: room.code,
    isHost: player.id === room.hostId,
    isSpectator: !!player.isSpectator,
    name: player.name,
  };
}

function ack(cb, payload) {
  if (typeof cb === "function") cb(payload);
}
