const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function makeConversation(messageIds, historyComplete) {
  const mapping = {};
  let parent = null;

  for (const id of messageIds) {
    mapping[id] = {
      id,
      parent,
      children: [],
      message: {
        id,
        author: { role: "user" },
        content: { content_type: "text", parts: [id] },
        metadata: {},
      },
    };

    if (parent) mapping[parent].children.push(id);
    parent = id;
  }

  const conversation = {
    conversation_id: "conversation-1",
    current_node: parent,
    mapping,
  };

  if (historyComplete !== undefined) {
    conversation.__cgo_paginated_history = true;
    conversation.__cgo_history_complete = historyComplete;
  }

  return conversation;
}

function loadDataModule({ pathname = "/c/conversation-1", fetch = async () => new Response("unavailable", { status: 503 }) } = {}) {
  const window = {
    __CGO: {
      getConversationIdFromLocation() {
        return "conversation-1";
      },
      createHttpError(response, context) {
        return new Error(`${context}: ${response.status}`);
      },
      log() {},
    },
  };
  const context = vm.createContext({
    window,
    globalThis: window,
    location: {
      origin: "https://chatgpt.com",
      pathname,
    },
    URL,
    URLSearchParams,
    Headers,
    Response,
    Request,
    fetch,
    structuredClone,
    setTimeout,
    clearTimeout,
    console,
  });

  const dataPath = path.join(__dirname, "..", "content", "data.js");
  vm.runInContext(fs.readFileSync(dataPath, "utf8"), context, {
    filename: dataPath,
  });

  return window.__CGO;
}

test("export completes history when a stream-only cache has no completion marker", async () => {
  const CGO = loadDataModule();
  const partial = makeConversation(["latest"], undefined);
  const complete = makeConversation(["oldest", "latest"], true);
  const requests = [];

  CGO.getConversationFromCache = async (_conversationId, options = {}) => {
    requests.push(options);
    return options.complete === true ? complete : partial;
  };

  const exported = await CGO.getConversationForExport("conversation-1");

  assert.equal(exported.__cgo_history_complete, true);
  assert.deepEqual(Object.keys(exported.mapping), ["oldest", "latest"]);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].complete, true);
});

test("export fails instead of silently using a markerless partial cache", async () => {
  const CGO = loadDataModule();
  const partial = makeConversation(["latest"], undefined);

  CGO.getConversationFromCache = async (_conversationId, options = {}) => {
    if (options.complete === true) {
      throw new Error("History completion unavailable");
    }
    return partial;
  };

  await assert.rejects(
    () => CGO.getConversationForExport("conversation-1"),
    /History completion unavailable/
  );
});

test("export rejects an incomplete cache even when completion returns without an error", async () => {
  const CGO = loadDataModule();
  const partial = makeConversation(["latest"], false);
  CGO.getConversationFromCache = async () => partial;

  await assert.rejects(
    () => CGO.getConversationForExport("conversation-1"),
    /Conversation history is incomplete/
  );
});


test("Dot export resolves room ID and loads older messages despite null cursors", async () => {
  const calls = [];
  const dotId = "dot~id";
  const makeItem = (id, sender, seconds) => ({
    id, role: "user", account_user_id: sender,
    created_at: new Date(seconds * 1000).toISOString(),
    content: { text: id, attachments: [] },
  });
  const older = makeItem("older~id", "owner", 1);
  const newer = makeItem("newer~id", "calpico-member-dot", 2);
  let latestItems = [newer];
  const fileId = "CalpicoFile_example";
  const downloadUrl = "https://example.invalid/image.png?sig=test";
  newer.content.attachments.push({ type: "file", file_id: fileId, file: {
    file_id: fileId, name: "image.png", mime_type: "image/png",
  } });
  const CGO = loadDataModule({
    pathname: `/dots/${dotId}`,
    fetch: async (path) => {
      calls.push(path);
      let payload;
      if (path === `/backend-api/tbo/${dotId}`) {
        payload = { messaging_room_id: "room", owner_account_user_id: "owner", display_name: "Dot" };
      } else if (path === `/backend-api/messaging/rooms/room/files/${fileId}`) {
        payload = { id: fileId, name: "image.png", mime_type: "image/png", download_url: downloadUrl };
      } else {
        const url = new URL(path, "https://chatgpt.com");
        assert.equal(url.pathname, "/backend-api/messaging/rooms/room/messages");
        const before = url.searchParams.get("before");
        const items = !before ? latestItems : before === newer.id ? [older, newer] : [];
        payload = { items, prev_cursor: null, next_cursor: null };
      }
      return new Response(JSON.stringify(payload));
    },
  });
  CGO.getConversationFromCache = () => { throw new Error("chat API must not be used"); };
  const conversation = await CGO.getConversationForExport();
  const chain = CGO.buildExportChain(conversation.mapping, conversation.current_node);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.slice(1).map((path) => new URL(path, "https://chatgpt.com").searchParams.get("limit")), ["32", "32", "32"]);
  assert.equal(conversation.title, "Dot");
  assert.equal(conversation.__cgo_history_complete, true);
  assert.equal(chain.length, 2);
  assert.equal(chain[0].author.role, "user");
  assert.equal(chain[1].author.role, "assistant");
  assert.equal(chain[1].author.display_name, "Dot");
  assert.equal(chain[0].author.display_name, undefined);
  const [imageAttachment] = CGO.extractAttachmentsFromMetadataAttachments(chain[1]);
  assert.equal(imageAttachment.kind, "image");
  assert.equal(imageAttachment.fileId, fileId);
  assert.equal(await CGO.resolveDownloadUrlFromFileId(fileId, dotId), downloadUrl);
  assert.equal((await CGO.getFileSimpleMetadata(fileId)).file_name, "image.png");
  assert.equal(calls.length, 5);
  assert.equal(CGO.buildChatgptWebConversationUrl(dotId), `https://chatgpt.com/dots/${dotId}`);

  const newest = makeItem("newest~id", "owner", 3);
  latestItems = [newer, newest];
  const refreshed = await CGO.getConversationForExport();
  const refreshedChain = CGO.buildExportChain(refreshed.mapping, refreshed.current_node);
  assert.deepEqual(Array.from(refreshedChain, (message) => message.id), [older.id, newer.id, newest.id]);
  assert.equal(await CGO.resolveDownloadUrlFromFileId(fileId, dotId), downloadUrl);
  assert.equal(calls.length, 6);
  assert.equal(calls[5], "/backend-api/messaging/rooms/room/messages?limit=32");
});

test("Dot export retries a failed history page with limit 20 and keeps its cursor", async () => {
  const requests = [];
  const item = (id, seconds) => ({
    id, account_user_id: "owner", created_at: new Date(seconds * 1000).toISOString(),
    content: { text: id },
  });
  const CGO = loadDataModule({
    pathname: "/dots/conversation-1",
    fetch: async (path) => {
      if (path.startsWith("/backend-api/tbo/")) {
        return Response.json({ messaging_room_id: "room", owner_account_user_id: "owner" });
      }
      const query = new URL(path, "https://chatgpt.com").searchParams;
      const before = query.get("before");
      const limit = query.get("limit");
      requests.push([before, limit]);
      if (before === "newer~id" && limit === "32") return new Response("unavailable", { status: 503 });
      const items = !before ? [item("newer~id", 2)] : before === "newer~id" ? [item("older~id", 1)] : [];
      return Response.json({ items });
    },
  });

  const conversation = await CGO.getConversationForExport();
  assert.deepEqual(Object.keys(conversation.mapping), ["older~id", "newer~id"]);
  assert.equal(conversation.__cgo_history_complete, true);
  assert.deepEqual(requests, [[null, "32"], ["newer~id", "32"], ["newer~id", "20"], ["older~id", "20"]]);
});
