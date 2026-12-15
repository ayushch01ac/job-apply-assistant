export async function request(type, payload = {}) {
  const reply = await chrome.runtime.sendMessage({type, ...payload});
  if (!reply?.ok) throw new Error(reply?.error ?? "The extension did not respond. Try reloading it.");
  return reply.result;
}
