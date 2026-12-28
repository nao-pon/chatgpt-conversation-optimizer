const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadConfig() {
  const window = {
    __CGO: {},
    addEventListener() {},
    removeEventListener() {},
    postMessage() {},
  };
  const context = vm.createContext({
    window,
    globalThis: window,
    document: {
      body: {},
      documentElement: { lang: "en" },
      getElementById() { return null; },
    },
    location: { pathname: "/c/conversation-1" },
    navigator: { language: "en" },
    chrome: {
      i18n: { getUILanguage: () => "en", getMessage: () => "" },
      storage: { local: {} },
    },
    MutationObserver: class { observe() {} },
    console,
    setTimeout,
    clearTimeout,
    setInterval() { return 1; },
    URL,
  });
  const configPath = path.join(__dirname, "..", "content", "config.js");
  vm.runInContext(fs.readFileSync(configPath, "utf8"), context, {
    filename: configPath,
  });
  return window.__CGO;
}

test("conversation structure risk starts at 80% of the new node reference", () => {
  const CGO = loadConfig();
  const stats = {
    turnCount: 500,
    autoAdjustScore: 1600,
  };
  for (const [mappingCount, level] of [
    [1999, 0],
    [2000, 1],
    [2500, 1],
    [2749, 1],
    [2750, 2],
    [2999, 2],
    [3000, 3],
  ]) {
    assert.equal(CGO.getProjectGuideLevel({ ...stats, mappingCount }), level);
  }
  const structure = CGO.getConversationStructureRiskDetails({
    ...stats,
    mappingCount: 1999,
    chainLength: 2000,
  });
  assert.equal(structure.level, 1);
  assert.equal(structure.progressPercent, 80);
  assert.equal(structure.replyLimitReached, false);
  assert.equal(structure.directFailureSignal, false);
  assert.equal(CGO.getProjectGuideProfileKey(stats), "structure-v3:2500:1646:5511");
});

test("reaching the new reference does not imply a reply-limit failure", () => {
  const CGO = loadConfig();
  const stats = {
    mappingCount: 2500,
    chainLength: 2500,
    turnCount: 1646,
    autoAdjustScore: 5511,
    currentMessageStatus: "finished_successfully",
    currentMessageEndTurn: false,
    latestAssistantStatus: "finished_successfully",
    latestAssistantEndTurn: false,
  };
  const structure = CGO.getConversationStructureRiskDetails(stats);
  assert.equal(structure.progressPercent, 100);
  assert.equal(structure.level, 1);
  assert.equal(structure.replyLimitReached, false);
  assert.equal(structure.directFailureSignal, false);
});

test("reply-limit state uses a fresh dismissal profile", () => {
  const CGO = loadConfig();
  const base = {
    mappingCount: 1375,
    turnCount: 905,
    autoAdjustScore: 3030,
  };
  const limited = {
    ...base,
    conversationTooLarge: true,
    conversationLimitCode: "conversation_too_large",
  };

  assert.equal(CGO.getProjectGuideLevel(base), 0);
  assert.equal(CGO.getProjectGuideLevel(limited), 3);
  assert.equal(
    CGO.getProjectGuideProfileKey(base),
    "structure-v3:2500:1646:5511"
  );
  assert.equal(
    CGO.getProjectGuideProfileKey(limited),
    "structure-v3:2500:1646:5511:reply-limit"
  );
});

test("explicit conversation-too-large response is sufficient without structure stats", () => {
  const CGO = loadConfig();
  const stats = {
    conversationTooLarge: true,
    conversationLimitCode: "conversation_too_large",
  };

  assert.equal(CGO.getProjectGuideLevel(stats), 3);
  assert.equal(
    CGO.getConversationStructureRiskDetails(stats).replyLimitReached,
    true
  );
  assert.equal(
    CGO.getProjectGuideProfileKey(stats),
    "structure-v3:2500:1646:5511:reply-limit"
  );
});

test("read-only is a gated handoff signal, not proof of the reply limit", () => {
  const CGO = loadConfig();
  const shortConversation = {
    mappingCount: 500,
    turnCount: 300,
    autoAdjustScore: 900,
    conversationReadOnly: true,
  };
  const longConversation = {
    mappingCount: 2000,
    turnCount: 1020,
    autoAdjustScore: 3400,
    conversationReadOnly: true,
  };

  assert.equal(CGO.getProjectGuideLevel(shortConversation), 0);
  assert.equal(CGO.getProjectGuideLevel(longConversation), 3);
  const details = CGO.getConversationStructureRiskDetails(longConversation);
  assert.equal(details.conversationReadOnly, true);
  assert.equal(details.replyLimitReached, false);
  assert.equal(details.directFailureSignal, true);
  assert.equal(
    CGO.getProjectGuideProfileKey(longConversation),
    "structure-v3:2500:1646:5511:read-only"
  );
});

test("recent observed long conversations use the new reference", () => {
  const CGO = loadConfig();
  const longConversation = {
    mappingCount: 2174,
    chainLength: 2174,
    turnCount: 1289,
    autoAdjustScore: 4122.065666666667,
  };
  const failedConversation = {
    mappingCount: 2700,
    chainLength: 2700,
    turnCount: 1639,
    autoAdjustScore: 5173.292333333334,
  };

  assert.equal(CGO.getProjectGuideLevel(longConversation), 1);
  assert.equal(CGO.getProjectGuideLevel(failedConversation), 1);
});

test("secondary statistics are used when node counts are unavailable", () => {
  const CGO = loadConfig();
  const stats = {
    turnCount: 500,
    autoAdjustScore: 1600,
  };

  assert.equal(CGO.getProjectGuideLevel(stats), 0);
  assert.ok(CGO.getConversationStructureRiskDetails(stats).ratio < 0.8);
  assert.equal(CGO.getProjectGuideLevel({ turnCount: 1646, autoAdjustScore: 5511 }), 1);
});

test("persistence and stream failures raise a strong warning from the first threshold", () => {
  const CGO = loadConfig();
  const base = {
    mappingCount: 2000,
    turnCount: 1020,
    autoAdjustScore: 3400,
  };

  assert.equal(CGO.getProjectGuideLevel(base), 1);
  assert.equal(CGO.getProjectGuideLevel({
    ...base,
    latestAssistantPersisted: false,
  }), 3);
  assert.equal(CGO.getProjectGuideLevel({ ...base, streamError: true }), 3);
  assert.equal(CGO.getProjectGuideLevel({ ...base, streamIncomplete: true }), 3);

  const nearLimit = {
    mappingCount: 2750,
    turnCount: 1110,
    autoAdjustScore: 3700,
    streamDone: true,
    streamCompletedNormally: false,
  };
  assert.equal(CGO.getProjectGuideLevel(nearLimit), 3);
});

test("stream errors do not turn a short conversation into a limit warning", () => {
  const CGO = loadConfig();
  assert.equal(
    CGO.getProjectGuideLevel({
      mappingCount: 500,
      turnCount: 300,
      autoAdjustScore: 900,
      streamError: true,
    }),
    0
  );
});

test("legacy visible-message thresholds remain a structural-data fallback", () => {
  const CGO = loadConfig();
  assert.equal(CGO.getProjectGuideLevel({ conversationalLength: 1004 }), 0);
  assert.equal(CGO.getProjectGuideLevel({ conversationalLength: 1010 }), 1);
  assert.equal(CGO.getProjectGuideLevel({ conversationalLength: 1100 }), 2);
  assert.equal(CGO.getProjectGuideLevel({ conversationalLength: 1200 }), 3);
});
