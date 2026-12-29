(() => {
  if (globalThis.__CGO_SKIP__) return;
  const CGO = (globalThis.__CGO ||= {});
  const FILE_SIMPLE_METADATA_CACHE = new Map();
  const DOT_FILE_ROOM_IDS = new Map();
  const DOT_HISTORY_CACHE = new Map();
  const DOT_FILE_METADATA_EXPIRY = new Map();
  const DOT_CACHE_REFRESH_MS = 5 * 60 * 1000;
  const FILE_DOWNLOAD_RESOLVE_CACHE = new Map();
  const SANDBOX_DOWNLOAD_RESOLVE_CACHE = new Map();

  /**
   * Determine whether a URL carries a signed ChatGPT download token.
   *
   * @param {string} url - Candidate URL.
   * @returns {boolean} `true` when the URL contains a signature query parameter.
   */
  function hasUrlSignature(url) {
    return /[?&]sig=/.test(String(url || ""));
  }

  /**
   * Choose between two image URLs, preserving signed Estuary URLs when present.
   *
   * @param {string} a - Preferred URL candidate.
   * @param {string} b - Fallback URL candidate.
   * @returns {string} Best URL candidate.
   */
  function choosePreferredImageUrl(a, b) {
    const first = String(a || "");
    const second = String(b || "");

    if (hasUrlSignature(first)) return first;
    if (hasUrlSignature(second)) return second;
    return first || second;
  }

  /**
   * Build the cache key used for resolved ChatGPT file download URLs.
   *
   * @param {string} fileId - File id.
   * @param {string} conversationId - Conversation id.
   * @returns {string} Cache key.
   */
  function getFileDownloadResolveCacheKey(fileId, conversationId) {
    return `${conversationId || ""}:${fileId || ""}`;
  }

  /**
   * Build the cache key used for resolved interpreter sandbox download URLs.
   *
   * @param {string} conversationId - Conversation id.
   * @param {string} messageId - Message id.
   * @param {string} sandboxPath - Sandbox file path.
   * @returns {string} Cache key.
   */
  function getSandboxDownloadResolveCacheKey(conversationId, messageId, sandboxPath) {
    return `${conversationId || ""}:${messageId || ""}:${sandboxPath || ""}`;
  }

  /**
   * Save a file-download resolve result in the page hook cache.
   *
   * @param {Object} options - Cache save options.
   * @param {string} options.fileId - File id.
   * @param {string} options.conversationId - Conversation id.
   * @param {Object} options.data - Raw download API response or normalized failure.
   * @param {string} [options.gizmoId=""] - Gizmo/project id.
   * @param {string} [options.sandboxPath=""] - Sandbox artifact path.
   * @param {string} [options.messageId=""] - Sandbox owner message id.
   * @returns {void}
   */
  function saveFileDownloadResolveToPageCache({
    fileId,
    conversationId,
    data,
    gizmoId = "",
    sandboxPath = "",
    messageId = "",
  }) {
    if (!fileId || !data) return;

    window.postMessage(
      {
        type: "CGO_FILE_DOWNLOAD_CACHE_SAVE",
        fileId,
        conversationId,
        data,
        gizmoId,
        sandboxPath,
        messageId,
        secret: window.__CGO_BRIDGE_SECRET__ || "",
      },
      "*"
    );
  }

  /**
   * Return true when a failed resolve should suppress repeated attempts in this page session.
   *
   * @param {Error} error - Resolve failure.
   * @returns {boolean} True for unavailable resources worth negative-caching.
   */
  function isCacheableDownloadResolveError(error) {
    return Number(error?.status || 0) === 403;
  }

  /**
   * Convert a resolve failure into a compact cache payload.
   *
   * @param {Error} error - Resolve failure.
   * @returns {Object} Failure payload for the page cache.
   */
  function buildDownloadResolveFailureData(error) {
    return {
      download_url: "",
      error_code: CGO.classifyFetchError(error),
      error_status: Number(error?.status || 0),
      error_detail: String(error?.detail || error?.message || ""),
    };
  }

  /**
   * Recreate an Error from a negative cache entry.
   *
   * @param {Object} cached - Cached failure entry.
   * @param {string} [context=""] - Human-readable request context.
   * @returns {Error} Error carrying cached classification fields.
   */
  function createDownloadResolveCachedError(cached, context = "") {
    const error = new Error(`${context || "Download resolve"} failed from cache`);
    error.code = cached?.errorCode || "http";
    error.status = Number(cached?.errorStatus || 0);
    error.detail = cached?.errorDetail || "";
    return error;
  }
  /**
   * Request the current conversation payload from the page hook's in-memory cache.
   *
   * @param {string} [conversationId=CGO.getConversationIdFromLocation()] - Conversation id to request from the page cache.
   * @param {{complete?:boolean,timeoutMs?:number,onProgress?:(progress:Object)=>void}} [options={}] - Request options. `complete` asks the page hook to fetch all missing history pages first.
   * @returns {Promise<Object>} Cached conversation data used for export.
   */
  function getConversationFromCache(
    conversationId = CGO.getConversationIdFromLocation(),
    options = {}
  ) {
    return new Promise((resolve, reject) => {
      const requestId =
        "cgo_export_" + Date.now() + "_" + Math.random().toString(36).slice(2);
      const requestedTimeout = Number(options.timeoutMs);
      const timeoutMs = Number.isFinite(requestedTimeout) && requestedTimeout > 0
        ? requestedTimeout
        : 5000;

      const timer = setTimeout(() => {
        window.removeEventListener("message", handler);
        reject(new Error("Export cache response timeout"));
      }, timeoutMs);

      /**
       * Handle window "message" events for CGO export cache responses and settle the export promise.
       *
       * Filters incoming messages to those from the same window with `data.type === "CGO_EXPORT_CACHE_RESPONSE"` and a matching `requestId`, then clears the associated timeout, removes the message listener, and either resolves with `data.data` or rejects with `data.error`.
       *
       * @param {MessageEvent} event - The window message event; expected to carry an object `data` with `type`, `requestId`, and either `data` (response payload) or `error`.
       */
      function handler(event) {
        if (event.source !== window) return;

        const data = event.data;
        if (!data) return;
        if (data.requestId !== requestId) return;

        if (data.type === "CGO_EXPORT_CACHE_PROGRESS") {
          if (typeof options.onProgress === "function") {
            try {
              options.onProgress(data.progress || {});
            } catch (error) {
              CGO.log("[warn] export cache progress callback failed", String(error));
            }
          }
          return;
        }

        if (data.type !== "CGO_EXPORT_CACHE_RESPONSE") return;

        clearTimeout(timer);
        window.removeEventListener("message", handler);

        if (data.error) {
          reject(new Error(data.error));
        } else {
          resolve(data.data);
        }
      }

      window.addEventListener("message", handler);

      window.postMessage(
        {
          type: "CGO_EXPORT_CACHE_REQUEST",
          requestId,
          conversationId,
          complete: options.complete === true,
          secret: window.__CGO_BRIDGE_SECRET__ || "",
        },
        "*"
      );
    });
  }

  /**
   * Fetch the latest full conversation payload from ChatGPT before export.
   *
   * The in-page stream cache can contain partial Work-mode progress text until the page reloads.
   * A direct backend read gives the same complete payload that reload later exposes.
   *
   * @param {string} [conversationId=CGO.getConversationIdFromLocation()] - Conversation id to fetch.
   * @returns {Promise<Object|null>} Fresh conversation payload or `null` when unavailable.
   */
  async function fetchConversationFromApi(conversationId = CGO.getConversationIdFromLocation()) {
    if (!conversationId) return null;

    const authorization = await CGO.getLastAuthorizationFromPage?.() || "";
    const headers = new Headers();
    if (authorization) headers.set("authorization", authorization);

    const response = await fetch(
      `/backend-api/conversation/${encodeURIComponent(conversationId)}`,
      {
        method: "GET",
        credentials: "include",
        headers,
      }
    );

    if (!response.ok) {
      throw CGO.createHttpError(response, "conversation refresh");
    }

    const data = await response.json();
    if (
      data &&
      typeof data === "object" &&
      data.conversation_id &&
      data.current_node &&
      data.mapping &&
      typeof data.mapping === "object"
    ) {
      return data;
    }

    const conversation = data?.conversation;
    if (
      conversation &&
      typeof conversation === "object" &&
      conversation.conversation_id &&
      conversation.current_node &&
      conversation.mapping &&
      typeof conversation.mapping === "object"
    ) {
      return conversation;
    }

    return null;
  }

  /**
   * Fetch Dot room messages and convert them to the linear conversation format used by exports.
   */
  async function fetchDotConversation(conversationId, options = {}) {
    const authorization = await CGO.getLastAuthorizationFromPage?.() || "";
    const headers = new Headers();
    if (authorization) headers.set("authorization", authorization);

    async function getJson(path) {
      const response = await fetch(path, { credentials: "include", headers });
      if (!response.ok) throw CGO.createHttpError(response, "Dot history request");
      return response.json();
    }

    const previous = DOT_HISTORY_CACHE.get(conversationId);
    const cached = previous && Date.now() - previous.fullRefreshAt < DOT_CACHE_REFRESH_MS
      ? previous : null;
    const dot = cached?.dot || await getJson(`/backend-api/tbo/${encodeURIComponent(conversationId)}`);
    if (!dot?.messaging_room_id || !dot.owner_account_user_id) {
      throw new Error("Dot room or owner ID not found");
    }

    const roomPath = `/backend-api/messaging/rooms/${encodeURIComponent(dot.messaging_room_id)}/messages`;
    const messages = new Map();
    const cursors = new Set();
    let before = "";
    let limit = "32";
    while (true) {
      const query = new URLSearchParams({ limit });
      if (before) query.set("before", before);
      const getPage = async () => {
        const page = await getJson(`${roomPath}?${query}`);
        if (!Array.isArray(page?.items)) throw new Error("Invalid Dot history response");
        return page;
      };
      let page;
      try {
        page = await getPage();
      } catch (error) {
        if (limit === "20") throw error;
        limit = "20";
        query.set("limit", limit);
        CGO.log("[warn] Dot history request failed; retrying with limit=20", { error: String(error) });
        page = await getPage();
      }
      if (page.items.length === 0) break;
      for (const item of page.items) {
        if (!item?.id || !Number.isFinite(Date.parse(item.created_at))) {
          throw new Error("Invalid Dot message");
        }
        if (!messages.has(item.id)) messages.set(item.id, item);
      }
      options.onHistoryProgress?.({ messageCount: messages.size });

      // The observed API returns oldest-first pages and null cursor fields even
      // when more history exists. Request older messages using the oldest ID.
      const oldest = page.items.reduce((a, b) => Date.parse(a.created_at) <= Date.parse(b.created_at) ? a : b);
      before = oldest.id;
      const oldestTime = Date.parse(oldest.created_at);
      const cacheBoundaryIsUnambiguous = cached?.messages.has(before) &&
        ![...cached.messages.values()].some((item) => item.id !== before && Date.parse(item.created_at) === oldestTime);
      if (cacheBoundaryIsUnambiguous) {
        // The freshly loaded range supersedes cache entries in that range;
        // retain only the older history beyond the overlapping page boundary.
        for (const [id, item] of cached.messages) {
          if (Date.parse(item.created_at) < oldestTime && !messages.has(id)) {
            messages.set(id, item);
          }
        }
        CGO.log("[export] Dot history cache hit", { conversationId, messageCount: messages.size });
        options.onHistoryProgress?.({ messageCount: messages.size });
        break;
      }
      if (cursors.has(before)) throw new Error("Dot history pagination did not advance");
      cursors.add(before);
    }

    const mapping = Object.create(null);
    let parent = null;
    const sorted = [...messages.values()].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    for (const item of sorted) {
      if (item.deleted_at) continue;
      const role = item.account_user_id === dot.owner_account_user_id ? "user" : "assistant";
      const parts = [];
      if (typeof item.content?.text === "string") parts.push(item.content.text);
      const activity = item.message_metadata?.browser_activity;
      if (activity && !parts.length) {
        const summary = activity.completion_summary || activity.activity_title;
        if (summary) parts.push(summary);
      }
      const attachments = [];
      for (const attachment of item.content?.attachments || []) {
        if (attachment.type === "conversation" && /^https:\/\/chatgpt\.com\//i.test(attachment.url || "")) {
          parts.push(`[${attachment.title || "Conversation"}](${attachment.url})`);
        } else if (attachment.type === "file") {
          const file = attachment.file || {};
          const fileId = file.file_id || attachment.file_id || file.id;
          if (!fileId) continue;
          if (DOT_FILE_ROOM_IDS.get(fileId) !== dot.messaging_room_id) {
            DOT_FILE_ROOM_IDS.set(fileId, dot.messaging_room_id);
            FILE_SIMPLE_METADATA_CACHE.delete(fileId);
            DOT_FILE_METADATA_EXPIRY.delete(fileId);
          }
          let name = file.name || "";
          let mimeType = file.mime_type || "";
          if (!name || !mimeType) {
            try {
              const metadata = await getFileSimpleMetadata(fileId, authorization);
              name ||= metadata.file_name || "";
              mimeType ||= metadata.mime_type || "";
            } catch (error) {
              CGO.log("[warn] Dot file metadata unavailable", { fileId, error: String(error) });
            }
          }
          attachments.push({ id: fileId, name, mime_type: mimeType });
          if (!parts.length) parts.push(name || fileId);
        }
      }
      mapping[item.id] = {
        id: item.id,
        parent,
        children: [],
        message: {
          id: item.id,
          author: {
            role,
            ...(role === "assistant" && typeof dot.display_name === "string" && dot.display_name.trim()
              ? { display_name: dot.display_name.trim() } : {}),
          },
          create_time: Date.parse(item.created_at) / 1000,
          content: { content_type: "text", parts },
          metadata: { attachments },
        },
      };
      if (parent) mapping[parent].children.push(item.id);
      parent = item.id;
    }
    if (!parent) {
      DOT_HISTORY_CACHE.delete(conversationId);
      throw new Error("Dot history contains no messages");
    }
    DOT_HISTORY_CACHE.set(conversationId, {
      dot,
      messages,
      fullRefreshAt: cached?.fullRefreshAt || Date.now(),
    });
    return {
      conversation_id: conversationId,
      title: dot.display_name || "Dot",
      current_node: parent,
      mapping,
      __cgo_history_complete: true,
    };
  }

  /**
   * Return the best conversation payload for export, using backend refresh only as a fallback.
   *
   * @param {string} [conversationId=CGO.getConversationIdFromLocation()] - Conversation id to load.
   * @param {{onHistoryProgress?:(progress:Object)=>void}} [options={}] - Export-time history loading callbacks.
   * @returns {Promise<Object>} Conversation payload.
   */
  async function getConversationForExport(
    conversationId = CGO.getConversationIdFromLocation(),
    options = {}
  ) {
    if (/^\/dots\/[^/?#]+/i.test(location.pathname) && conversationId === CGO.getConversationIdFromLocation()) {
      return fetchDotConversation(conversationId, options);
    }
    let cached = null;
    let paginatedCompletionError = null;
    try {
      cached = await CGO.getConversationFromCache(conversationId);
    } catch (_) {
      cached = null;
    }

    // A cache assembled only from the live stream has no history marker. Treat
    // that unknown state as incomplete too, otherwise a missed initial page
    // response can make export silently contain only the latest messages.
    if (!cached || cached.__cgo_history_complete !== true) {
      try {
        CGO.log("[export] completing paginated conversation history", {
          conversationId,
          cachedMessageCount: Object.keys(cached?.mapping || {}).length,
          pageCount: Number(cached?.__cgo_history_page_count || 0),
          nextBefore: cached?.__cgo_history_next_before || "",
        });
        const completed = await CGO.getConversationFromCache(conversationId, {
          complete: true,
          timeoutMs: 125000,
          onProgress: options.onHistoryProgress,
        });
        if (completed) {
          cached = completed;
        }
      } catch (error) {
        paginatedCompletionError = error;
        CGO.log("[warn] paginated conversation completion failed", {
          conversationId,
          error: String(error),
        });
      }
    }

    const refreshReason = getConversationRefreshReason(cached);
    if (cached && !refreshReason) {
      return cached;
    }

    try {
      CGO.log("[export] conversation API fallback start", {
        conversationId,
        reason: refreshReason || "missing-cache",
        cachedMappingCount: Object.keys(cached?.mapping || {}).length,
        cachedCurrentNode: cached?.current_node || "",
        cachedTextLength: getConversationExportTextLength(cached),
      });

      const fresh = await fetchConversationFromApi(conversationId);
      const preferenceReason = getFreshConversationPreferenceReason(fresh, cached);
      if (preferenceReason) {
        CGO.log("[export] conversation API fallback used", {
          conversationId,
          refreshReason: refreshReason || "missing-cache",
          preferenceReason,
          freshMappingCount: Object.keys(fresh.mapping || {}).length,
          cachedMappingCount: Object.keys(cached?.mapping || {}).length,
          freshCurrentNode: fresh?.current_node || "",
          cachedCurrentNode: cached?.current_node || "",
          freshTextLength: getConversationExportTextLength(fresh),
          cachedTextLength: getConversationExportTextLength(cached),
        });
        return fresh;
      }
    } catch (error) {
      CGO.log("[warn] conversation API fallback failed", {
        conversationId,
        code: CGO.classifyFetchError?.(error) || "",
        status: error?.status,
        error: String(error),
      });
    }

    if (cached?.__cgo_history_complete !== true) {
      throw paginatedCompletionError || new Error("Conversation history is incomplete");
    }

    return cached;
  }

  /**
   * Decide whether the page cache is incomplete enough to justify a backend refresh.
   *
   * @param {?Object} cached - Existing page-hook export cache payload.
   * @returns {boolean} `true` when export should try a fresh backend payload.
   */
  function shouldRefreshConversationForExport(cached) {
    return !!getConversationRefreshReason(cached);
  }

  /**
   * Explain why the page cache is incomplete enough to justify a backend refresh.
   *
   * @param {?Object} cached - Existing page-hook export cache payload.
   * @returns {string} Refresh reason, or an empty string when the cache is usable.
   */
  function getConversationRefreshReason(cached) {
    if (!cached) return "missing-cache";
    if (
      cached.__cgo_paginated_history === true &&
      cached.__cgo_history_complete !== true
    ) {
      return "history-incomplete";
    }
    if (cached.__cgo_history_complete !== true) return "history-unknown";

    const mapping = cached.mapping || {};
    const currentNode = cached.current_node || "";
    if (cached.__cgo_stream_incomplete === true) return "stream-incomplete";
    if (!Object.keys(mapping).length) return "empty-mapping";
    if (!currentNode) return "missing-current-node";
    if (!mapping[currentNode]) return "current-node-not-in-mapping";

    return getConversationExportTextLength(cached) === 0 ? "empty-export-text" : "";
  }

  /**
   * Decide whether a freshly fetched conversation is richer than the cached export payload.
   *
   * @param {Object} fresh - Fresh backend conversation payload.
   * @param {?Object} cached - Existing page-hook export cache payload.
   * @returns {boolean} `true` when fresh should be used for export.
   */
  function isFreshConversationPreferredForExport(fresh, cached) {
    return !!getFreshConversationPreferenceReason(fresh, cached);
  }

  /**
   * Explain why a freshly fetched conversation should replace the cached export payload.
   *
   * @param {?Object} fresh - Fresh backend conversation payload.
   * @param {?Object} cached - Existing page-hook export cache payload.
   * @returns {string} Preference reason, or an empty string when cache should be kept.
   */
  function getFreshConversationPreferenceReason(fresh, cached) {
    if (!fresh) return "";
    if (!cached) return "missing-cache";

    const freshMappingCount = Object.keys(fresh.mapping || {}).length;
    const cachedMappingCount = Object.keys(cached.mapping || {}).length;
    const freshTextLength = getConversationExportTextLength(fresh);
    const cachedTextLength = getConversationExportTextLength(cached);

    if (freshTextLength > cachedTextLength) return "longer-export-text";
    if (freshMappingCount > cachedMappingCount && freshTextLength >= cachedTextLength) {
      return "larger-mapping";
    }

    if (
      cached.__cgo_stream_incomplete === true &&
      fresh.current_node &&
      fresh.current_node !== cached.current_node &&
      freshTextLength >= cachedTextLength
    ) {
      return "stream-incomplete-current-node";
    }

    return "";
  }

  /**
   * Compute rough exported text length for a conversation payload.
   *
   * @param {Object} conversation - Conversation payload.
   * @returns {number} Total exportable text length.
   */
  function getConversationExportTextLength(conversation) {
    const mapping = conversation?.mapping || {};
    let total = 0;

    for (const node of Object.values(mapping)) {
      const message = node?.message;
      if (!message) continue;
      total += getMessageTextForExport(message).length;
    }

    return total;
  }

  /**
   * Extract the current conversation id from the active ChatGPT URL.
   *
   * @returns {?string} Conversation id or `null` when the page is not a conversation route.
   */
  function getConversationIdFromLocation() {
    const path = location.pathname;

    // 通常会話 /c/<id> だが、WEB:... のような ":" 含みも許可
    let m = path.match(/\/c\/([^/?#]+)|^\/dots\/([^/?#]+)/i);
    if (m) return m[1] || m[2];

    // プロジェクト内チャット
    m = path.match(/\/g\/[^/]+\/c\/([a-z0-9-]+)/i);
    if (m) return m[1];

    return null;
  }

  /**
   * Extract the project/gizmo route segment from ChatGPT project conversation URLs.
   *
   * Project chats currently use /g/<gizmo-id>/c/<conversation-id>. The helper keeps
   * the route segment generic so it also works if ChatGPT uses another gizmo id prefix.
   *
   * @returns {string} Project/gizmo route segment or an empty string.
   */
  function getProjectGizmoIdFromLocation() {
    const path = location.pathname || "";
    const match = path.match(/\/g\/([^/?#]+)\/c\/[^/?#]+/i);
    return match ? decodeURIComponent(match[1] || "") : "";
  }

  /**
   * Build the ChatGPT web URL for an exported conversation.
   *
   * @param {string} conversationId - Conversation id.
   * @param {string} [projectGizmoId=""] - Optional project/gizmo route segment.
   * @param {string} [origin="https://chatgpt.com"] - ChatGPT origin to use.
   * @returns {string} Absolute ChatGPT web URL or an empty string.
   */
  function buildChatgptWebConversationUrl(
    conversationId,
    projectGizmoId = "",
    origin = "https://chatgpt.com"
  ) {
    const id = String(conversationId || "").trim();
    if (!id) return "";

    const base = /^https:\/\/(chatgpt\.com|chat\.openai\.com)$/i.test(String(origin || ""))
      ? String(origin || "").replace(/\/+$/, "")
      : "https://chatgpt.com";
    const encodedConversationId = encodeURIComponent(id);
    if (/^\/dots\/[^/?#]+/i.test(location.pathname) && id === getConversationIdFromLocation()) {
      return `${base}/dots/${encodedConversationId}`;
    }
    const gizmoId = String(projectGizmoId || "").trim();

    if (gizmoId) {
      return `${base}/g/${encodeURIComponent(gizmoId)}/c/${encodedConversationId}`;
    }

    return `${base}/c/${encodedConversationId}`;
  }

  /**
   * Walk backward from the current node and build the ordered message chain for export.
   *
   * @param {Object} mapping - Conversation node map keyed by node id.
   * @param {?string} currentNode - Current leaf node id.
   * @returns {Object[]} Ordered message chain from oldest to newest.
   */
  function buildExportChain(mapping, currentNode) {
    const chain = [];
    const seen = new Set();
    let cursor = currentNode;

    while (cursor && mapping[cursor] && !seen.has(cursor)) {
      seen.add(cursor);
      const node = mapping[cursor];

      if (node?.message) {
        chain.push(node.message);
      }

      cursor = node?.parent || null;
    }

    return chain.reverse();
  }

  /**
   * Decide whether a raw message should be included in export output.
   *
   * @param {Object} message - Raw conversation message.
   * @returns {boolean} `true` when the message has exportable content.
   */
  function isExportableMessage(message) {
    const role = message?.author?.role;

    if (role !== "user" && role !== "assistant") {
      return false;
    }

    if (message?.content?.content_type === "thoughts") {
      const thoughts = message?.content?.thoughts;
      return Array.isArray(thoughts) && thoughts.length > 0;
    }

    if (isLikelyImageGenerationMessage(message)) {
      return true;
    }

    const parts = Array.isArray(message?.content?.parts)
      ? message.content.parts
      : [];

    // Check for asset pointers (attachments/uploads)
    const hasAssetPointer = parts.some((part) => {
      if (!part || typeof part !== "object") return false;
      const contentType = part.content_type || "";
      return (
        contentType === "image_asset_pointer" ||
        contentType === "file_asset_pointer" ||
        contentType === "attachment_asset_pointer" ||
        !!part.asset_pointer
      );
    });

    if (hasAssetPointer) {
      return true;
    }

    const cgoMeta = message?.metadata?.cgo || {};
    if (cgoMeta.is_voice_transcription) {
      return true;
    }

    const text = getMessageTextForExport(message).trim();

    return text.length > 0;
  }

  /**
   * Resolve the best-effort message text used by export normalization.
   *
   * Prefers `message.metadata.cgo.text_fallback` when present so page-hook-derived
   * transcription text can flow through export and lightweight viewer rendering.
   *
   * @param {Object} message - Raw conversation message.
   * @returns {string} Best-effort export text.
   */
  function getMessageTextForExport(message) {
    const cgoText = message?.metadata?.cgo?.text_fallback;
    if (typeof cgoText === "string" && cgoText.length > 0) {
      return cgoText;
    }

    const parts = Array.isArray(message?.content?.parts)
      ? message.content.parts.filter((value) => typeof value === "string")
      : [];

    return parts.join("\n");
  }

  /**
   * Collect tool-role child messages for a given message node.
   *
   * @param {Object} mapping - Conversation node map.
   * @param {string} messageId - Parent message id.
   * @returns {Object[]} Tool messages attached to the node.
   */
  function findChildToolMessages(mapping, messageId) {
    if (!mapping || !messageId) return [];

    const node = mapping[messageId];
    if (!node || !Array.isArray(node.children)) return [];

    return node.children
      .map((childId) => mapping[childId]?.message)
      .filter((msg) => msg && msg.author?.role === "tool");
  }

  /**
   * Extract a ChatGPT file id from an asset pointer string.
   *
   * @param {string} assetPointer - Asset pointer URI.
   * @returns {string} File id or an empty string.
   */
  function extractFileIdFromAssetPointer(assetPointer) {
    if (typeof assetPointer !== "string") return "";

    const match = assetPointer.match(/^sediment:\/\/(file_[A-Za-z0-9]+)/i);
    return match ? match[1] : "";
  }

  /**
   * Build the estuary content URL for a file id.
   *
   * @param {string} fileId - ChatGPT file id.
   * @returns {string} Estuary URL or an empty string.
   */
  function buildEstuaryUrlFromFileId(fileId) {
    if (!fileId || typeof fileId !== "string") return "";
    if (!/^file_/i.test(fileId)) return "";

    return `https://chatgpt.com/backend-api/estuary/content?id=${encodeURIComponent(fileId)}`;
  }

  /**
   * Check whether a URL points to a ChatGPT-hosted asset endpoint.
   *
   * @param {string} url - Candidate URL.
   * @returns {boolean} `true` when the URL looks like a ChatGPT asset.
   */
  function isLikelyChatgptAssetUrl(url) {
    return (
      typeof url === "string" &&
      (
        /(?:https:\/\/chatgpt\.com)?\/backend-api\/estuary\/content\?/i.test(url) ||
        /(?:https:\/\/chatgpt\.com)?\/backend-api\/files\//i.test(url)
      )
    );
  }

  /**
   * Convert relative ChatGPT asset URLs into absolute URLs when needed.
   *
   * @param {string} url - Candidate URL.
   * @returns {string} Absolute or original URL string.
   */
  function normalizeMaybeRelativeChatgptUrl(url) {
    if (!url || typeof url !== "string") return "";
    if (url.startsWith("http://") || url.startsWith("https://")) return url;
    if (url.startsWith("/")) return `https://chatgpt.com${url}`;
    return url;
  }

  /**
   * Recursively collect nested objects from an arbitrary value tree.
   *
   * @param {*} value - Value to traverse.
   * @param {Object[]} [out=[]] - Accumulator for discovered objects.
   * @returns {Object[]} Collected object references.
   */
  function collectObjectsDeep(value, out = []) {
    if (!value) return out;

    if (Array.isArray(value)) {
      for (const item of value) {
        collectObjectsDeep(item, out);
      }
      return out;
    }

    if (typeof value === "object") {
      out.push(value);
      for (const v of Object.values(value)) {
        collectObjectsDeep(v, out);
      }
    }

    return out;
  }

  /**
   * Derive a useful alt/caption label from an image-like object and message context.
   *
   * @param {Object} obj - Candidate image-like object.
   * @param {Object} message - Parent message.
   * @returns {string} Best-effort alt text.
   */
  function deriveImageAltFromObject(obj, message) {
    if (!obj || typeof obj !== "object") return "";

    const candidates = [
      obj.alt_text,
      obj.alt,
      obj.caption,
      obj.title,
      obj.label,
      obj.name,
      message?.metadata?.title,
      message?.title,
    ];

    for (const value of candidates) {
      if (typeof value === "string" && value.trim()) {
        return value.trim();
      }
    }

    return "";
  }

  /**
   * Test whether a MIME type is an image MIME.
   *
   * @param {*} value - Candidate MIME type.
   * @returns {boolean} `true` when the value starts with `image/`.
   */
  function looksLikeImageMime(value) {
    return typeof value === "string" && /^image\//i.test(value);
  }

  /**
   * Test whether a filename has a common image extension.
   *
   * @param {*} value - Candidate filename.
   * @returns {boolean} `true` when the filename looks image-like.
   */
  function looksLikeImageFilename(value) {
    return typeof value === "string" && /\.(png|jpg|jpeg|webp|gif|bmp|svg)$/i.test(value);
  }

  /**
   * Check whether an object looks like it describes an image asset.
   *
   * @param {Object} obj - Candidate object.
   * @returns {boolean} `true` when the object appears image-related.
   */
  function looksLikeImageObject(obj) {
    if (!obj || typeof obj !== "object") return false;

    const contentType = String(obj.content_type || obj.type || "").toLowerCase();

    return (
      contentType === "image_asset_pointer" ||
      contentType === "image" ||
      looksLikeImageMime(obj.mime_type) ||
      looksLikeImageMime(obj.mimeType) ||
      looksLikeImageFilename(obj.filename) ||
      looksLikeImageFilename(obj.name) ||
      !!obj.alt_text ||
      !!obj.image_url
    );
  }

  /**
   * Extract generated image metadata from tool-role messages.
   *
   * @param {Object} message - Tool message payload.
   * @returns {Object[]} Normalized image metadata entries.
   */
  function extractImageAssetsFromToolMessage(message) {
    if (!message || typeof message !== "object") return [];
    if (message?.author?.role !== "tool") return [];

    const parts = Array.isArray(message?.content?.parts)
      ? message.content.parts
      : [];

    const results = [];
    const seen = new Set();

    for (const part of parts) {
      if (!part || typeof part !== "object") continue;
      if (part.content_type !== "image_asset_pointer") continue;

      const fileId = extractFileIdFromAssetPointer(part.asset_pointer);
      if (!fileId) continue;

      const url = buildEstuaryUrlFromFileId(fileId);
      if (!url || seen.has(url)) continue;
      seen.add(url);

      const meta = part.metadata || {};
      const generation = meta.generation || {};
      const dalle = meta.dalle || {};
      const width = Number(part.width || generation.width || meta.container_pixel_width || 0);
      const height = Number(part.height || generation.height || meta.container_pixel_height || 0);
      const fileSizeBytes = Number(
        part.size_bytes ||
        part.file_size_bytes ||
        meta.size_bytes ||
        meta.file_size_bytes ||
        0
      );
      const title =
        message?.metadata?.image_gen_title ||
        message?.metadata?.async_task_title ||
        generation.prompt ||
        dalle.prompt ||
        "";

      results.push(CGO.normalizeImageMeta({
        fileId,
        url,
        alt: title ? `${CGO.t("generated_image")}: ${title}` : "",
        title,
        fileName: part.file_name || "",
        mimeType: part.mime_type || "",
        fileSizeBytes,
        width,
        height,
        source: "tool-asset-pointer",
      }));
    }

    return results;
  }

  /**
   * Scan a raw message payload for image-like objects and URLs.
   *
   * @param {Object} message - Raw message payload.
   * @returns {Object[]} Image metadata inferred from nested message data.
   */
  function extractImageAssetsFromMessageData(message) {
    if (!message || typeof message !== "object") return [];

    const objects = collectObjectsDeep(message, []);
    const byUrl = new Map();

    for (const obj of objects) {
      if (!obj || typeof obj !== "object") continue;

      const imageLike = looksLikeImageObject(obj);
      const mimeType = String(obj.mime_type || obj.mimeType || "").toLowerCase();
      const fileName = String(obj.file_name || obj.filename || obj.name || "").toLowerCase();
      const contentType = String(obj.content_type || obj.type || "").toLowerCase();

      const definitelyImage = (
        imageLike ||
        contentType === "image_asset_pointer" ||
        contentType === "image" ||
        looksLikeImageMime(mimeType) ||
        looksLikeImageFilename(fileName)
      );

      if (!definitelyImage) continue;

      const rawUrlCandidates = [
        obj.url,
        obj.download_url,
        obj.downloadUrl,
        obj.asset_url,
        obj.assetUrl,
        obj.image_url,
        obj.imageUrl,
        obj.src,
        obj.href,
        obj.signed_url,
        obj.signedUrl,
        obj.public_url,
        obj.publicUrl,
      ];

      const fileIdCandidates = [
        obj.file_id,
        obj.fileId,
        obj.asset_id,
        obj.assetId,
        obj.id,
      ];

      const alt = deriveImageAltFromObject(obj, message);

      for (const rawUrl of rawUrlCandidates) {
        if (typeof rawUrl !== "string" || !rawUrl.trim()) continue;

        const url = CGO.normalizeMaybeRelativeChatgptUrl(rawUrl.trim());
        if (!isLikelyChatgptAssetUrl(url)) continue;

        const prev = byUrl.get(url);
        const candidate = {
          url,
          alt,
          source: "data-url",
          score: (imageLike ? 100 : 0) + (alt ? 10 : 0),
        };

        if (!prev || candidate.score > prev.score) {
          byUrl.set(url, candidate);
        }
      }

      for (const maybeFileId of fileIdCandidates) {
        if (typeof maybeFileId !== "string" || !maybeFileId.trim()) continue;

        const url = buildEstuaryUrlFromFileId(maybeFileId.trim());
        if (!url) continue;

        const prev = byUrl.get(url);
        const candidate = {
          url,
          alt,
          source: "data-file-id",
          score: (imageLike ? 80 : 0) + (alt ? 10 : 0),
        };

        if (!prev || candidate.score > prev.score) {
          byUrl.set(url, candidate);
        }
      }
    }

    return Array.from(byUrl.values()).map(({ url, alt, source }) => ({
      url,
      alt,
      source,
    }));
  }

  /**
   * Extract attachment metadata from `message.metadata.attachments`.
   *
   * @param {Object} message - Raw message payload.
   * @returns {Object[]} Normalized attachment metadata.
   */
  function extractAttachmentsFromMetadataAttachments(message) {
    const attachments = message?.metadata?.attachments;
    if (!Array.isArray(attachments)) return [];

    return attachments.map((att) => ({
      fileId: att.id || "",
      url: "",
      name: att.name || "",
      mimeType: att.mime_type || "",
      fileSizeBytes: Number(att.size || 0),
      kind: CGO.guessAttachmentKind(att.name, att.mime_type),
      source: "metadata.attachments",
      unresolved: true,
      localPath: "",
      isSandboxArtifact: false,
    }));
  }

  // page-hook.js に同名関数あり、変更時は合わせて変更
  /**
   * Build a stable synthetic file id for sandbox artifacts.
   *
   * @param {string} messageId - Message identifier.
   * @param {string} sandboxPath - Sandbox file path.
   * @returns {string} Synthetic sandbox file id or an empty string.
   */
  function buildSandboxFileId(messageId, sandboxPath) {
    if (!messageId || !sandboxPath) return "";
    return "sandbox:" + CGO.hash(`${messageId}:${sandboxPath}`);
  }

  /**
   * Discover interpreter sandbox file references embedded in rendered message text.
   *
   * @param {Object} message - Normalized export message.
   * @returns {Object[]} Attachment-like records for sandbox artifacts.
   */
  function extractSandboxArtifacts(message) {
    const text = message.text
    const source = typeof text === "string" ? text : "";
    const matches = source.match(/sandbox:\/[^\s)\]]+/g);
    if (!matches) return [];

    return matches.map((url) => {
      const name = url.split("/").pop() || "sandbox-file";
      const fileId = buildSandboxFileId(message.id, url);

      return {
        fileId,
        url: "",
        name,
        mimeType: "",
        fileSizeBytes: 0,
        kind: CGO.guessAttachmentKind(name, ""),
        source: "sandbox-artifact",
        unresolved: true,
        localPath: "",
        isSandboxArtifact: true,
        sandboxPath: url,
        messageId: message.id,
      };
    });
  }

  /**
   * Extract a file id from either sediment or file-service asset pointers.
   *
   * @param {string} assetPointer - Asset pointer URI.
   * @returns {string} File id or an empty string.
   */
  function normalizeFileIdFromAssetPointer(assetPointer) {
    if (typeof assetPointer !== "string") return "";

    const match = assetPointer.match(/(?:file-service|sediment):\/\/(file_[A-Za-z0-9]+)/i);
    return match ? match[1] : "";
  }

  /**
   * Return a UI icon glyph for an attachment kind.
   *
   * @param {string} kind - Attachment category.
   * @param {boolean} [isSandboxArtifact=false] - Whether the attachment is a sandbox artifact.
   * @returns {string} Icon glyph.
   */
  function getAttachmentIcon(kind, isSandboxArtifact = false) {
    if (isSandboxArtifact) return "🧪";

    switch (kind) {
      case "archive":
        return "🗜️";
      case "pdf":
        return "📄";
      case "image":
        return "🖼️";
      case "spreadsheet":
        return "📊";
      case "text":
        return "📝";
      case "code":
        return "💻";
      default:
        return "📎";
    }
  }

  /**
   * Infer a high-level attachment kind from filename and MIME type.
   *
   * @param {string} name - Attachment filename.
   * @param {string} mimeType - Attachment MIME type.
   * @returns {"archive"|"pdf"|"image"|"spreadsheet"|"text"|"code"|"attachment"} Attachment kind.
   */
  function guessAttachmentKind(name, mimeType) {
    const fileName = String(name || "").toLowerCase();
    const mime = String(mimeType || "").toLowerCase();

    if (
      /\.(zip|7z|rar|tar|gz|tgz|bz2|xz)$/i.test(fileName) ||
      [
        "application/zip",
        "application/x-7z-compressed",
        "application/vnd.rar",
        "application/x-tar",
        "application/gzip",
        "application/x-gzip"
      ].includes(mime)
    ) {
      return "archive";
    }

    if (mime === "application/pdf" || /\.pdf$/i.test(fileName)) {
      return "pdf";
    }

    if (
      /\.(png|jpg|jpeg|webp|gif|svg)$/i.test(fileName) ||
      mime.startsWith("image/")
    ) {
      return "image";
    }

    if (
      /\.(csv|tsv|xlsx|xls|xlsm|ods)$/i.test(fileName) ||
      [
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-excel",
        "application/vnd.ms-excel.sheet.macroenabled.12",
        "application/vnd.oasis.opendocument.spreadsheet",
      ].includes(mime)
    ) {
      return "spreadsheet";
    }

    if (
      /\.(txt|md|json|log|yaml|yml|xml)$/i.test(fileName) ||
      mime.startsWith("text/") ||
      mime === "application/json"
    ) {
      return "text";
    }

    if (
      /\.(py|js|ts|tsx|jsx|html|css|sh|bash|zsh|java|c|cpp|rs|go|php)$/i.test(fileName)
    ) {
      return "code";
    }

    return "attachment";
  }

  /**
   * Remove duplicate attachments while preserving their original order.
   *
   * @param {Object[]} attachments - Candidate attachment list.
   * @returns {Object[]} Deduplicated attachments.
   */
  function dedupeAttachments(attachments) {
    const out = [];
    const seen = new Set();

    for (const item of attachments || []) {
      if (!item || typeof item !== "object") continue;

      const key =
        item.fileId ||
        item.url ||
        `${item.name || ""}:${item.mimeType || ""}:${item.fileSizeBytes || 0}:${item.source || ""}`;

      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }

    return out;
  }

  /**
   * Build a normalized error object for failed HTTP requests.
   *
   * @param {Response} response - Fetch response.
   * @param {string} [context=""] - Human-readable request context.
   * @returns {Error} Error enriched with status and classification fields.
   */
  function createHttpError(response, context = "") {
    const contentType = response.headers.get("content-type") || "";

    const error = new Error(
      `${context || "Request"} failed: ${response.status}`
    );

    error.status = response.status;
    error.contentType = contentType;
    error.code =
      response.status === 401 || response.status === 403 ? "auth" :
        response.status === 404 ? "not_found" :
          response.status === 415 ? "unsupported_media" :
            response.status >= 500 ? "server" :
              "http";

    return error;
  }

  /**
   * Create an error object from an API detail code and message.
   *
   * @param {string} code - Normalized error code.
   * @param {string} [detail=""] - API detail text.
   * @param {string} [context=""] - Human-readable request context.
   * @returns {Error} Error carrying `code` and `detail`.
   */
  function createDetailError(code, detail = "", context = "") {
    const error = new Error(
      `${context || "Request"} failed${detail ? `: ${detail}` : ""}`
    );
    error.code = code || "http";
    error.detail = detail || "";
    return error;
  }

  /**
   * Reduce different fetch failure shapes into a small export-oriented error code set.
   *
   * @param {Error} error - Error thrown by fetch or a helper.
   * @returns {string} Normalized error code.
   */
  function classifyFetchError(error) {
    if (!error) return "unknown";
    if (error.code) return error.code;
    if (error.name === "AbortError") return "aborted";
    return "network";
  }

  /**
   * Format a byte count into a short human-readable string.
   *
   * @param {number} bytes - Byte count.
   * @returns {string} Formatted size label.
   */
  function formatBytes(bytes) {
    if (!bytes || isNaN(bytes)) return '0 B';
    
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let value = Number(bytes);
    
    while (value >= 1024 && i < units.length - 1) {
      value /= 1024;
      i++;
    }
    
    // 表示ルール（UI向け）
    if (i === 0) {
      // Bは整数
      return `${Math.round(value)} B`;
    }
    
    if (value >= 100) {
      return `${Math.round(value)} ${units[i]}`;
    }
    
    if (value >= 10) {
      return `${value.toFixed(1)} ${units[i]}`;
    }
    
    return `${value.toFixed(2)} ${units[i]}`;
  }

  /**
   * Extract file attachments from message parts and content references.
   *
   * @param {Object} message - Raw message payload.
   * @returns {Object[]} Deduplicated attachment metadata.
   */
  function extractAttachmentsFromMessageData(message) {
    const results = [];
    const parts = Array.isArray(message?.content?.parts) ? message.content.parts : [];

    for (const part of parts) {
      if (!part || typeof part !== "object") continue;

      // 画像は既存の image flow に任せる
      if (part.content_type === "image_asset_pointer") continue;

      // 汎用 file asset
      if (
        part.content_type === "file_asset_pointer" ||
        part.content_type === "attachment_asset_pointer"
      ) {
        const fileId = normalizeFileIdFromAssetPointer(part.asset_pointer || "");
        if (!fileId) continue;

        const name =
          part.file_name ||
          part.name ||
          "";

        const mimeType =
          part.mime_type ||
          part.content_type_hint ||
          "";

        const fileSizeBytes =
          Number(part.size_bytes || part.file_size_bytes || 0);

        results.push({
          fileId,
          url: "",
          name,
          mimeType,
          fileSizeBytes,
          kind: CGO.guessAttachmentKind(name, mimeType),
          source: "message-part-asset-pointer",
          unresolved: true,
          localPath: "",
        });
      }
    }

    // metadata.content_references 側も一応見る
    const refs = Array.isArray(message?.metadata?.content_references)
      ? message.metadata.content_references
      : [];

    for (const ref of refs) {
      if (!ref || typeof ref !== "object") continue;

      if (ref.type === "image_group") continue;

      const fileId =
        ref.file_id ||
        normalizeFileIdFromAssetPointer(ref.asset_pointer || "");

      if (!fileId) continue;

      const name = ref.file_name || ref.title || "";
      const mimeType = ref.mime_type || "";
      const fileSizeBytes = Number(ref.file_size_bytes || 0);

      results.push({
        fileId,
        url: "",
        name,
        mimeType,
        fileSizeBytes,
        kind: CGO.guessAttachmentKind(name, mimeType),
        source: "content-reference-file",
        unresolved: true,
        localPath: "",
      });
    }

    return CGO.dedupeAttachments(results);
  }

  /**
   * Gather image assets reachable from a message and its related tool messages.
   *
   * @param {Object} message - Normalized export message.
   * @param {Object[]} [toolMessages=[]] - Related tool-role messages.
   * @returns {Object[]} Deduplicated image metadata.
   */
  function collectImageAssetsFromMessage(message, toolMessages = []) {
    const results = [];

    results.push(...CGO.extractImageAssetsFromMessageData(message));
    results.push(...CGO.extractImageAssetsFromContentReferences(message));

    for (const toolMessage of toolMessages) {
      results.push(...CGO.extractImageAssetsFromToolMessage(toolMessage));
    }

    return CGO.dedupeImages(results.map(CGO.normalizeImageMeta));
  }

  /**
   * Determine whether a tool message contains generated image assets.
   *
   * @param {Object} message - Tool-role message payload.
   * @returns {boolean} `true` when the tool message carries generated images.
   */
  function isGeneratedImageToolMessage(message) {
    return (
      message?.author?.role === "tool" &&
      CGO.extractImageAssetsFromToolMessage(message).length > 0
    );
  }

  /**
   * Collect generated-image tool messages from the full conversation mapping.
   *
   * @param {Object} mapping - Conversation node map.
   * @returns {Object[]} Generated-image tool entries with node and parent metadata.
   */
  function collectGeneratedImageToolMessagesFromMapping(mapping) {
    const out = [];

    for (const [id, node] of Object.entries(mapping || {})) {
      const msg = node?.message;
      if (!msg) continue;
      if (!isGeneratedImageToolMessage(msg)) continue;

      out.push({
        id,
        node,
        message: msg,
        parentId: node?.parent || msg?.metadata?.parent_id || "",
      });
    }

    return out;
  }

  /**
   * Walk parent links from a message node and find the nearest user ancestor.
   *
   * @param {Object} mapping - Conversation node map.
   * @param {string} messageId - Starting message/node id.
   * @returns {string} User ancestor node id or an empty string.
   */
  function findNearestUserAncestorId(mapping, messageId) {
    const seen = new Set();
    let cursor =
      mapping?.[messageId]?.parent ||
      mapping?.[messageId]?.message?.metadata?.parent_id ||
      "";

    while (cursor && mapping?.[cursor] && !seen.has(cursor)) {
      seen.add(cursor);

      const msg = mapping[cursor]?.message;
      if (msg?.author?.role === "user") {
        return cursor;
      }

      cursor =
        mapping[cursor]?.parent ||
        msg?.metadata?.parent_id ||
        "";
    }

    return "";
  }

  /**
   * Insert a normalized export item after a target item, appending as fallback.
   *
   * @param {Object[]} normalized - Mutable normalized export item list.
   * @param {string} targetId - Target normalized item id.
   * @param {Object} item - Item to insert.
   * @returns {string} Insert mode: `"after-target"` or `"append"`.
   */
  function insertAfterNormalizedMessage(normalized, targetId, item) {
    const index = normalized.findIndex((entry) => entry?.id === targetId);
    if (index < 0) {
      normalized.push(item);
      return "append";
    }

    normalized.splice(index + 1, 0, item);
    return "after-target";
  }

  /**
   * Merge generated-image tool messages while preserving order and deduplicating by id.
   *
   * @param {Object[]} primaryTools - Existing tool messages to keep first.
   * @param {Object[]} donorTools - Additional tool messages to merge in.
   * @returns {Object[]} Deduplicated tool message list.
   */
  function mergeGeneratedToolMessages(primaryTools, donorTools) {
    const out = [];
    const seen = new Set();

    for (const tool of [...(primaryTools || []), ...(donorTools || [])]) {
      if (!tool) continue;

      const id = tool.id || "";
      if (id) {
        if (seen.has(id)) continue;
        seen.add(id);
      }

      out.push(tool);
    }

    return out;
  }

  /**
   * Merge prompt seed entries while keeping the first occurrence of each prompt text.
   *
   * @param {Object[]} primaryPrompts - Existing prompt seed entries.
   * @param {Object[]} donorPrompts - Additional prompt seed entries.
   * @returns {Object[]} Deduplicated prompt seed list.
   */
  function mergePromptLists(primaryPrompts, donorPrompts) {
    const out = [];
    const seen = new Set();

    for (const item of [...(primaryPrompts || []), ...(donorPrompts || [])]) {
      const text = String(item?.text || "").trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push(item);
    }

    return out;
  }

  /**
   * Collect text blobs that may contain image-generation parameters.
   *
   * ChatGPT has used a few shapes for image tool-call parents: JSON strings in
   * `content.parts`, JSON in `content.text`, and prompt fields nested under
   * `content.parts`.
   *
   * @param {Object} message - Message that may carry image parameters.
   * @returns {string[]} Candidate parameter texts.
   */
  function getPromptCandidateTextsFromMessage(message) {
    const out = [];
    const seen = new Set();

    function add(value) {
      if (typeof value !== "string") return;
      const text = value.trim();
      if (!text || seen.has(text)) return;
      seen.add(text);
      out.push(text);
    }

    const content = message?.content || {};

    add(message?.metadata?.cgo?.text_fallback);
    add(content.prompt);
    add(content.text);

    if (Array.isArray(content.parts)) {
      const stringParts = content.parts.filter((value) => typeof value === "string");
      if (stringParts.length) {
        add(stringParts.join("\n"));
      }

      for (const part of content.parts) {
        if (!part || typeof part !== "object") continue;
        add(part.prompt);
        add(part.text);
        add(part.content);
        add(part.input?.prompt);
        add(part.args?.prompt);
        add(part.arguments?.prompt);
      }
    } else if (content.parts && typeof content.parts === "object") {
      add(content.parts.prompt);
      add(content.parts.text);
      add(content.parts.content);
    }

    return out;
  }

  /**
   * Extract an image prompt from a JSON-parameter message when present.
   *
   * @param {Object} message - Message that may contain JSON prompt params.
   * @returns {string} Prompt text or an empty string.
   */
  function extractPromptFromJsonParamMessage(message) {
    for (const text of getPromptCandidateTextsFromMessage(message || {})) {
      if (!text.startsWith("{") || !text.endsWith("}")) continue;

      try {
        const data = JSON.parse(text);
        if (typeof data?.prompt === "string") {
          return data.prompt;
        }
      } catch {
        continue;
      }
    }

    return "";
  }

  /**
   * Extract the literal prompt text from the message that invoked an image tool.
   *
   * @param {Object} message - Candidate image tool-call parent message.
   * @returns {string} Prompt text or an empty string.
   */
  function extractPromptFromImageToolParentMessage(message) {
    const jsonPrompt = extractPromptFromJsonParamMessage(message || {});
    if (jsonPrompt) return jsonPrompt;

    const text = getPromptCandidateTextsFromMessage(message || {})
      .find((candidate) => candidate && !looksLikeJsonBlob(candidate));

    return text || "";
  }

  /**
   * Check whether a message looks like the assistant-side payload sent to an image tool.
   *
   * @param {Object} message - Candidate message.
   * @returns {boolean} `true` when the message is likely an image tool-call parent.
   */
  function isImageToolPromptParentMessage(message) {
    if (!message || typeof message !== "object") return false;
    if (extractPromptFromJsonParamMessage(message)) return true;

    return (
      message?.author?.role === "assistant" &&
      message?.channel === "commentary" &&
      typeof message?.recipient === "string" &&
      message.recipient !== "all" &&
      message.end_turn === false &&
      getPromptCandidateTextsFromMessage(message).some((text) => !!text)
    );
  }

  /**
   * Collect prompt carrier messages between a generated-image tool output and its user turn.
   *
   * @param {Object} mapping - Conversation node map.
   * @param {string} toolMessageId - Generated-image tool message id.
   * @returns {Object[]} Prompt carrier messages closest to the tool output first.
   */
  function collectImageToolPromptParentMessages(mapping, toolMessageId) {
    const out = [];
    const seen = new Set();
    let cursor =
      mapping?.[toolMessageId]?.parent ||
      mapping?.[toolMessageId]?.message?.metadata?.parent_id ||
      "";

    while (cursor && mapping?.[cursor] && !seen.has(cursor)) {
      seen.add(cursor);

      const msg = mapping[cursor]?.message;
      if (msg?.author?.role === "user") break;

      if (isImageToolPromptParentMessage(msg)) {
        out.push(msg);
      }

      cursor =
        mapping[cursor]?.parent ||
        msg?.metadata?.parent_id ||
        "";
    }

    return out;
  }

  /**
   * Gather candidate prompt strings that describe a generated-image request.
   *
   * @param {Object} parentMessage - Parent user or assistant message.
   * @param {Object[]} [toolMessages=[]] - Related generated-image tool messages.
   * @param {Object[]} [promptParentMessages=[]] - Image tool-call parent messages.
   * @returns {Array<{text: string, source: string}>} Deduplicated prompt seed entries.
   */
  function collectGeneratedImagePromptSeeds(parentMessage, toolMessages = [], promptParentMessages = []) {
    const out = [];
    const seen = new Set();

    /**
     * Add a prompt seed when it is non-empty and not already registered.
     *
     * @param {string} text - Candidate prompt text.
     * @param {string} source - Metadata describing where the prompt came from.
     * @returns {void}
     */
    function add(text, source) {
      const value = String(text || "").trim();
      if (!value || seen.has(value)) return;
      seen.add(value);
      out.push({ text: value, source });
    }

    for (const promptParentMessage of promptParentMessages || []) {
      add(
        extractPromptFromImageToolParentMessage(promptParentMessage),
        "tool-parent-prompt"
      );
    }

    const jsonPrompt = extractPromptFromJsonParamMessage(parentMessage || {});
    add(jsonPrompt, "json-prompt");

    for (const hint of extractImageHintsFromMessage(parentMessage || null)) {
      add(hint, "data-hint");
    }

    for (const toolMessage of toolMessages || []) {
      const parts = Array.isArray(toolMessage?.content?.parts)
        ? toolMessage.content.parts
        : [];

      for (const part of parts) {
        const meta = part?.metadata || {};
        add(meta?.generation?.prompt, "tool-generation-prompt");
        add(meta?.dalle?.prompt, "tool-dalle-prompt");
      }
    }

    return out;
  }

  /**
   * Build a synthetic assistant item that proxies generated image tool output.
   *
   * @param {Object} parentMessage - Original parent message.
   * @param {Object[]} toolMessages - Generated-image tool messages.
   * @param {string} syntheticId - Stable synthetic message id.
   * @returns {Object} Normalized export item.
   */
  function buildSyntheticGeneratedImageAssistantItem(parentMessage, toolMessages, syntheticId) {
    const firstTool = toolMessages[0] || {};
    const rawMessage = {
      id: syntheticId,
      author: {
        role: "assistant",
        name: null,
        metadata: {},
      },
      create_time: firstTool.create_time ?? parentMessage?.create_time ?? null,
      update_time: null,
      content: {
        content_type: "text",
        parts: [""],
      },
      status: "finished_successfully",
      end_turn: true,
      weight: 1,
      metadata: {
        cgo_generated_image_proxy: true,
        parent_id: parentMessage?.id || "",
        turn_exchange_id:
          firstTool?.metadata?.turn_exchange_id ||
          parentMessage?.metadata?.turn_exchange_id ||
          "",
        image_gen_title: firstTool?.metadata?.image_gen_title || "",
      },
      recipient: "all",
      channel: "final",
    };

    return {
      id: syntheticId,
      role: "assistant",
      text: "",
      thoughts: [],
      hasThoughts: false,
      createTime: rawMessage.create_time,
      rawMessage,
      toolMessages,
      dataImages: collectImageAssetsFromMessage(rawMessage, toolMessages),
      inlineImages: [],
      renderText: "",
      visibleAttachments: [],
      visibleImages: [],
      isVoiceTranscription: false,
      voiceDirection: "",
      hasVoiceAudio: false,
      _cgoOwnedNodeIds: new Set(),
      _cgoOwnedContextIds: new Set(),
      _cgoOwnedToolIds: new Set(),
      _cgoOwnerUserId: "",
    };
  }

  /**
   * Normalize exported thought items into a consistent array shape.
   *
   * @param {Object} message - Raw message payload.
   * @returns {Object[]} Normalized thought entries.
   */
  function normalizeThoughtsForExport(message) {
    const thoughts = Array.isArray(message?.content?.thoughts)
      ? message.content.thoughts
      : [];

    return thoughts.map((item, index) => ({
      index,
      summary: typeof item?.summary === "string" ? item.summary : "",
      content: typeof item?.content === "string" ? item.content : "",
      chunks: Array.isArray(item?.chunks)
        ? item.chunks.filter((v) => typeof v === "string" && v.trim())
        : [],
      finished: !!item?.finished,
    }));
  }

  /**
   * Read the turn exchange id used to associate related messages in the same exchange.
   *
   * @param {Object} message - Message that may carry exchange metadata.
   * @returns {string} Trimmed turn exchange id or an empty string.
   */
  function getMessageTurnExchangeId(message) {
    return String(message?.metadata?.turn_exchange_id || "").trim();
  }

  /**
   * Resolve the assistant message id that a thought message should attach to.
   *
   * @param {string} messageId - Thought message id.
   * @param {Object} mapping - Conversation node map.
   * @returns {string} Target assistant message id or an empty string.
   */
  function findThoughtTargetMessageId(messageId, mapping) {
    if (!messageId || !mapping || !mapping[messageId]) return "";

    /**
     * Determine whether a message is a renderable assistant message.
     *
     * A message is considered renderable if it is authored by the assistant, its
     * content type is not `"thoughts"`, and it contains at least one non-empty
     * string in `content.parts`.
     *
     * @param {Object} msg - The message object to evaluate.
     * @returns {boolean} `true` if the message meets the renderable criteria, `false` otherwise.
     */
    function isRenderableAssistantMessage(msg) {
      if (!msg || msg?.author?.role !== "assistant") return false;
      if (msg?.content?.content_type === "thoughts") return false;

      return getMessageTextForExport(msg).trim().length > 0;
    }

    // 1) parent を再帰的に辿る
    {
      const seen = new Set();
      let cursor = mapping[messageId]?.parent || "";

      while (cursor && mapping[cursor] && !seen.has(cursor)) {
        seen.add(cursor);

        const msg = mapping[cursor]?.message;
        if (isRenderableAssistantMessage(msg)) {
          return cursor;
        }

        cursor = mapping[cursor]?.parent || "";
      }
    }

    // 2) child 側は浅めに探索
    {
      const queue = Array.isArray(mapping[messageId]?.children)
        ? [...mapping[messageId].children]
        : [];
      const seen = new Set();

      while (queue.length) {
        const id = queue.shift();
        if (!id || seen.has(id) || !mapping[id]) continue;
        seen.add(id);

        const msg = mapping[id]?.message;
        if (isRenderableAssistantMessage(msg)) {
          return id;
        }

        const children = Array.isArray(mapping[id]?.children)
          ? mapping[id].children
          : [];

        queue.push(...children);
      }
    }

    return "";
  }

  /**
   * Normalize a filename-like label for inline asset matching.
   *
   * @param {*} value - Candidate asset name.
   * @returns {string} Normalized asset name.
   */
  function normalizeInlineAssetName(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/[\s　]+/g, "")
      .replace(/[()（）\[\]［］{}｛｝]/g, "")
      .trim();
  }

  /**
   * Escape a string for safe use inside a regular-expression literal.
   *
   * @param {*} value - Raw text.
   * @returns {string} Escaped text.
   */
  function escapeRegExpLiteral(value) {
    return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  /**
   * Create the placeholder token used for inline exported images.
   *
   * @param {string} messageId - Message identifier.
   * @param {number} index - Image index within the message.
   * @returns {string} Placeholder token.
   */
  function buildInlineImageToken(messageId, index) {
    return `CGO_INLINE_IMAGE_${String(messageId || "msg").replace(/[^A-Za-z0-9_-]+/g, "_")}_${index}__`;
  }

  /**
   * Build the placeholder token used for image content-reference markers.
   *
   * @param {string} messageId - Message identifier.
   * @param {number} refIndex - Content-reference index.
   * @returns {string} Placeholder token.
   */
  function buildContentReferenceImageToken(messageId, refIndex) {
    return buildInlineImageToken(
      `${messageId || "msg"}_content_ref`,
      refIndex + 1
    );
  }

  /**
   * Check whether a content reference can produce inline image output.
   *
   * @param {Object} ref - Content-reference descriptor.
   * @returns {boolean} `true` for image-like content references.
   */
  function isImageContentReference(ref) {
    return !!ref && (
      ref.type === "image_v2" ||
      ref.type === "image_group" ||
      ref.type === "products"
    );
  }

  /**
   * Build a compact product caption for product reference images.
   *
   * @param {Object} product - Product descriptor from a `products` content reference.
   * @returns {string} Human-readable caption.
   */
  function buildProductImageCaption(product) {
    if (!product || typeof product !== "object") return "";

    const title = typeof product.title === "string" ? product.title.trim() : "";
    const price = typeof product.price === "string" ? product.price.trim() : "";
    const tag = typeof product.featured_tag === "string" ? product.featured_tag.trim() : "";
    const parts = [title, price, tag].filter(Boolean);

    return parts.join(" · ");
  }

  /**
   * Extract a navigable source URL from product metadata when available.
   *
   * @param {Object} product - Product descriptor from a `products` content reference.
   * @returns {string} Normalized source URL or an empty string.
   */
  function extractProductSourceUrl(product) {
    if (!product || typeof product !== "object") return "";

    const normalizeUsableSourceUrl = (value) => {
      const rawUrl = typeof value === "string" ? value.trim() : "";
      if (!rawUrl) return "";

      try {
        const url = new URL(rawUrl, location.origin);
        if (
          (url.hostname === "chatgpt.com" || url.hostname === "chat.openai.com") &&
          url.searchParams.has("hints")
        ) {
          return "";
        }
        return CGO.normalizeMaybeRelativeChatgptUrl(rawUrl);
      } catch {
        return "";
      }
    };

    const directUrl = typeof product.url === "string" ? product.url.trim() : "";
    if (directUrl) return normalizeUsableSourceUrl(directUrl);

    const rawLookupData = product?.product_lookup_key?.data;
    if (typeof rawLookupData !== "string" || !rawLookupData.trim()) return "";

    try {
      const lookupData = JSON.parse(rawLookupData);
      const providerUrl = typeof lookupData?.provider_url === "string"
        ? lookupData.provider_url.trim()
        : "";
      return normalizeUsableSourceUrl(providerUrl);
    } catch {
      return "";
    }
  }

  /**
   * Extract inline product image entries from a `products` content reference.
   *
   * @param {Object} ref - Products content-reference descriptor.
   * @param {string} matchedText - Marker text to replace.
   * @param {string} messageId - Parent message id.
   * @param {number} refIndex - Content-reference index.
   * @returns {Object[]} Inline image entries.
   */
  function extractProductInlineImageEntries(ref, matchedText, messageId, refIndex) {
    const products = Array.isArray(ref?.products) ? ref.products : [];
    const entries = [];

    products.forEach((product) => {
      if (!product || typeof product !== "object") return;

      const imageUrls = Array.isArray(product.image_urls) ? product.image_urls : [];
      const showcaseImage = product?.showcase_metadata?.image || {};
      const rawUrl =
        showcaseImage.url ||
        imageUrls[0] ||
        "";

      if (!rawUrl) return;

      const caption = buildProductImageCaption(product);
      const sourceUrl = extractProductSourceUrl(product);

      entries.push({
        matchedText,
        refIndex,
        token: buildContentReferenceImageToken(messageId, refIndex),
        image: {
          url: CGO.normalizeMaybeRelativeChatgptUrl(rawUrl),
          embeddedUrl: "",
          thumbnailUrl: CGO.normalizeMaybeRelativeChatgptUrl(imageUrls[0] || rawUrl),
          originalUrl: "",
          sourceUrl,
          title: product.title || caption,
          alt: caption || product.title || "",
          width: Number(showcaseImage.width || 0),
          height: Number(showcaseImage.height || 0),
          source: "content-reference-image-products",
        },
      });
    });

    return entries;
  }

  /**
   * Resolve the marker text to replace in the exported source text.
   *
   * ChatGPT sometimes normalizes punctuation differently between `matched_text`
   * and the visible message text, so fall back to the recorded string range.
   *
   * @param {Object} ref - Content-reference descriptor.
   * @param {string} sourceText - Raw message text.
   * @returns {string} Marker text present in `sourceText`, or the recorded marker.
   */
  function getContentReferenceMatchedText(ref, sourceText) {
    const matchedText = typeof ref?.matched_text === "string"
      ? ref.matched_text
      : "";

    if (matchedText && sourceText.includes(matchedText)) {
      return matchedText;
    }

    const start = Number(ref?.start_idx);
    const end = Number(ref?.end_idx);
    if (
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      end > start &&
      end <= sourceText.length
    ) {
      const rangedText = sourceText.slice(start, end);
      if (rangedText) return rangedText;
    }

    if (ref?.type === "products") {
      const productMarker = sourceText.match(/\uE200products\uE202[\s\S]*?\uE201/);
      if (productMarker) return productMarker[0];
    }

    return matchedText;
  }

  /**
   * Extract inline image-reference entries from ChatGPT content references.
   *
   * @param {Object} rawMessage - Raw message payload.
   * @returns {Object[]} Image reference entries with marker text and matching metadata.
   */
  function extractContentReferenceInlineImageEntries(rawMessage) {
    const refs = Array.isArray(rawMessage?.metadata?.content_references)
      ? rawMessage.metadata.content_references
      : [];

    const entries = [];
    const messageId = rawMessage?.id || "";

    refs.forEach((ref, refIndex) => {
      if (!isImageContentReference(ref)) return;

      const matchedText = typeof ref.matched_text === "string"
        ? ref.matched_text
        : "";
      if (!matchedText) return;

      if (ref.type === "products") {
        entries.push(
          ...extractProductInlineImageEntries(ref, matchedText, messageId, refIndex)
        );
        return;
      }

      if (!Array.isArray(ref.images) || !ref.images.length) return;

      ref.images.forEach((item, imageIndex) => {
        const imageResult = item?.image_result || item || {};
        const rawUrl =
          imageResult.content_url ||
          (ref.type === "image_group" ? imageResult.url : "") ||
          imageResult.thumbnail_url ||
          imageResult.original_content_url ||
          imageResult.original_url ||
          "";

        const sourceUrl =
          imageResult.source_url ||
          imageResult.page_url ||
          imageResult.url ||
          "";

        entries.push({
          matchedText,
          refIndex,
          token: buildContentReferenceImageToken(messageId, refIndex),
          image: {
            url: CGO.normalizeMaybeRelativeChatgptUrl(rawUrl),
            embeddedUrl: "",
            thumbnailUrl: CGO.normalizeMaybeRelativeChatgptUrl(imageResult.thumbnail_url || ""),
            originalUrl: CGO.normalizeMaybeRelativeChatgptUrl(
              imageResult.original_content_url || imageResult.original_url || ""
            ),
            sourceUrl: CGO.normalizeMaybeRelativeChatgptUrl(sourceUrl),
            title: imageResult.title || "",
            alt: imageResult.alt || imageResult.title || "",
            source: ref.type === "image_v2"
              ? "content-reference-image-v2"
              : "content-reference-image-group",
          },
        });
      });
    });

    return entries;
  }

  /**
   * Convert a content-reference entry into replacement text for export rendering.
   *
   * @param {Object} ref - Content-reference descriptor.
   * @returns {string} Replacement text.
   */
  function getContentReferenceReplacement(ref) {
    if (!ref || typeof ref !== "object") return "";

    if (ref.type === "entity" || ref.type === "alt_text") {
      const candidates = [ref.alt, ref.prompt_text, ref.name];

      for (const value of candidates) {
        if (typeof value === "string" && value.trim()) {
          return value.trim();
        }
      }

      return "";
    }

    if (ref.type === "grouped_webpages") {
      const items = Array.isArray(ref.items) ? ref.items : [];
      const primary = items[0];
      if (!primary || typeof primary !== "object") return "";

      const url = typeof primary.url === "string" ? primary.url.trim() : "";
      if (!url) return "";

      const labelCandidates = [primary.attribution, primary.title, "Source"];
      let label = "Source";

      for (const value of labelCandidates) {
        if (typeof value === "string" && value.trim()) {
          label = value.trim();
          break;
        }
      }

      const safeLabel = label.replace(/\\/g, "\\\\").replace(/\]/g, "\\]");
      return `[${safeLabel}](${url})`;
    }

    if (isImageContentReference(ref)) {
      return "";
    }

    return "";
  }

  /**
   * Replace ChatGPT content reference markers in text with readable text or links.
   *
   * @param {string} text - Raw message text.
   * @param {Object} rawMessage - Raw message payload.
   * @returns {string} Text with supported content references applied.
   */
  function applyContentReferencesToText(text, rawMessage) {
    const sourceText = typeof text === "string" ? text : "";
    if (!sourceText) return sourceText;

    const refs = Array.isArray(rawMessage?.metadata?.content_references)
      ? rawMessage.metadata.content_references
      : [];

    if (!refs.length) return sourceText;

    const replacements = [];

    const imageEntries = extractContentReferenceInlineImageEntries(rawMessage);

    for (let refIndex = 0; refIndex < refs.length; refIndex += 1) {
      const ref = refs[refIndex];
      if (!ref || typeof ref !== "object") continue;

      const matchedText = getContentReferenceMatchedText(ref, sourceText);
      if (!matchedText) continue;

      let replacement = getContentReferenceReplacement(ref);
      if (!replacement && isImageContentReference(ref)) {
        const tokens = imageEntries
          .filter((entry) => entry.refIndex === refIndex)
          .map((entry) => entry.token);
        const uniqueTokens = Array.from(new Set(tokens));

        replacement = uniqueTokens.length ? `\n\n${uniqueTokens.join("\n\n")}\n\n` : "";
        if (!replacement && ref.type === "products") {
          const fallback = typeof ref.alt === "string" && ref.alt.trim()
            ? ref.alt.trim()
            : "";
          replacement = fallback;
        }
      }
      if (!replacement) continue;

      replacements.push({
        matchedText,
        replacement,
      });
    }

    if (!replacements.length) return sourceText;

    replacements.sort((a, b) => b.matchedText.length - a.matchedText.length);

    let result = sourceText;

    for (const { matchedText, replacement } of replacements) {
      result = result.split(matchedText).join(replacement);
    }

    return result;
  }

  /**
   * Match inline image placeholders in message text with image/attachment metadata.
   *
   * @param {Object} message - Normalized export message.
   * @returns {Object} The same message object with inline image fields populated.
   */
  function prepareInlineImageData(message) {
    const sourceText = typeof message?.text === "string" ? message.text : "";
    const attachments = Array.isArray(message?.attachments) ? message.attachments : [];
    const images = Array.isArray(message?.images) ? message.images : [];
    const imageAttachments = attachments.filter((attachment) => attachment?.kind === "image");
    const contentReferenceInlineEntries = extractContentReferenceInlineImageEntries(message?.rawMessage || {});

    if (!sourceText || (!imageAttachments.length && !contentReferenceInlineEntries.length)) {
      message.inlineImages = [];
      message.renderText = sourceText;
      message.visibleAttachments = attachments.slice();
      message.visibleImages = images.slice();
      return message;
    }

    let renderText = sourceText;
    const inlineImages = [];
    const consumedAssets = [];

    const contentReferenceEntriesByToken = new Map();
    for (const entry of contentReferenceInlineEntries) {
      if (!entry?.token || !renderText.includes(entry.token)) continue;
      const list = contentReferenceEntriesByToken.get(entry.token) || [];
      list.push(entry);
      contentReferenceEntriesByToken.set(entry.token, list);
    }

    for (const [token, entries] of contentReferenceEntriesByToken.entries()) {
      const groupImages = [];

      for (const entry of entries) {
        const entryIdentity = buildInlineAssetIdentity(entry.image || {});
        const matchedImage = images.find((image) => {
          return doesInlineAssetMatch(image, entryIdentity);
        });

        const baseImage = matchedImage
          ? CGO.normalizeImageMeta(matchedImage)
          : CGO.normalizeImageMeta(entry.image || {});

        consumedAssets.push(entryIdentity);
        if (matchedImage) {
          consumedAssets.push(buildInlineAssetIdentity(matchedImage));
        }

        groupImages.push(CGO.normalizeImageMeta({
          ...baseImage,
          alt: baseImage.alt || baseImage.title || entry.image?.alt || entry.image?.title || "",
          title: baseImage.title || entry.image?.title || "",
          source: baseImage.source || entry.image?.source || "content-reference-image",
        }));
      }

      inlineImages.push({
        token,
        ...(groupImages.length === 1
          ? { image: groupImages[0] }
          : { images: groupImages }),
      });
    }

    for (const attachment of imageAttachments) {
      const attachmentName = String(attachment?.name || "").trim();
      if (!attachmentName) continue;

      const normalizedAttachmentName = normalizeInlineAssetName(attachmentName);
      const token = buildInlineImageToken(message.id, inlineImages.length + 1);

      let matched = false;

      renderText = renderText.replace(
        /!?\[([^\]]+)\]\(([^)\n]+)\)/g,
        (all, label, href) => {
          try {
            const fileName = String(href || "").split("/").pop() || "";
            if (normalizeInlineAssetName(fileName) !== normalizedAttachmentName) {
              return all;
            }

            matched = true;
            return token;
          } catch {
            return all;
          }
        }
      );

      if (!matched) {
        const escapedName = escapeRegExpLiteral(attachmentName);
        const bareLinePattern = new RegExp(`(^|\\n)${escapedName}(?=\\n|$)`, "i");

        if (bareLinePattern.test(renderText)) {
          renderText = renderText.replace(
            bareLinePattern,
            (all, prefix) => `${prefix}${token}`
          );
          matched = true;
        }
      }

      if (!matched) {
        const escapedName = escapeRegExpLiteral(attachmentName);
        const bareTextPattern = new RegExp(escapedName, "i");

        if (bareTextPattern.test(renderText)) {
          renderText = renderText.replace(bareTextPattern, token);
          matched = true;
        }
      }

      if (!matched) continue;

      const matchedImage = images.find((image) => {
        return doesInlineAssetMatch(image, attachment);
      });

      consumedAssets.push(buildInlineAssetIdentity(attachment));
      if (matchedImage) {
        consumedAssets.push(buildInlineAssetIdentity(matchedImage));
      }

      const baseImage = matchedImage
        ? CGO.normalizeImageMeta(matchedImage)
        : CGO.normalizeImageMeta({
          fileId: attachment.fileId || "",
          url: attachment.url || "",
          fileName: attachment.name || "",
          mimeType: attachment.mimeType || "",
          fileSizeBytes: Number(attachment.fileSizeBytes || 0),
          alt: attachment.name || "",
          title: attachment.name || "",
          source: `${attachment.source || "attachment"}+inline-data`,
          unresolved: attachment.unresolved !== false,
          skipReason: attachment.skipReason || "",
          localPath: attachment.localPath || "",
        });

      inlineImages.push({
        token,
        image: CGO.normalizeImageMeta({
          ...baseImage,
          fileId: baseImage.fileId || attachment.fileId || "",
          url: choosePreferredImageUrl(baseImage.url, attachment.url),
          fileName: baseImage.fileName || attachment.name || "",
          mimeType: baseImage.mimeType || attachment.mimeType || "",
          fileSizeBytes: Number(baseImage.fileSizeBytes || attachment.fileSizeBytes || 0),
          alt: baseImage.alt || attachment.name || "",
          title: baseImage.title || attachment.name || "",
          source: baseImage.source || `${attachment.source || "attachment"}+inline-data`,
          unresolved: !!baseImage.unresolved,
          skipReason: baseImage.skipReason || attachment.skipReason || "",
          localPath: baseImage.localPath || attachment.localPath || "",
          embeddedUrl: baseImage.embeddedUrl || null,
        }),
      });
    }

    message.inlineImages = inlineImages;
    message.renderText = renderText;
    message.visibleAttachments = attachments.filter((attachment) => {
      if (attachment?.kind !== "image") return true;
      return !consumedAssets.some((identity) => doesInlineAssetMatch(attachment, identity));
    });
    message.visibleImages = images.filter((image) => {
      return !consumedAssets.some((identity) => doesInlineAssetMatch(image, identity));
    });

    return message;
  }

  /**
   * Build a compact identity object used to suppress already-inlined image assets.
   *
   * @param {Object} asset - Attachment or image metadata.
   * @returns {{fileId: string, url: string, urls: string[], names: string[]}} Stable identity fields.
   */
  function buildInlineAssetIdentity(asset) {
    const names = [
      asset?.name,
      asset?.fileName,
      asset?.title,
      asset?.alt,
    ]
      .map((value) => normalizeInlineAssetName(value || ""))
      .filter(Boolean);

    return {
      fileId: String(asset?.fileId || "").trim(),
      url: String(asset?.url || asset?.embeddedUrl || "").trim(),
      urls: Array.from(new Set([
        asset?.url,
        asset?.embeddedUrl,
        asset?.thumbnailUrl,
        asset?.originalUrl,
        asset?.sourceUrl,
        asset?.localPath,
      ]
        .map((value) => String(value || "").trim())
        .filter(Boolean))),
      names: Array.from(new Set(names)),
    };
  }

  /**
   * Decide whether two attachment/image records describe the same inline image candidate.
   *
   * @param {Object} asset - Candidate attachment or image metadata.
   * @param {Object} identity - Identity descriptor built from a related asset.
   * @returns {boolean} `true` when the candidate should be treated as already inlined.
   */
  function doesInlineAssetMatch(asset, identity) {
    if (!asset || !identity) return false;

    const assetFileId = String(asset?.fileId || "").trim();
    if (assetFileId && identity.fileId && assetFileId === identity.fileId) {
      return true;
    }

    const assetUrls = [
      asset?.url,
      asset?.embeddedUrl,
      asset?.thumbnailUrl,
      asset?.originalUrl,
      asset?.sourceUrl,
      asset?.localPath,
    ]
      .map((value) => String(value || "").trim())
      .filter(Boolean);

    const identityUrls = Array.isArray(identity.urls) && identity.urls.length
      ? identity.urls
      : [identity.url].filter(Boolean);

    if (assetUrls.length && identityUrls.length) {
      if (assetUrls.some((url) => identityUrls.includes(url))) {
        return true;
      }
    }

    const assetNames = [
      asset?.name,
      asset?.fileName,
      asset?.title,
      asset?.alt,
    ]
      .map((value) => normalizeInlineAssetName(value || ""))
      .filter(Boolean);

    if (!assetNames.length || !Array.isArray(identity.names) || !identity.names.length) {
      return false;
    }

    return identity.names.some((name) => assetNames.includes(name));
  }

  /**
   * Convert raw conversation messages into the normalized export message structure.
   *
   * @param {Object[]} chain - Ordered message chain.
   * @param {Object} mapping - Full conversation node map.
   * @returns {Object[]} Normalized export messages.
   */
  function normalizeMessagesForExport(chain, mapping) {
    const normalized = [];
    const byId = new Map();
    const pendingThoughts = [];
    const consumedGeneratedToolIds = new Set();
    const generatedImageSyntheticItems = [];
    const generatedImageSyntheticByParentId = new Map();
    const generatedImageSyntheticByContextId = new Map();
    const generatedImageSyntheticByTurnExchangeId = new Map();
    const assistantItemsByTurnExchangeId = new Map();

    /**
     * Index an assistant export item by its turn exchange id for later thought attachment.
     *
     * @param {Object} item - Normalized export item.
     * @returns {void}
     */
    function registerAssistantItemByTurnExchangeId(item) {
      const id = getMessageTurnExchangeId(item?.rawMessage);
      if (!id || item?.role !== "assistant") return;

      const list = assistantItemsByTurnExchangeId.get(id) || [];
      list.push(item);
      assistantItemsByTurnExchangeId.set(id, list);
    }

    /**
     * Register a generated-image synthetic assistant item and capture the lineage it owns.
     *
     * @param {Object} options - Registration options.
     * @param {Object} options.syntheticItem - Synthetic assistant export item.
     * @param {string} [options.parentUserId=""] - Owning user message id.
     * @param {Object|null} [options.parentMessage=null] - Parent message that spawned the item.
     * @param {Object[]} [options.toolMessages=[]] - Related generated-image tool messages.
     * @param {Object} options.mapping - Conversation node map.
     * @returns {void}
     */
    function registerGeneratedImageSyntheticItem({
      syntheticItem,
      parentUserId = "",
      parentMessage = null,
      toolMessages = [],
      mapping,
    }) {
      if (!syntheticItem) return;
      if (!generatedImageSyntheticItems.includes(syntheticItem)) {
        generatedImageSyntheticItems.push(syntheticItem);
      }

      syntheticItem._cgoOwnedNodeIds ||= new Set();
      syntheticItem._cgoOwnedContextIds ||= new Set();
      syntheticItem._cgoOwnedToolIds ||= new Set();

      if (parentUserId) {
        generatedImageSyntheticByParentId.set(parentUserId, syntheticItem);
        syntheticItem._cgoOwnerUserId = parentUserId;
        // parent user は owner としてだけ保持し、owned node には入れない
        // syntheticItem._cgoOwnedNodeIds.add(parentUserId);
      }

      if (parentMessage?.id) {
        syntheticItem._cgoOwnedNodeIds.add(parentMessage.id);
      }

      const turnExchangeIds = new Set();

      /**
       * Track a non-empty turn exchange id for synthetic item lookup.
       *
       * @param {string} value - Candidate turn exchange id.
       * @returns {void}
       */
      function addTurnExchangeId(value) {
        const id = String(value || "").trim();
        if (id) turnExchangeIds.add(id);
      }

      addTurnExchangeId(parentMessage?.metadata?.turn_exchange_id);

      for (const toolMessage of toolMessages || []) {
        if (toolMessage?.id) {
          syntheticItem._cgoOwnedToolIds.add(toolMessage.id);
          syntheticItem._cgoOwnedNodeIds.add(toolMessage.id);
        }
        addTurnExchangeId(toolMessage?.metadata?.turn_exchange_id);
      }

      for (const id of turnExchangeIds) {
        generatedImageSyntheticByTurnExchangeId.set(id, syntheticItem);
      }

      for (const toolMessage of toolMessages || []) {
        const toolId = toolMessage?.id || "";
        let cursor = mapping?.[toolId]?.parent || toolMessage?.metadata?.parent_id || "";
        const seen = new Set();

        /*        while (cursor && mapping?.[cursor] && !seen.has(cursor)) {
                  seen.add(cursor);
        
                  const msg = mapping[cursor]?.message;
                  syntheticItem._cgoOwnedNodeIds.add(cursor);
                  if (msg?.content?.content_type === "model_editable_context") {
                    generatedImageSyntheticByContextId.set(cursor, syntheticItem);
                    syntheticItem._cgoOwnedContextIds.add(cursor);
                    addTurnExchangeId(msg?.metadata?.turn_exchange_id);
                  }
        
                  if (msg?.author?.role === "user") {
                    break;
                  }
        
                  cursor = mapping[cursor]?.parent || msg?.metadata?.parent_id || "";
                }*/
        while (cursor && mapping?.[cursor] && !seen.has(cursor)) {
          seen.add(cursor);

          const msg = mapping[cursor]?.message;

          if (msg?.author?.role === "user") {
            break;
          }

          syntheticItem._cgoOwnedNodeIds.add(cursor);

          if (msg?.content?.content_type === "model_editable_context") {
            generatedImageSyntheticByContextId.set(cursor, syntheticItem);
            syntheticItem._cgoOwnedContextIds.add(cursor);
            addTurnExchangeId(msg?.metadata?.turn_exchange_id);
          }

          cursor = mapping[cursor]?.parent || msg?.metadata?.parent_id || "";
        }
      }

      for (const id of turnExchangeIds) {
        generatedImageSyntheticByTurnExchangeId.set(id, syntheticItem);
      }
    }

    /**
     * Resolve the best generated-image synthetic item by matching a thought against owned lineage.
     *
     * @param {string} thoughtId - Thought message id.
     * @returns {Object|null} Best matching synthetic item or `null`.
     */
    function findGeneratedImageSyntheticTargetByOwnership(thoughtId) {
      if (!thoughtId || !mapping?.[thoughtId] || !generatedImageSyntheticItems.length) {
        return null;
      }

      const thoughtMessage = mapping[thoughtId]?.message || null;
      const sourceAnalysisId =
        thoughtMessage?.content?.source_analysis_msg_id ||
        thoughtMessage?.metadata?.source_analysis_msg_id ||
        "";

      let bestTarget = null;
      let bestScore = 0;

      /**
       * Promote a synthetic item when it is a stronger ownership match.
       *
       * @param {Object|null} syntheticItem - Candidate synthetic item.
       * @param {number} score - Match score where higher is better.
       * @returns {void}
       */
      function considerCandidate(syntheticItem, score) {
        if (!syntheticItem || score <= bestScore) return;
        bestTarget = syntheticItem;
        bestScore = score;
      }

      for (const syntheticItem of generatedImageSyntheticItems) {
        const ownedNodeIds = syntheticItem?._cgoOwnedNodeIds;
        const ownedContextIds = syntheticItem?._cgoOwnedContextIds;
        if (!(ownedNodeIds instanceof Set) || !(ownedContextIds instanceof Set)) continue;

        if (sourceAnalysisId) {
          if (ownedContextIds.has(sourceAnalysisId)) {
            considerCandidate(syntheticItem, 1000);
            continue;
          }
          if (ownedNodeIds.has(sourceAnalysisId)) {
            considerCandidate(syntheticItem, 900);
          }
        }
      }

      {
        const seen = new Set();
        let cursor = mapping[thoughtId]?.parent || thoughtMessage?.metadata?.parent_id || "";
        let depth = 0;

        while (cursor && mapping?.[cursor] && !seen.has(cursor)) {
          seen.add(cursor);

          for (const syntheticItem of generatedImageSyntheticItems) {
            const ownedNodeIds = syntheticItem?._cgoOwnedNodeIds;
            const ownedContextIds = syntheticItem?._cgoOwnedContextIds;
            if (!(ownedNodeIds instanceof Set) || !(ownedContextIds instanceof Set)) continue;

            if (ownedContextIds.has(cursor)) {
              considerCandidate(syntheticItem, 800 - depth);
            } else if (ownedNodeIds.has(cursor)) {
              considerCandidate(syntheticItem, 600 - depth);
            }
          }

          const msg = mapping[cursor]?.message;
          if (msg?.author?.role === "user") {
            break;
          }

          cursor = mapping[cursor]?.parent || msg?.metadata?.parent_id || "";
          depth += 1;
        }
      }

      return bestTarget;
    }

    /**
     * Resolve a generated-image synthetic item from a context node using registered bridges.
     *
     * @param {string} contextId - Candidate context message id.
     * @param {Object} [options={}] - Lookup options.
     * @param {boolean} [options.requireRegisteredContext=false] - Whether to stop unless the context is already registered.
     * @returns {Object|null} Matching synthetic item or `null`.
     */
    function findGeneratedImageSyntheticByContextBridge(contextId, options = {}) {
      const requireRegisteredContext = !!options.requireRegisteredContext;
      if (!contextId || !mapping?.[contextId]) return null;

      const byContext = generatedImageSyntheticByContextId.get(contextId);
      if (byContext) return byContext;

      if (requireRegisteredContext) {
        return null;
      }

      const contextMessage = mapping[contextId]?.message || null;
      const turnExchangeId = contextMessage?.metadata?.turn_exchange_id || "";
      if (turnExchangeId) {
        const byTurn = generatedImageSyntheticByTurnExchangeId.get(turnExchangeId);
        if (byTurn) return byTurn;
      }

      const userAncestorId = findNearestUserAncestorId(mapping, contextId);
      if (userAncestorId) {
        const byUser = generatedImageSyntheticByParentId.get(userAncestorId);
        if (byUser) {
          generatedImageSyntheticByContextId.set(contextId, byUser);
          if (turnExchangeId) {
            generatedImageSyntheticByTurnExchangeId.set(turnExchangeId, byUser);
          }
          return byUser;
        }
      }

      return null;
    }

    /**
     * Resolve a generated-image synthetic item for a thought via context and lineage bridges.
     *
     * @param {string} thoughtId - Thought message id.
     * @param {Object} [options={}] - Lookup options.
     * @param {boolean} [options.allowUserAncestorFallback=false] - Whether to allow a final user-ancestor fallback.
     * @param {boolean} [options.allowTurnExchangeFallback=false] - Whether to allow turn-exchange fallback lookups.
     * @param {boolean} [options.requireRegisteredContext=false] - Whether context lookups must already be registered.
     * @returns {Object|null} Matching synthetic item or `null`.
     */
    function findGeneratedImageSyntheticTargetForThought(thoughtId, options = {}) {
      const allowUserAncestorFallback = !!options.allowUserAncestorFallback;
      const allowTurnExchangeFallback = !!options.allowTurnExchangeFallback;
      const requireRegisteredContext = !!options.requireRegisteredContext;
      if (!thoughtId || !mapping?.[thoughtId]) return null;

      const thoughtMessage = mapping[thoughtId]?.message || null;

      const sourceAnalysisId =
        thoughtMessage?.content?.source_analysis_msg_id ||
        thoughtMessage?.metadata?.source_analysis_msg_id ||
        "";

      if (sourceAnalysisId) {
        const bySourceBridge = findGeneratedImageSyntheticByContextBridge(sourceAnalysisId, {
          requireRegisteredContext,
        });
        if (bySourceBridge) return bySourceBridge;

        if (allowTurnExchangeFallback) {
          const sourceMsg = mapping?.[sourceAnalysisId]?.message || null;
          const sourceTurnExchangeId = getMessageTurnExchangeId(sourceMsg);
          if (sourceTurnExchangeId) {
            const bySourceTurn = generatedImageSyntheticByTurnExchangeId.get(sourceTurnExchangeId);
            if (bySourceTurn) return bySourceTurn;
          }
        }
      }

      {
        const seen = new Set();
        let cursor = mapping[thoughtId]?.parent || thoughtMessage?.metadata?.parent_id || "";

        while (cursor && mapping?.[cursor] && !seen.has(cursor)) {
          seen.add(cursor);

          const msg = mapping[cursor]?.message;

          if (msg?.content?.content_type === "model_editable_context") {
            const byBridge = findGeneratedImageSyntheticByContextBridge(cursor, {
              requireRegisteredContext,
            });
            if (byBridge) return byBridge;
          }

          if (allowTurnExchangeFallback) {
            const turnExchangeId = msg?.metadata?.turn_exchange_id || "";
            if (turnExchangeId) {
              const byTurn = generatedImageSyntheticByTurnExchangeId.get(turnExchangeId);
              if (byTurn) return byTurn;
            }
          }

          cursor = mapping[cursor]?.parent || msg?.metadata?.parent_id || "";
        }
      }

      if (allowUserAncestorFallback) {
        const parentUserMessageId = findNearestUserAncestorId(mapping, thoughtId);
        if (parentUserMessageId) {
          return generatedImageSyntheticByParentId.get(parentUserMessageId) || null;
        }
      }

      return null;
    }

    /**
     * Detect thoughts that clearly belong to file-search, citation, or similar tool workflows.
     *
     * @param {Object} message - Thought message.
     * @param {Object} mapping - Conversation node map.
     * @returns {boolean} `true` when the thought should be excluded from image-generation attachment.
     */
    function isToolOrCitationThought(message, mapping) {
      const text = normalizeThoughtsForExport(message)
        .map((item) => `${item.summary || ""}\n${item.content || ""}`)
        .join("\n")
        .toLowerCase();

      if (
        text.includes("citation") ||
        text.includes("filecite") ||
        text.includes("file_search") ||
        text.includes("mclick") ||
        text.includes("msearch") ||
        text.includes("source_filter") ||
        text.includes("line number") ||
        text.includes("code review")
      ) {
        return true;
      }

      const sourceAnalysisId =
        message?.content?.source_analysis_msg_id ||
        message?.metadata?.source_analysis_msg_id ||
        "";

      const sourceMsg = sourceAnalysisId ? mapping?.[sourceAnalysisId]?.message : null;
      if (sourceMsg?.author?.role === "tool") {
        const toolName = String(sourceMsg?.author?.name || "").toLowerCase();
        if (
          toolName.includes("file_search") ||
          toolName.includes("filecite") ||
          toolName.includes("msearch") ||
          toolName.includes("mclick") ||
          toolName.includes("source_filter")
        ) {
          return true;
        }
      }

      return false;
    }

    /**
     * Detect whether a thought is likely related to image generation.
     *
     * @param {Object} message - Thought message.
     * @param {Object} mapping - Conversation node map.
     * @returns {boolean} `true` when the thought appears to belong to image generation.
     */
    function isImageGenerationThought(message, mapping) {
      if (!message) return false;

      if (isToolOrCitationThought(message, mapping)) {
        return false;
      }

      const sourceAnalysisId =
        message?.content?.source_analysis_msg_id ||
        message?.metadata?.source_analysis_msg_id ||
        "";

      if (sourceAnalysisId) {
        const sourceMsg = mapping?.[sourceAnalysisId]?.message;
        if (sourceMsg && isGeneratedImageToolMessage(sourceMsg)) return true;
        if (sourceMsg && isLikelyImageGenerationMessage(sourceMsg)) return true;

        const sourceBridge = findGeneratedImageSyntheticByContextBridge(sourceAnalysisId);
        if (sourceBridge) return true;
      }

      const seen = new Set();
      let cursor = mapping?.[message?.id]?.parent || message?.metadata?.parent_id || "";

      while (cursor && mapping?.[cursor] && !seen.has(cursor)) {
        seen.add(cursor);
        const msg = mapping[cursor]?.message;

        if (isGeneratedImageToolMessage(msg)) return true;
        if (isLikelyImageGenerationMessage(msg)) return true;

        if (msg?.content?.content_type === "model_editable_context") {
          if (generatedImageSyntheticByContextId.has(cursor)) return true;
        }

        cursor = mapping[cursor]?.parent || msg?.metadata?.parent_id || "";
      }

      return false;
    }

    /**
     * Find a normal assistant export item that shares the thought's turn exchange id.
     *
     * @param {Object} thoughtMessage - Thought message.
     * @returns {Object|null} Matching assistant export item or `null`.
     */
    function findAssistantTargetForThoughtByTurnExchangeId(thoughtMessage) {
      const turnExchangeId = getMessageTurnExchangeId(thoughtMessage);
      if (!turnExchangeId) return null;

      const items = assistantItemsByTurnExchangeId.get(turnExchangeId) || [];

      const normalAssistant = items.find(
        (item) => item?.role === "assistant" && !String(item?.id || "").includes(":generated-image")
      );
      if (normalAssistant) return normalAssistant;

      return null;
    }

    for (const msg of chain) {
      if (!isExportableMessage(msg)) continue;

      const isThoughtMessage = msg?.content?.content_type === "thoughts";

      if (isThoughtMessage) {
        pendingThoughts.push({
          id: msg.id,
          thoughts: normalizeThoughtsForExport(msg),
        });
        continue;
      }

      const cgoMeta = msg?.metadata?.cgo || {};
      let text = getMessageTextForExport(msg);
      text = applyContentReferencesToText(text, msg);

      if (
        isLikelyImageGenerationMessage(msg) &&
        isPureJsonParamText(text)
      ) {
        text = "";
      }

      const toolMessages = findChildToolMessages(mapping, msg.id);
      const generatedImageToolMessages = toolMessages.filter(isGeneratedImageToolMessage);
      const normalToolMessages = toolMessages.filter((toolMessage) => !isGeneratedImageToolMessage(toolMessage));
      const itemToolMessages = msg.author?.role === "user"
        ? normalToolMessages
        : toolMessages;

      const item = {
        id: msg.id,
        role: msg.author.role,
        authorName: typeof msg.author.display_name === "string" ? msg.author.display_name.trim() : "",
        text,
        thoughts: [],
        hasThoughts: false,
        createTime: msg.create_time ?? null,
        rawMessage: msg,
        toolMessages: itemToolMessages,
        dataImages: collectImageAssetsFromMessage(msg, itemToolMessages),
        inlineImages: [],
        renderText: text,
        visibleAttachments: [],
        visibleImages: [],
        isVoiceTranscription: !!cgoMeta.is_voice_transcription,
        voiceDirection: cgoMeta.voice_direction || "",
        hasVoiceAudio: !!cgoMeta.has_voice_audio,
      };

      normalized.push(item);
      byId.set(item.id, item);
      registerAssistantItemByTurnExchangeId(item);

      if (
        msg.author?.role === "user" &&
        generatedImageToolMessages.length > 0
      ) {
        const promptParentMessages = generatedImageToolMessages.flatMap((toolMessage) => {
          const toolId = toolMessage?.id || "";
          return toolId ? collectImageToolPromptParentMessages(mapping, toolId) : [];
        });

        for (const toolMessage of generatedImageToolMessages) {
          if (toolMessage?.id) {
            consumedGeneratedToolIds.add(toolMessage.id);
          }
        }

        let syntheticId = `${msg.id}:generated-image`;
        let syntheticIndex = 1;
        while (byId.has(syntheticId)) {
          syntheticId = `${msg.id}:generated-image:${syntheticIndex}`;
          syntheticIndex += 1;
        }

        const syntheticItem = buildSyntheticGeneratedImageAssistantItem(
          msg,
          generatedImageToolMessages,
          syntheticId
        );
        const directImages = collectImageAssetsFromMessage(msg, generatedImageToolMessages);
        syntheticItem.dataImages =
          typeof CGO.mergeImageListsPreferData === "function"
            ? CGO.mergeImageListsPreferData(syntheticItem.dataImages || [], directImages)
            : CGO.dedupeImages([...(syntheticItem.dataImages || []), ...directImages]);
        syntheticItem.imagePromptSeeds = mergePromptLists(
          syntheticItem.imagePromptSeeds || [],
          collectGeneratedImagePromptSeeds(
            msg,
            generatedImageToolMessages,
            promptParentMessages
          )
        );

        normalized.push(syntheticItem);
        byId.set(syntheticItem.id, syntheticItem);
        registerAssistantItemByTurnExchangeId(syntheticItem);
        registerGeneratedImageSyntheticItem({
          syntheticItem,
          parentUserId: msg.id,
          parentMessage: msg,
          toolMessages: generatedImageToolMessages,
          mapping,
        });
      }
    }

    const generatedToolEntries = collectGeneratedImageToolMessagesFromMapping(mapping);

    for (const entry of generatedToolEntries) {
      const toolMessage = entry.message;
      const toolId = toolMessage?.id || entry.id;

      if (!toolId || consumedGeneratedToolIds.has(toolId)) {
        continue;
      }

      const userAncestorId = findNearestUserAncestorId(mapping, toolId);
      const promptParentMessages = collectImageToolPromptParentMessages(mapping, toolId);
      const parentItem = userAncestorId ? byId.get(userAncestorId) : null;
      const parentMessage =
        parentItem?.rawMessage ||
        (userAncestorId ? mapping?.[userAncestorId]?.message : null) ||
        {
          id: entry.parentId || toolId,
          create_time: toolMessage?.create_time ?? null,
          metadata: {},
        };
      const parentUserMessageId =
        userAncestorId ||
        (parentMessage?.author?.role === "user" ? parentMessage.id || "" : "");
      const existingSyntheticItem = parentUserMessageId
        ? generatedImageSyntheticByParentId.get(parentUserMessageId)
        : null;

      if (existingSyntheticItem) {
        existingSyntheticItem.toolMessages = mergeGeneratedToolMessages(
          existingSyntheticItem.toolMessages,
          [toolMessage]
        );

        const recoveredImages = collectImageAssetsFromMessage(parentMessage, [toolMessage]);
        existingSyntheticItem.dataImages =
          typeof CGO.mergeImageListsPreferData === "function"
            ? CGO.mergeImageListsPreferData(
              existingSyntheticItem.dataImages || [],
              recoveredImages
            )
            : CGO.dedupeImages([
              ...(existingSyntheticItem.dataImages || []),
              ...recoveredImages,
            ]);
        existingSyntheticItem.imagePromptSeeds = mergePromptLists(
          existingSyntheticItem.imagePromptSeeds || [],
          collectGeneratedImagePromptSeeds(
            parentMessage,
            [toolMessage],
            promptParentMessages
          )
        );

        consumedGeneratedToolIds.add(toolId);
        registerGeneratedImageSyntheticItem({
          syntheticItem: existingSyntheticItem,
          parentUserId: parentUserMessageId || userAncestorId || "",
          parentMessage,
          toolMessages: [toolMessage],
          mapping,
        });

        continue;
      }

      let syntheticId = `${parentMessage.id || toolId}:generated-image`;
      let syntheticIndex = 1;
      while (byId.has(syntheticId)) {
        syntheticId = `${parentMessage.id || toolId}:generated-image:${syntheticIndex}`;
        syntheticIndex += 1;
      }

      const syntheticItem = buildSyntheticGeneratedImageAssistantItem(
        parentMessage,
        [toolMessage],
        syntheticId
      );
      syntheticItem.imagePromptSeeds = mergePromptLists(
        syntheticItem.imagePromptSeeds || [],
        collectGeneratedImagePromptSeeds(
          parentMessage,
          [toolMessage],
          promptParentMessages
        )
      );

      const insertMode = insertAfterNormalizedMessage(
        normalized,
        userAncestorId,
        syntheticItem
      );

      byId.set(syntheticItem.id, syntheticItem);
      registerAssistantItemByTurnExchangeId(syntheticItem);
      consumedGeneratedToolIds.add(toolId);
      registerGeneratedImageSyntheticItem({
        syntheticItem,
        parentUserId: parentUserMessageId || userAncestorId || "",
        parentMessage,
        toolMessages: [toolMessage],
        mapping,
      });

    }

    for (const entry of pendingThoughts) {
      const thoughtMessage = mapping?.[entry.id]?.message || null;
      const toolOrCitationThought = isToolOrCitationThought(thoughtMessage, mapping);
      const ownershipGeneratedImageTarget = !toolOrCitationThought
        ? findGeneratedImageSyntheticTargetByOwnership(entry.id)
        : null;
      const imageThought = !!ownershipGeneratedImageTarget;
      let target = null;

      if (ownershipGeneratedImageTarget) {
        target = ownershipGeneratedImageTarget;
      }

      if (!target) {
        target = findAssistantTargetForThoughtByTurnExchangeId(thoughtMessage);
      }

      if (!target) {
        const targetId = findThoughtTargetMessageId(entry.id, mapping);
        target = targetId ? byId.get(targetId) : null;
      }

      if (target) {
        target.thoughts.push(...entry.thoughts);
        target.hasThoughts = target.thoughts.length > 0;
        continue;
      }

      // 紐づけ先が見つからない場合だけ単独表示にフォールバック
      normalized.push({
        id: entry.id,
        role: "assistant",
        text: "",
        thoughts: entry.thoughts,
        hasThoughts: entry.thoughts.length > 0,
        createTime: mapping?.[entry.id]?.message?.create_time ?? null,
        rawMessage: mapping?.[entry.id]?.message || null,
        toolMessages: [],
        dataImages: [],
        inlineImages: [],
        renderText: "",
        visibleAttachments: [],
        visibleImages: [],
        isVoiceTranscription: !!mapping?.[entry.id]?.message?.metadata?.cgo?.is_voice_transcription,
        voiceDirection: mapping?.[entry.id]?.message?.metadata?.cgo?.voice_direction || "",
        hasVoiceAudio: !!mapping?.[entry.id]?.message?.metadata?.cgo?.has_voice_audio,
      });
    }

    return normalized;
  }

  /**
   * Test whether text looks like a JSON blob.
   *
   * @param {string} text - Candidate text.
   * @returns {boolean} `true` when the text looks like JSON.
   */
  function looksLikeJsonBlob(text) {
    const trimmed = text.trim();

    return (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    );
  }

  /**
   * Detect image-generation signals inside message metadata.
   *
   * @param {Object} message - Raw message payload.
   * @returns {boolean} `true` when metadata suggests image generation.
   */
  function hasImageMetadataSignature(message) {
    const metadata = message?.metadata;
    if (!metadata || typeof metadata !== "object") return false;

    const json = JSON.stringify(metadata);

    return /image[_-]?gen|generated[_-]?image|estuary|image_asset|asset_pointer/i.test(json);
  }

  /**
   * Detect JSON parameter blobs that resemble image-generation requests.
   *
   * @param {string} text - Candidate JSON text.
   * @returns {boolean} `true` when the JSON shape looks image-related.
   */
  function hasJsonImageParamShape(text) {
    if (!text) return false;
    const trimmed = text.trim();
    if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return false;

    return /"size"\s*:|"n"\s*:|"quality"\s*:|"background"\s*:|"prompt"\s*:/i.test(trimmed);
  }

  /**
   * Decide whether a message most likely represents an image-generation interaction.
   *
   * @param {Object} message - Raw message payload.
   * @returns {boolean} `true` when the message looks image-generation related.
   */
  function isLikelyImageGenerationMessage(message) {
    if (!message || typeof message !== "object") return false;

    const parts = Array.isArray(message?.content?.parts)
      ? message.content.parts.filter((v) => typeof v === "string")
      : [];

    const text = parts.join("\n").trim();

    if (hasJsonImageParamShape(text)) {
      return true;
    }

    if (CGO.matchesGeneratedImagePrefix(text)) {
      return true;
    }

    if (hasImageMetadataSignature(message)) {
      return true;
    }

    return false;
  }

  /**
   * Collect short image-generation hints from message text and metadata.
   *
   * @param {Object} message - Raw message payload.
   * @returns {string[]} Unique hint strings.
   */
  function extractImageHintsFromMessage(message) {
    if (!isLikelyImageGenerationMessage(message)) {
      return [];
    }

    const hints = [];

    const parts = Array.isArray(message?.content?.parts)
      ? message.content.parts
      : [];

    for (const part of parts) {
      if (typeof part !== "string") continue;

      const text = part.trim();
      if (!text) continue;
      if (looksLikeJsonBlob(text)) continue;

      // 短い画像ラベルだけ許可
      if (CGO.matchesGeneratedImagePrefix(text)) {
        hints.push(text);
      }
    }

    const metadata = message?.metadata;
    if (metadata && typeof metadata === "object") {
      for (const [key, value] of Object.entries(metadata)) {
        if (typeof value !== "string") continue;
        if (/^(image_gen_title|async_task_title)$/i.test(key)) continue;

        const text = value.trim();
        if (!text) continue;
        if (looksLikeJsonBlob(text)) continue;
        if (text.length > 120) continue;

        if (
          /alt|caption|title|label|image/i.test(key) &&
          !/^https?:\/\//i.test(text)
        ) {
          hints.push(text);
        }
      }
    }

    return [...new Set(hints)];
  }

  /**
   * Test whether a value is an array with at least one item.
   *
   * @param {*} value - Value to inspect.
   * @returns {boolean} `true` when the value is a non-empty array.
   */
  function isNonEmptyArray(value) {
    return Array.isArray(value) && value.length > 0;
  }

  /**
   * Remove duplicate images while preserving order.
   *
   * @param {Object[]} images - Candidate image list.
   * @returns {Object[]} Deduplicated image metadata.
   */
  function dedupeImages(images) {
    const out = [];
    const seen = new Set();

    for (const image of images || []) {
      if (!image || typeof image !== "object") continue;

      const key =
        image.embeddedUrl ||
        image.url ||
        image.fileId ||
        `${image.alt || ""}:${image.hint || ""}:${image.source || ""}`;

      if (seen.has(key)) continue;
      seen.add(key);
      out.push(image);
    }

    return out;
  }

  /**
   * Create an empty normalized image metadata object.
   *
   * @returns {Object} Blank image metadata template.
   */
  function createEmptyImageMeta() {
    return {
      url: "",
      fileId: "",
      alt: "",
      title: "",
      hint: "",
      thumbnailUrl: "",
      originalUrl: "",
      sourceUrl: "",
      fileName: "",
      mimeType: "",
      fileSizeBytes: 0,
      width: 0,
      height: 0,
      source: "",
      unresolved: false,
      embeddedUrl: null,
      localPath: "",
      skipReason: "",
    };
  }

  /**
   * Normalize an image metadata object by applying defaults and numeric coercions.
   *
   * @param {Object} image - Partial image metadata.
   * @returns {Object} Normalized image metadata.
   */
  function normalizeImageMeta(image) {
    return {
      ...createEmptyImageMeta(),
      ...(image || {}),
      fileSizeBytes: Number(image?.fileSizeBytes || 0),
      width: Number(image?.width || 0),
      height: Number(image?.height || 0),
      unresolved: !!image?.unresolved,
    };
  }

  /**
   * Build a merge key used to identify equivalent image records.
   *
   * @param {Object} image - Image metadata.
   * @returns {string} Merge key string.
   */
  function getImageMergeKey(image) {
    return (
      image?.fileId ||
      image?.url ||
      `${image?.fileName || ""}:${image?.width || 0}x${image?.height || 0}:${image?.source || ""}`
    );
  }

  /**
   * Merge two image metadata records, preferring populated fields from the primary record.
   *
   * @param {Object} primary - Preferred image metadata.
   * @param {Object} fallback - Fallback image metadata.
   * @returns {Object} Merged image metadata.
   */
  function mergeImageMeta(primary, fallback) {
    const a = CGO.normalizeImageMeta(primary);
    const b = CGO.normalizeImageMeta(fallback);

    return {
      ...a,
      url: choosePreferredImageUrl(a.url, b.url),
      fileId: a.fileId || b.fileId,
      alt: a.alt || b.alt,
      title: a.title || b.title,
      hint: a.hint || b.hint,
      thumbnailUrl: a.thumbnailUrl || b.thumbnailUrl,
      originalUrl: a.originalUrl || b.originalUrl,
      sourceUrl: a.sourceUrl || b.sourceUrl,
      fileName: a.fileName || b.fileName,
      mimeType: a.mimeType || b.mimeType,
      fileSizeBytes: a.fileSizeBytes || b.fileSizeBytes,
      width: a.width || b.width,
      height: a.height || b.height,
      source: a.source || b.source,
      unresolved: a.unresolved && !b.url ? true : a.unresolved,
      embeddedUrl: a.embeddedUrl || b.embeddedUrl || null,
      localPath: a.localPath || b.localPath || "",
      skipReason: a.skipReason || b.skipReason || "",
    };
  }

  /**
   * Merge API-derived and DOM-derived image metadata, preferring richer data entries.
   *
   * @param {Object[]} dataImages - Images extracted from message data.
   * @param {Object[]} domImages - Images extracted from the rendered DOM.
   * @returns {Object[]} Merged image list.
   */
  function mergeImageListsPreferData(dataImages, domImages) {
    const map = new Map();

    for (const image of dataImages || []) {
      const normalized = CGO.normalizeImageMeta(image);
      map.set(getImageMergeKey(normalized), normalized);
    }

    for (const image of domImages || []) {
      const normalized = CGO.normalizeImageMeta(image);
      const key = getImageMergeKey(normalized);

      if (map.has(key)) {
        map.set(key, mergeImageMeta(map.get(key), normalized));
        continue;
      }

      let matchedKey = null;
      for (const [existingKey, existing] of map.entries()) {
        if (
          (normalized.fileId && existing.fileId && normalized.fileId === existing.fileId) ||
          (normalized.url && existing.url && normalized.url === existing.url)
        ) {
          matchedKey = existingKey;
          break;
        }
      }

      if (matchedKey) {
        map.set(matchedKey, mergeImageMeta(map.get(matchedKey), normalized));
      } else {
        map.set(key, normalized);
      }
    }

    return Array.from(map.values());
  }

  /**
   * Process items with a bounded number of concurrent worker executions.
   *
   * @param {Array} items - Items to process.
   * @param {Function} worker - Async worker invoked with `(item, index)`.
   * @param {number} [concurrency=3] - Maximum concurrent workers.
   * @returns {Promise<void>} Resolves when all items are processed.
   */
  async function runWithConcurrency(items, worker, concurrency = 3) {
    const safeConcurrency = Math.max(1, Math.min(concurrency, items.length || 1));
    let index = 0;

    /**
     * Continuously pulls the next available item index and invokes `worker` on it until no items remain.
     *
     * This runner increments a shared `index` and processes items[index] in a loop, exiting when the index reaches `items.length`.
     * It is intended to be used as one concurrent worker in a pool created by `runWithConcurrency`.
     * @returns {Promise<void>} Resolves when this runner has processed all items assigned to it.
     */
    async function runner() {
      while (true) {
        const currentIndex = index++;
        if (currentIndex >= items.length) break;
        await worker(items[currentIndex], currentIndex);
      }
    }

    await Promise.all(
      Array.from({ length: safeConcurrency }, () => runner())
    );
  }

  /**
   * Extract a message id from a rendered conversation turn element.
   *
   * @param {Element} turnEl - Conversation turn element.
   * @returns {?string} Message id or `null`.
   */
  function extractMessageIdFromTurn(turnEl) {
    const imageContainer = turnEl.querySelector('[id^="image-"]');
    if (imageContainer?.id) {
      return imageContainer.id.replace(/^image-/, "");
    }

    return null;
  }

  /**
   * Collect visible conversation turn articles from the page for export-time DOM scraping.
   *
   * @returns {Element[]} Connected conversation turn elements.
   */
  function getTurnArticlesForExport() {
    const root = document.querySelector("main");
    if (!root) return [];
    
    return Array.from(
      root.querySelectorAll('article[data-testid^="conversation-turn-"]')
    ).filter((node) => node && node.isConnected);
  }

  /**
   * Guess a filename from a URL path.
   *
   * @param {string} url - Candidate URL.
   * @returns {string} Filename or an empty string.
   */
  function guessFileNameFromUrl(url) {
    try {
      const u = new URL(url, location.origin);
      return u.pathname.split("/").pop() || "";
    } catch {
      return "";
    }
  }

  /**
   * Extract rendered image metadata from a conversation turn DOM node.
   *
   * @param {Element} turnEl - Conversation turn element.
   * @returns {Object[]} Deduplicated image metadata from the DOM.
   */
  function extractImagesFromTurn(turnEl) {
    const byUrl = new Map();
    const imgNodes = turnEl.querySelectorAll("img");

    for (const img of imgNodes) {
      const url = img.currentSrc || img.src || "";
      if (!url) continue;

      const alt = (img.alt || "").trim();
      const width = Number(img.getAttribute("width") || img.naturalWidth || 0);
      const height = Number(img.getAttribute("height") || img.naturalHeight || 0);
      const fileId = extractFileIdFromEstuaryUrl(url);

      const score =
        (alt ? 1000 : 0) +
        (width * height) +
        (img.id ? 10 : 0);

      const prev = byUrl.get(url);
      const candidate = CGO.normalizeImageMeta({
        url,
        alt,
        width,
        height,
        fileId,
        fileName: guessFileNameFromUrl(url),
        source: "dom",
      });

      if (!prev || score > prev.score) {
        byUrl.set(url, { ...candidate, score });
      }
    }

    return Array.from(byUrl.values()).map(({ score, ...item }) => item);
  }

  /**
   * Extract user-uploaded image assets from a raw user message payload.
   *
   * @param {Object} message - Raw message payload.
   * @returns {Object[]} User image metadata.
   */
  function extractUserImagesFromMessage(message) {
    const parts = message?.content?.parts;
    if (!Array.isArray(parts)) return [];

    const images = [];

    for (const part of parts) {
      if (
        part &&
        typeof part === "object" &&
        part.content_type === "image_asset_pointer"
      ) {
        const asset = part.asset_pointer || "";
        const fileId = extractFileIdFromAssetPointer(asset);

        if (fileId) {
          images.push({
            fileId,
            url: `https://chatgpt.com/backend-api/estuary/content?id=${fileId}`,
            source: "user-asset-pointer",
          });
        }
      }
    }

    return images;
  }

  /**
   * Extract downloadable attachment links from a rendered conversation turn.
   *
   * @param {Element} turnEl - Conversation turn element.
   * @returns {Object[]} Attachment link metadata.
   */
  function extractAttachmentsFromTurn(turnEl) {
    const results = [];
    const seen = new Set();

    const links = turnEl.querySelectorAll("a[href]");

    for (const link of links) {
      const url = link.href || "";
      const name = (link.textContent || "").trim();

      if (!url) continue;

      const looksLikeFile =
        link.hasAttribute("download") ||
        /\/files?\//i.test(url) ||
        /download/i.test(url);

      if (!looksLikeFile) continue;
      if (seen.has(url)) continue;

      seen.add(url);

      results.push({
        name: name || url,
        url,
        kind: "file",
      });
    }

    return results;
  }

  /**
   * Detect whether text is a pure JSON image-parameter blob.
   *
   * @param {string} text - Candidate text.
   * @returns {boolean} `true` when the text looks like image params only.
   */
  function isPureJsonParamText(text) {
    if (!text) return false;

    const trimmed = text.trim();

    if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
      return false;
    }

    return /"size"\s*:|"n"\s*:|"quality"\s*:|"background"\s*:|"prompt"\s*:/i.test(trimmed);
  }

  /**
   * Infer whether a rendered conversation turn belongs to the user or assistant.
   *
   * @param {Element} turnEl - Conversation turn element.
   * @returns {?string} `"user"`, `"assistant"`, or `null`.
   */
  function getTurnRoleFromDom(turnEl) {
    if (!turnEl) return null;

    const directRole =
      turnEl.getAttribute("data-turn") ||
      turnEl.dataset?.turn;

    if (directRole === "user" || directRole === "assistant") {
      return directRole;
    }

    const roleNode = turnEl.querySelector("[data-message-author-role]");
    const nestedRole = roleNode?.getAttribute("data-message-author-role") || null;

    if (nestedRole === "user" || nestedRole === "assistant") {
      return nestedRole;
    }

    return null;
  }

  /**
   * Extract the estuary file id from a ChatGPT estuary URL.
   *
   * @param {string} url - Candidate estuary URL.
   * @returns {string} File id or an empty string.
   */
  function extractFileIdFromEstuaryUrl(url) {
    if (typeof url !== "string") return "";

    try {
      const u = new URL(url, location.origin);
      if (!u.pathname.includes("/backend-api/estuary/content")) return "";
      return u.searchParams.get("id") || "";
    } catch {
      return "";
    }
  }

  /**
   * Read ChatGPT file metadata from the lightweight `/simple` endpoint.
   *
   * @param {string} fileId - File id.
   * @param {string} [authorization=""] - Optional authorization header.
   * @returns {Promise<Object>} Metadata JSON object.
   */
  async function getFileSimpleMetadata(fileId, authorization = "") {
    if (!fileId) return {};

    if (FILE_SIMPLE_METADATA_CACHE.has(fileId)) {
      const cached = FILE_SIMPLE_METADATA_CACHE.get(fileId);
      const expiry = DOT_FILE_METADATA_EXPIRY.get(fileId);
      if (cached instanceof Promise || !DOT_FILE_ROOM_IDS.has(fileId) || expiry > Date.now()) {
        CGO.log("[export] files/simple cache hit", { fileId });
        return cached instanceof Promise ? await cached : cached;
      }
      FILE_SIMPLE_METADATA_CACHE.delete(fileId);
      DOT_FILE_METADATA_EXPIRY.delete(fileId);
    }

    const request = (async () => {
      const headers = new Headers();
      if (authorization) {
        headers.set("authorization", authorization);
      }

      const roomId = DOT_FILE_ROOM_IDS.get(fileId);
      const path = roomId
        ? `/backend-api/messaging/rooms/${encodeURIComponent(roomId)}/files/${encodeURIComponent(fileId)}`
        : `/backend-api/files/${encodeURIComponent(fileId)}/simple`;
      const response = await fetch(
        path,
        {
          method: "GET",
          credentials: "include",
          headers,
        }
      );

      const contentType = response.headers.get("content-type") || "";
      let data = null;

      if (/application\/json/i.test(contentType)) {
        try {
          data = await response.json();
        } catch (_) {
          data = null;
        }
      }

      if (!response.ok) {
        const error = CGO.createHttpError(response, "files/simple metadata");
        if (data?.detail) {
          error.detail = data.detail;
        }

        CGO.log("[warn] files/simple metadata failed", {
          fileId,
          status: response.status,
          code: CGO.classifyFetchError(error),
          detail: error.detail,
        });

        throw error;
      }

      if (!data) {
        data = await response.json();
      }

      CGO.log("[export] files/simple metadata resolved", {
        fileId,
        isProject: !!data?.is_project,
        isLibraryFile: !!data?.is_library_file,
        hasGizmoId: !!data?.gizmo_id,
      });

      const metadata = roomId ? { ...data, file_name: data?.name || "" } : data || {};
      if (roomId) {
        let expiry = Date.now() + DOT_CACHE_REFRESH_MS;
        try {
          const signedExpiry = Date.parse(new URL(metadata.download_url).searchParams.get("se"));
          if (Number.isFinite(signedExpiry)) expiry = Math.min(expiry, signedExpiry - 30000);
        } catch (_) {
          // URLs without an explicit expiry use the short default cache lifetime.
        }
        DOT_FILE_METADATA_EXPIRY.set(fileId, expiry);
      }
      FILE_SIMPLE_METADATA_CACHE.set(fileId, metadata);
      return metadata;
    })();

    FILE_SIMPLE_METADATA_CACHE.set(fileId, request);

    try {
      return await request;
    } catch (error) {
      FILE_SIMPLE_METADATA_CACHE.delete(fileId);
      throw error;
    }
  }

  /**
   * Resolve a signed download URL for an interpreter sandbox file.
   *
   * @param {string} conversationId - Conversation id.
   * @param {string} messageId - Message id that owns the sandbox file.
   * @param {string} sandboxPath - Sandbox file path.
   * @param {string} [authorization=""] - Optional authorization header.
   * @returns {Promise<string>} Signed download URL or an empty string.
   */
  async function resolveSandboxDownloadUrl(
    conversationId,
    messageId,
    sandboxPath,
    authorization = ""
  ) {
    if (!conversationId || !messageId || !sandboxPath) return "";

    const cacheKey = getSandboxDownloadResolveCacheKey(conversationId, messageId, sandboxPath);
    if (SANDBOX_DOWNLOAD_RESOLVE_CACHE.has(cacheKey)) {
      const cached = SANDBOX_DOWNLOAD_RESOLVE_CACHE.get(cacheKey);
      CGO.log("[export] sandbox download resolve cache hit", {
        conversationId,
        messageId,
        sandboxPath,
      });
      if (!(cached instanceof Promise) && cached?.errorCode) {
        throw createDownloadResolveCachedError(cached, "Sandbox download resolve");
      }
      return cached instanceof Promise ? await cached : cached;
    }

    const request = (async () => {
      const url =
        `/backend-api/conversation/${encodeURIComponent(conversationId)}` +
        `/interpreter/download` +
        `?message_id=${encodeURIComponent(messageId)}` +
        `&sandbox_path=${encodeURIComponent(sandboxPath.replace(/^sandbox:/, ""))}`;

      const headers = new Headers();
      if (authorization) {
        headers.set("authorization", authorization);
      }

      const res = await fetch(url, {
        method: "GET",
        headers,
        credentials: "include",
      });

      if (!res.ok) {
        throw CGO.createHttpError(res, "Sandbox download resolve");
      }

      const data = await res.json();
      const downloadUrl = typeof data?.download_url === "string" ? data.download_url : "";

      if (downloadUrl) {
        saveFileDownloadResolveToPageCache({
          fileId: buildSandboxFileId(messageId, sandboxPath),
          conversationId,
          data,
          sandboxPath,
          messageId,
        });
      }

      return downloadUrl;
    })();

    SANDBOX_DOWNLOAD_RESOLVE_CACHE.set(cacheKey, request);

    try {
      const downloadUrl = await request;
      if (downloadUrl) {
        SANDBOX_DOWNLOAD_RESOLVE_CACHE.set(cacheKey, downloadUrl);
      } else {
        SANDBOX_DOWNLOAD_RESOLVE_CACHE.delete(cacheKey);
      }
      return downloadUrl;
    } catch (error) {
      if (isCacheableDownloadResolveError(error)) {
        const failure = buildDownloadResolveFailureData(error);
        saveFileDownloadResolveToPageCache({
          fileId: buildSandboxFileId(messageId, sandboxPath),
          conversationId,
          data: failure,
          sandboxPath,
          messageId,
        });
        SANDBOX_DOWNLOAD_RESOLVE_CACHE.set(cacheKey, {
          errorCode: failure.error_code,
          errorStatus: failure.error_status,
          errorDetail: failure.error_detail,
        });
      } else {
        SANDBOX_DOWNLOAD_RESOLVE_CACHE.delete(cacheKey);
      }
      throw error;
    }
  };

  /**
   * Resolve a signed ChatGPT file download URL from a file id.
   *
   * @param {string} fileId - File id.
   * @param {string} conversationId - Conversation id.
   * @param {string} [authorization=""] - Optional authorization header.
   * @returns {Promise<string>} Signed download URL or an empty string.
   */
  async function resolveDownloadUrlFromFileId(fileId, conversationId, authorization = "") {
    if (!fileId) return "";

    if (DOT_FILE_ROOM_IDS.has(fileId)) {
      const metadata = await getFileSimpleMetadata(fileId, authorization);
      const downloadUrl = metadata?.download_url;
      if (typeof downloadUrl !== "string" || !/^https:\/\//i.test(downloadUrl)) {
        throw createDetailError("http", "download_url missing", "Dot file resolve");
      }
      return downloadUrl;
    }

    const cacheKey = getFileDownloadResolveCacheKey(fileId, conversationId);
    if (FILE_DOWNLOAD_RESOLVE_CACHE.has(cacheKey)) {
      const cached = FILE_DOWNLOAD_RESOLVE_CACHE.get(cacheKey);
      CGO.log("[export] files/download resolve cache hit", {
        fileId,
        hasConversationId: !!conversationId,
      });
      if (!(cached instanceof Promise) && cached?.errorCode) {
        throw createDownloadResolveCachedError(cached, "files/download resolve");
      }
      return cached instanceof Promise ? await cached : cached;
    }

    const request = (async () => {
      let metadata = null;
      let useLegacyDownload = false;

      try {
        metadata = await getFileSimpleMetadata(fileId, authorization);
        useLegacyDownload = !metadata?.gizmo_id;
      } catch (error) {
        if (error?.status === 404 || error?.code === "not_found") {
          useLegacyDownload = true;
          CGO.log("[export] files/simple unavailable; using legacy download", {
            fileId,
            status: error.status,
            code: CGO.classifyFetchError(error),
          });
        } else {
          CGO.log("[warn] files/simple metadata blocking download resolve", {
            fileId,
            status: error?.status,
            code: CGO.classifyFetchError(error),
            detail: error?.detail,
          });
          throw error;
        }
      }

      if (useLegacyDownload && !conversationId) return "";

      const params = new URLSearchParams();
      const gizmoId = String(metadata?.gizmo_id || "");

      if (gizmoId) {
        params.set("gizmo_id", gizmoId);
        params.set("post_id", "");
        params.set("inline", "false");
        params.set("download_intent", "false");
      } else {
        params.set("conversation_id", conversationId);
        params.set("inline", "false");
      }

      const url = `/backend-api/files/download/${encodeURIComponent(fileId)}?${params}`;

      const headers = new Headers();
      if (authorization) {
        headers.set("authorization", authorization);
      }

      CGO.log("[export] files/download resolve start", {
        fileId,
        mode: gizmoId ? "gizmo" : "conversation",
        hasGizmoId: !!gizmoId,
        isProject: !!metadata?.is_project,
        isLibraryFile: !!metadata?.is_library_file,
      });

      const response = await fetch(url, {
        method: "GET",
        credentials: "include",
        headers,
      });

      const contentType = response.headers.get("content-type") || "";
      let data = null;

      if (/application\/json/i.test(contentType)) {
        try {
          data = await response.json();
        } catch (_) {
          data = null;
        }
      }

      if (!response.ok) {
        if (data?.detail === "File not found") {
          const error = createDetailError("expired", data.detail, "files/download resolve");
          error.status = response.status;
          error.contentType = contentType;
          CGO.log("[warn] files/download resolve failed", {
            fileId,
            mode: gizmoId ? "gizmo" : "conversation",
            status: response.status,
            code: CGO.classifyFetchError(error),
            detail: error.detail,
          });
          throw error;
        }
        const error = CGO.createHttpError(response, "files/download resolve");
        if (data?.detail) {
          error.detail = data.detail;
        }
        CGO.log("[warn] files/download resolve failed", {
          fileId,
          mode: gizmoId ? "gizmo" : "conversation",
          status: response.status,
          code: CGO.classifyFetchError(error),
          detail: error.detail,
        });
        throw error;
      }

      if (!data) {
        data = await response.json();
      }

      if (data?.detail === "File not found") {
        const error = createDetailError("expired", data.detail, "files/download resolve");
        error.status = response.status;
        error.contentType = contentType;
        CGO.log("[warn] files/download resolve failed", {
          fileId,
          mode: gizmoId ? "gizmo" : "conversation",
          status: response.status,
          code: CGO.classifyFetchError(error),
          detail: error.detail,
        });
        throw error;
      }

      if (data?.status && data.status !== "success") {
        const error = createDetailError("http", data.detail || data.status, "files/download resolve");
        error.status = response.status;
        error.contentType = contentType;
        CGO.log("[warn] files/download resolve failed", {
          fileId,
          mode: gizmoId ? "gizmo" : "conversation",
          status: response.status,
          apiStatus: data.status,
          code: CGO.classifyFetchError(error),
          detail: error.detail,
        });
        throw error;
      }

      const downloadUrl = typeof data?.download_url === "string" ? data.download_url : "";

      CGO.log("[export] files/download resolve succeeded", {
        fileId,
        mode: gizmoId ? "gizmo" : "conversation",
        hasDownloadUrl: !!downloadUrl,
        hasSignature: hasUrlSignature(downloadUrl),
      });

      if (!downloadUrl) {
        const error = createDetailError("http", "download_url missing", "files/download resolve");
        error.status = response.status;
        error.contentType = contentType;
        throw error;
      }

      saveFileDownloadResolveToPageCache({
        fileId,
        conversationId,
        data,
        gizmoId,
      });

      return downloadUrl;
    })();

    FILE_DOWNLOAD_RESOLVE_CACHE.set(cacheKey, request);

    try {
      const downloadUrl = await request;
      if (downloadUrl) {
        FILE_DOWNLOAD_RESOLVE_CACHE.set(cacheKey, downloadUrl);
      } else {
        FILE_DOWNLOAD_RESOLVE_CACHE.delete(cacheKey);
      }
      return downloadUrl;
    } catch (error) {
      if (isCacheableDownloadResolveError(error)) {
        const failure = buildDownloadResolveFailureData(error);
        saveFileDownloadResolveToPageCache({
          fileId,
          conversationId,
          data: failure,
        });
        FILE_DOWNLOAD_RESOLVE_CACHE.set(cacheKey, {
          errorCode: failure.error_code,
          errorStatus: failure.error_status,
          errorDetail: failure.error_detail,
        });
      } else {
        FILE_DOWNLOAD_RESOLVE_CACHE.delete(cacheKey);
      }
      throw error;
    }
  }

  CGO.buildExportChain = buildExportChain;
  CGO.classifyFetchError = classifyFetchError;
  CGO.createHttpError = createHttpError;
  CGO.dedupeAttachments = dedupeAttachments;
  CGO.dedupeImages = dedupeImages;
  CGO.extractAttachmentsFromMessageData = extractAttachmentsFromMessageData;
  CGO.extractAttachmentsFromMetadataAttachments = extractAttachmentsFromMetadataAttachments;
  CGO.extractAttachmentsFromTurn = extractAttachmentsFromTurn;
  CGO.extractImageAssetsFromMessageData = extractImageAssetsFromMessageData;
  CGO.extractImageAssetsFromToolMessage = extractImageAssetsFromToolMessage;
  CGO.extractImageHintsFromMessage = extractImageHintsFromMessage;
  CGO.extractImagesFromTurn = extractImagesFromTurn;
  CGO.extractMessageIdFromTurn = extractMessageIdFromTurn;
  CGO.extractSandboxArtifacts = extractSandboxArtifacts;
  CGO.extractUserImagesFromMessage = extractUserImagesFromMessage;
  CGO.formatBytes = formatBytes;
  CGO.getFileSimpleMetadata = getFileSimpleMetadata;
  CGO.getAttachmentIcon = getAttachmentIcon;
  CGO.getConversationFromCache = getConversationFromCache;
  CGO.getConversationForExport = getConversationForExport;
  CGO.getConversationIdFromLocation = getConversationIdFromLocation;
  CGO.getProjectGizmoIdFromLocation = getProjectGizmoIdFromLocation;
  CGO.buildChatgptWebConversationUrl = buildChatgptWebConversationUrl;
  CGO.getTurnArticlesForExport = getTurnArticlesForExport;
  CGO.getTurnRoleFromDom = getTurnRoleFromDom;
  CGO.guessAttachmentKind = guessAttachmentKind;
  CGO.hasUrlSignature = hasUrlSignature;
  CGO.isNonEmptyArray = isNonEmptyArray;
  CGO.mergeImageListsPreferData = mergeImageListsPreferData;
  CGO.normalizeImageMeta = normalizeImageMeta;
  CGO.normalizeMaybeRelativeChatgptUrl = normalizeMaybeRelativeChatgptUrl;
  CGO.normalizeMessagesForExport = normalizeMessagesForExport;
  CGO.prepareInlineImageData = prepareInlineImageData;
  CGO.choosePreferredImageUrl = choosePreferredImageUrl;
  CGO.resolveDownloadUrlFromFileId = resolveDownloadUrlFromFileId;
  CGO.resolveSandboxDownloadUrl = resolveSandboxDownloadUrl;
  CGO.runWithConcurrency = runWithConcurrency;
})();
