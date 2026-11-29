import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { FormEvent } from "react";
import { io, type Socket } from "socket.io-client";
import type {
  ChatMessageDto,
  ClientToServerEvents,
  ServerToClientEvents,
} from "../../shared/events";

type ViewMessage = ChatMessageDto & {
  requestId?: string;
  pending?: boolean;
  failed?: boolean;
};
type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "offline";
type MessagePage = { messages: ChatMessageDto[]; nextCursor: string | null };

const SESSION_STORAGE_KEY = "glowminds-session-id";
const THEME_STORAGE_KEY = "glowminds-theme";
const API_BASE = import.meta.env.VITE_API_URL ?? "";
const AdminDashboard = lazy(() => import("./AdminDashboard"));

function createUuid() {
  return window.crypto.randomUUID();
}

function getStoredSessionId() {
  try {
    const stored = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (
      stored &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        stored,
      )
    ) {
      return stored;
    }
    const sessionId = createUuid();
    window.localStorage.setItem(SESSION_STORAGE_KEY, sessionId);
    return sessionId;
  } catch {
    return createUuid();
  }
}

function getStoredTheme(): "light" | "dark" {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

function createSocket(sessionId: string) {
  return io(API_BASE || window.location.origin, {
    auth: { sessionId },
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
  }) as Socket<ServerToClientEvents, ClientToServerEvents>;
}

function ChatApp() {
  const [sessionId, setSessionId] = useState(getStoredSessionId);
  const [messages, setMessages] = useState<ViewMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [theme, setTheme] = useState<"light" | "dark">(getStoredTheme);
  const [errorNotice, setErrorNotice] = useState("");
  const messageEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const socket = useMemo(() => createSocket(sessionId), [sessionId]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // The selected theme remains available for this page session.
    }
  }, [theme]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(
      `${API_BASE}/api/sessions/${encodeURIComponent(sessionId)}/messages?limit=100`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Could not load conversation history.");
        }
        return (await response.json()) as MessagePage;
      })
      .then((page) =>
        setMessages((current) => {
          const merged = new Map(
            page.messages.map((message) => [message.id, message]),
          );
          for (const message of current) {
            if (!merged.has(message.id)) {
              merged.set(message.id, message);
            }
          }
          return [...merged.values()];
        }),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setErrorNotice(
            error instanceof Error
              ? error.message
              : "Could not load conversation history.",
          );
        }
      });

    return () => controller.abort();
  }, [sessionId]);

  useEffect(() => {
    const handleConnect = () => {
      setStatus("connected");
      setErrorNotice("");
    };
    const handleDisconnect = () => setStatus("reconnecting");
    const handleConnectError = () => setStatus("offline");
    const handleReconnectAttempt = () => setStatus("reconnecting");
    const handleChunk = (payload: { requestId: string; chunk: string }) => {
      setMessages((current) =>
        current.map((message) =>
          message.requestId === payload.requestId
            ? { ...message, content: message.content + payload.chunk }
            : message,
        ),
      );
    };
    const handleDone = (payload: {
      requestId: string;
      message: ChatMessageDto;
    }) => {
      setMessages((current) =>
        current.map((message) =>
          message.requestId === payload.requestId
            ? { ...payload.message, requestId: payload.requestId }
            : message,
        ),
      );
    };
    const handleError = (payload: {
      requestId: string | null;
      error: { message: string };
    }) => {
      setErrorNotice(payload.error.message);
      if (payload.requestId) {
        setMessages((current) =>
          current.map((message) =>
            message.requestId === payload.requestId
              ? {
                  ...message,
                  pending: false,
                  failed: true,
                  content: payload.error.message,
                }
              : message,
          ),
        );
      }
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);
    socket.io.on("reconnect_attempt", handleReconnectAttempt);
    socket.on("bot:chunk", handleChunk);
    socket.on("bot:done", handleDone);
    socket.on("bot:error", handleError);
    socket.connect();

    return () => {
      socket.disconnect();
    };
  }, [socket]);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessage = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const text = draft.trim();
      if (!text || text.length > 1000 || status !== "connected") {
        return;
      }

      const requestId = createUuid();
      const createdAt = new Date().toISOString();
      setErrorNotice("");
      setMessages((current) => [
        ...current,
        {
          id: `user-${requestId}`,
          role: "user",
          content: text,
          intent: null,
          confidence: null,
          source: "system",
          isFallback: false,
          latencyMs: null,
          createdAt,
          feedback: null,
        },
        {
          id: `pending-${requestId}`,
          role: "bot",
          content: "",
          intent: null,
          confidence: null,
          source: "system",
          isFallback: false,
          latencyMs: null,
          createdAt,
          feedback: null,
          requestId,
          pending: true,
        },
      ]);
      socket.emit("chat:send", { requestId, text });
      setDraft("");
    },
    [draft, socket, status],
  );

  const submitFeedback = useCallback(
    async (messageId: string, rating: "up" | "down") => {
      try {
        const response = await fetch(
          `${API_BASE}/api/messages/${encodeURIComponent(messageId)}/feedback`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ rating }),
          },
        );
        if (!response.ok) {
          throw new Error("Feedback could not be saved.");
        }
        setMessages((current) =>
          current.map((message) =>
            message.id === messageId
              ? { ...message, feedback: rating }
              : message,
          ),
        );
      } catch {
        setErrorNotice("Feedback could not be saved. Please try again.");
      }
    },
    [],
  );

  const clearConversation = useCallback(async () => {
    try {
      const response = await fetch(
        `${API_BASE}/api/sessions/${encodeURIComponent(sessionId)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        throw new Error("Your conversation could not be deleted.");
      }
      const nextSessionId = createUuid();
      let storageWarning = false;
      try {
        window.localStorage.setItem(SESSION_STORAGE_KEY, nextSessionId);
      } catch {
        storageWarning = true;
      }
      setMessages([]);
      setSessionId(nextSessionId);
      setErrorNotice(
        storageWarning
          ? "Data was deleted, but this browser could not save a new session."
          : "",
      );
      inputRef.current?.focus();
    } catch {
      setErrorNotice(
        "Your conversation could not be deleted. Please try again.",
      );
    }
  }, [sessionId]);

  const statusLabel = {
    connecting: "Waking up",
    connected: "Connected",
    reconnecting: "Reconnecting",
    offline: "Offline",
  }[status];

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="GlowMinds home">
          <span className="brand-mark" aria-hidden="true">
            g
          </span>
          <span>glowminds</span>
        </a>
        <div className="topbar-actions">
          <span className={`connection connection-${status}`} role="status">
            <span className="connection-dot" aria-hidden="true" />
            {statusLabel}
          </span>
          <button
            className="icon-button"
            type="button"
            aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
            onClick={() =>
              setTheme((current) => (current === "light" ? "dark" : "light"))
            }
          >
            {theme === "light" ? "☾" : "☀"}
          </button>
          <button
            className="clear-button"
            type="button"
            onClick={clearConversation}
          >
            Clear my data
          </button>
        </div>
      </header>

      <section
        className="conversation-layout"
        aria-label="GlowMinds conversation"
      >
        <aside className="welcome-panel">
          <div className="eyebrow">
            <span className="sparkle">✳</span> YOUR MOMENT, YOUR PACE
          </div>
          <h1>
            A little room
            <br />
            to <em>breathe.</em>
          </h1>
          <p>
            Some days it helps to put a feeling into words. Start wherever you
            are — there&apos;s no right way to begin.
          </p>
          <div className="prompt-card">
            <span className="prompt-icon" aria-hidden="true">
              ↗
            </span>
            <div>
              <span className="prompt-caption">A gentle starting point</span>
              <p>What&apos;s been on your mind lately?</p>
            </div>
          </div>
          <div className="privacy-note">
            <span aria-hidden="true">◈</span>
            <p>Stored temporarily and deletable at any time.</p>
          </div>
        </aside>

        <section className="chat-panel" aria-label="Chat">
          <div className="chat-header">
            <div className="assistant-avatar" aria-hidden="true">
              g
            </div>
            <div className="assistant-title">
              <h2>GlowMinds</h2>
              <span>A supportive space to reflect</span>
            </div>
            <span className="session-label">PRIVATE SESSION</span>
          </div>
          <p className="quota-notice">
            The AI helper has a small daily free-tier quota and may be resting
            when it runs out.
          </p>
          {status !== "connected" && (
            <p className="wake-notice" aria-live="polite">
              The server may be waking up after a quiet period. Keep this page
              open while it reconnects.
            </p>
          )}

          <div
            className="message-list"
            role="log"
            aria-live="polite"
            aria-label="Conversation messages"
          >
            {messages.length === 0 && (
              <div className="empty-state">
                <span className="welcome-orb" aria-hidden="true">
                  ✦
                </span>
                <p>Hi there. I&apos;m glad you&apos;re here.</p>
                <span>
                  Whenever you&apos;re ready, tell me what&apos;s on your mind.
                </span>
              </div>
            )}
            {messages.map((message) => (
              <article
                className={`message-row message-${message.role}`}
                key={message.id}
              >
                {message.role === "bot" && (
                  <div className="message-avatar" aria-hidden="true">
                    g
                  </div>
                )}
                <div className="message-content">
                  <div className={`message-bubble bubble-${message.role}`}>
                    {message.pending && !message.content ? (
                      <span
                        className="typing-indicator"
                        aria-label="GlowMinds is responding"
                      >
                        <i />
                        <i />
                        <i />
                      </span>
                    ) : (
                      message.content
                    )}
                  </div>
                  {message.role === "bot" &&
                    !message.pending &&
                    !message.failed &&
                    message.id && (
                      <div
                        className="message-tools"
                        aria-label="Rate this response"
                      >
                        <span className="source-label">
                          {message.source === "llm"
                            ? "AI-assisted · Gemini"
                            : message.source === "dialogflow"
                              ? "Dialogflow"
                              : "GlowMinds support"}
                        </span>
                        <button
                          type="button"
                          aria-label="This response was helpful"
                          aria-pressed={message.feedback === "up"}
                          onClick={() => void submitFeedback(message.id, "up")}
                        >
                          ♡
                        </button>
                        <button
                          type="button"
                          aria-label="This response was not helpful"
                          aria-pressed={message.feedback === "down"}
                          onClick={() =>
                            void submitFeedback(message.id, "down")
                          }
                        >
                          ◌
                        </button>
                      </div>
                    )}
                </div>
              </article>
            ))}
            <div ref={messageEndRef} />
          </div>

          <div className="composer-wrap">
            {errorNotice && (
              <p className="error-notice" role="alert">
                {errorNotice}
              </p>
            )}
            <form className="composer" onSubmit={sendMessage}>
              <label className="sr-only" htmlFor="chat-input">
                Write your message
              </label>
              <input
                ref={inputRef}
                id="chat-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Share what’s on your mind…"
                maxLength={1000}
                disabled={status !== "connected"}
                autoComplete="off"
              />
              <span className="character-count">{draft.length}/1000</span>
              <button
                className="send-button"
                type="submit"
                aria-label="Send message"
                disabled={!draft.trim() || status !== "connected"}
              >
                <span aria-hidden="true">↑</span>
              </button>
            </form>
            <p className="disclaimer">
              GlowMinds isn&apos;t professional help. Messages may be processed
              by a third-party AI service.
            </p>
          </div>
        </section>
      </section>
      <footer className="site-footer">
        <span>Take it one moment at a time.</span>
        <span>Not a substitute for professional care</span>
        <a href={`${API_BASE || window.location.origin}/admin`}>Admin</a>
      </footer>
    </main>
  );
}

function App() {
  return window.location.pathname === "/admin" ? (
    <Suspense
      fallback={
        <main className="admin-loading">Loading private dashboard…</main>
      }
    >
      <AdminDashboard />
    </Suspense>
  ) : (
    <ChatApp />
  );
}

export default App;
