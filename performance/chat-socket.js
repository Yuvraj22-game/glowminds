import ws from "k6/ws";
import { check } from "k6";
import { Counter, Trend } from "k6/metrics";

const completedReplies = new Counter("glowminds_load_replies");
const failedReplies = new Counter("glowminds_load_failures");
const replyDuration = new Trend("glowminds_reply_duration_ms", true);
const target = (__ENV.LOAD_TARGET || "http://localhost:3000").replace(
  /^http/,
  "ws",
);
const socketUrl = `${target}/socket.io/?EIO=4&transport=websocket`;

export const options = {
  vus: Number(__ENV.VUS || 10),
  iterations: Number(__ENV.ITERATIONS || 40),
  thresholds: {
    checks: ["rate==1"],
    glowminds_load_failures: ["count==0"],
  },
};

function uuid(seed) {
  const prefix = (seed >>> 0).toString(16).padStart(8, "0");
  return `${prefix}-0000-4000-8000-000000000000`;
}

export default function () {
  const sessionId = uuid(__VU);
  const requestId = uuid(__VU * 100000 + __ITER + 1);
  const startedAt = Date.now();
  let completed = false;

  const response = ws.connect(socketUrl, {}, (socket) => {
    socket.on("message", (frame) => {
      const packet = String(frame);
      if (packet.startsWith("0")) {
        socket.send(`40${JSON.stringify({ sessionId })}`);
        return;
      }
      if (packet === "2") {
        socket.send("3");
        return;
      }
      if (packet.startsWith("40")) {
        socket.send(
          `42${JSON.stringify([
            "chat:send",
            { requestId, text: "load-test wellness check-in" },
          ])}`,
        );
        return;
      }
      if (!packet.startsWith("42")) {
        return;
      }

      let event;
      try {
        event = JSON.parse(packet.slice(2));
      } catch {
        failedReplies.add(1);
        socket.close();
        return;
      }
      if (event[0] === "bot:done" && event[1]?.requestId === requestId) {
        completed = true;
        completedReplies.add(1);
        replyDuration.add(Date.now() - startedAt);
        check(event[1].message, {
          "received a persisted mock reply": (message) =>
            message?.content === "Mock wellness response.",
        });
        socket.close();
      } else if (event[0] === "bot:error") {
        failedReplies.add(1);
        socket.close();
      }
    });

    socket.setTimeout(() => {
      if (!completed) {
        failedReplies.add(1);
        socket.close();
      }
    }, 30000);
  });

  check(response, {
    "socket upgraded": (result) => result && result.status === 101,
  });
  if (!response || response.status !== 101) {
    failedReplies.add(1);
  }
}
