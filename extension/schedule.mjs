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
