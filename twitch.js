// Twitch とつなぐ部分（EventSub という、Twitch の出来事をリアルタイムで受け取る仕組みを使う）
// 家の Streamer.bot の代わりに、フォロー・サブスク・ビッツ・レイド・チャンネルポイント・チャットを受け取る。
//
// 使い方：twitchConnect({ clientId, token, onEvent, onStatus })
//   onEvent({ kind, ... }) に、次の形で届く
//     { kind: "follow", user }
//     { kind: "sub", user }               … 新規サブスク・再サブスク・ギフト（ギフトは贈った回数ぶん1回）
//     { kind: "cheer", user, bits }
//     { kind: "raid", user, viewers }
//     { kind: "reward", user, title, input } … チャンネルポイントの引き換え（input はセリフなどの入力文）
//     { kind: "chat", user, isBroadcaster, isMod, text }
"use strict";

(function () {
  const WS_URL = "wss://eventsub.wss.twitch.tv/ws";
  const API = "https://api.twitch.tv/helix";

  window.twitchConnect = function ({ clientId, token, onEvent, onStatus }) {
    const status = s => { try { onStatus && onStatus(s); } catch (e) { console.error(e); } };
    const headers = { "Authorization": "Bearer " + token, "Client-Id": clientId, "Content-Type": "application/json" };
    let me = null;            // 自分（配信者）の Twitch の番号
    let ws = null, keepaliveTimer = null, keepaliveSec = 30, retry = 0;
    const seen = new Set();   // 同じ知らせを2回受けたときに2回出さないため

    async function api(path, opts = {}) {
      const r = await fetch(API + path, { ...opts, headers });
      if (r.status === 401) throw new Error("ログインの期限切れ");
      if (!r.ok && r.status !== 409) throw new Error(path + " " + r.status + " " + await r.text());
      return r.status === 204 ? null : r.json().catch(() => null);
    }

    async function subscribe(sessionId) {
      const b = me;
      const list = [
        ["channel.follow", "2", { broadcaster_user_id: b, moderator_user_id: b }],
        ["channel.subscribe", "1", { broadcaster_user_id: b }],
        ["channel.subscription.message", "1", { broadcaster_user_id: b }],
        ["channel.subscription.gift", "1", { broadcaster_user_id: b }],
        ["channel.cheer", "1", { broadcaster_user_id: b }],
        ["channel.raid", "1", { to_broadcaster_user_id: b }],
        ["channel.channel_points_custom_reward_redemption.add", "1", { broadcaster_user_id: b }],
        ["channel.chat.message", "1", { broadcaster_user_id: b, user_id: b }],
      ];
      const failed = [];
      for (const [type, version, condition] of list) {
        try {
          await api("/eventsub/subscriptions", { method: "POST", body: JSON.stringify(
            { type, version, condition, transport: { method: "websocket", session_id: sessionId } }) });
        } catch (e) { console.error(e); failed.push(type); if (String(e.message).includes("期限切れ")) throw e; }
      }
      return failed;
    }

    function handle(type, ev) {
      switch (type) {
        case "channel.follow": return onEvent({ kind: "follow", user: ev.user_name });
        case "channel.subscribe":
          if (ev.is_gift) return;  // ギフトでもらった人の分は、channel.subscription.gift で1回だけ出す
          return onEvent({ kind: "sub", user: ev.user_name });
        case "channel.subscription.message": return onEvent({ kind: "sub", user: ev.user_name });
        case "channel.subscription.gift": return onEvent({ kind: "sub", user: ev.user_name || "匿名" });
        case "channel.cheer": return onEvent({ kind: "cheer", user: ev.user_name || "匿名", bits: ev.bits });
        case "channel.raid": return onEvent({ kind: "raid", user: ev.from_broadcaster_user_name, viewers: ev.viewers });
        case "channel.channel_points_custom_reward_redemption.add":
          return onEvent({ kind: "reward", user: ev.user_name, title: ev.reward.title, input: ev.user_input || "" });
        case "channel.chat.message": {
          const badges = (ev.badges || []).map(x => x.set_id);
          return onEvent({ kind: "chat", user: ev.chatter_user_name, text: (ev.message && ev.message.text) || "",
                           isBroadcaster: ev.chatter_user_id === me, isMod: badges.includes("moderator") });
        }
      }
    }

    function armKeepalive() {
      clearTimeout(keepaliveTimer);
      // 決まった時間なにも来なければ、つながりが切れたとみなしてつなぎ直す
      keepaliveTimer = setTimeout(() => { status("つなぎ直しています…"); try { ws.close(); } catch (e) {} }, (keepaliveSec + 10) * 1000);
    }

    function open(url, isReconnect) {
      const sock = new WebSocket(url);
      sock.onmessage = async msg => {
        let data;
        try { data = JSON.parse(msg.data); } catch (e) { return; }
        const mt = data.metadata && data.metadata.message_type;
        if (sock !== ws && mt !== "session_welcome") return;
        armKeepalive();
        if (mt === "session_welcome") {
          const old = ws;
          ws = sock;
          keepaliveSec = data.payload.session.keepalive_timeout_seconds || 30;
          armKeepalive();
          if (isReconnect) { try { old && old.close(); } catch (e) {} status("つながっています"); retry = 0; return; }
          try {
            const failed = await subscribe(data.payload.session.id);
            retry = 0;
            status(failed.length ? "つながりました（一部受け取れません: " + failed.join(", ") + "）" : "つながっています");
          } catch (e) { status("つなげません: " + e.message); }
        } else if (mt === "notification") {
          const id = data.metadata.message_id;
          if (seen.has(id)) return;
          seen.add(id);
          if (seen.size > 500) seen.delete(seen.values().next().value);
          try { handle(data.payload.subscription.type, data.payload.event); } catch (e) { console.error(e); }
        } else if (mt === "session_reconnect") {
          open(data.payload.session.reconnect_url, true);   // 新しい方につながったら古い方を閉じる
        } else if (mt === "revocation") {
          status("受け取りが止められました: " + data.payload.subscription.type);
        }
      };
      sock.onclose = () => {
        if (sock !== ws) return;
        clearTimeout(keepaliveTimer);
        retry++;
        const wait = Math.min(30, 2 ** Math.min(retry, 5));
        status("切れました。" + wait + "秒後につなぎ直します");
        setTimeout(() => open(WS_URL, false), wait * 1000);
      };
      if (!ws) ws = sock;
    }

    (async () => {
      if (!clientId) { status("config.js に Client ID が入っていません"); return; }
      if (!token) { status("ログインしていません（login.html でアドレスを作ってください）"); return; }
      try {
        const r = await api("/users");
        me = r.data[0].id;
        status(r.data[0].display_name + " としてつないでいます…");
        open(WS_URL, false);
      } catch (e) { status("つなげません: " + e.message); }
    })();
  };
})();
