// Only these sources can complete onboarding. Other connectors remain available afterwards.
export const recurringSources = ["chatgpt-web", "claude-web", "chatgpt"];
export const conversationSources = ["chatgpt-web", "claude-web", "web"];

export function scheduledConversation(provider, value) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.username || url.password) return false;
  if (provider === "chatgpt-web") {
    return url.origin === "https://chatgpt.com" && /^(?:\/g\/[^/]+)?\/c\/[^/]+\/?$/.test(url.pathname);
  }
  return provider === "claude-web" && url.origin === "https://claude.ai" &&
    /^\/(?:chat|cowork|scheduled-task)\/[^/]+\/?$/.test(url.pathname);
}

export function initialProvider(sync) {
  if (sync.libraryFeedId) return "chatgpt";
  return scheduledConversation("claude-web", sync.chatUrl) ? "claude-web" : "chatgpt-web";
}

export function isProviderChat(url) {
  return scheduledConversation("chatgpt-web", url) || scheduledConversation("claude-web", url);
}

export function sourceHealth(sync, source, now = Date.now()) {
  const health = sync.health?.[source];
  if (sync.paused || !sync.enabled) return "Paused";
  if (health?.error) return "Needs attention";
  if (!health?.checkedAt) return "Awaiting sync";
  if (now - health.checkedAt > 15 * 60_000) return "Sync overdue";
  if (!health.resultAt) return "No recent results";
  if (now - health.resultAt > 24 * 60 * 60_000) return "Results over 24 hours old";
  return "Receiving results";
}

export function modelGuide(provider) {
  return provider === "claude-web"
    ? "Claude controls the task model. To choose one, use Scheduled → New task → Set up manually → Model, or check your existing task."
    : "ChatGPT controls the task model. Keep the default or select an eligible model in Scheduled if offered. The extension cannot detect your plan or switch models.";
}
