(() => {
  /**
   * Extracts Markdown text from a `.cgo-message-markdown` child of a message section.
   *
   * @param {Element|null|undefined} section - Parent element that may contain a `.cgo-message-markdown` element.
   * @returns {string} The parsed Markdown string from the element's textContent, or an empty string if the element is missing or its content cannot be parsed.
   */
  function getMessageMarkdown(section) {
    const scriptEl = section?.querySelector(".cgo-message-markdown");
    if (!scriptEl) return "";
    try {
      return JSON.parse(scriptEl.textContent || '""');
    } catch (_) {
      return "";
    }
  }

  /**
   * Set a button's markdown-copy status by updating its `data-state` attribute.
   *
   * If `button` is falsy, the function does nothing. When `state` is falsy, the
   * attribute is set to an empty string.
   * @param {HTMLElement|null|undefined} button - The button element to update.
   * @param {string|undefined} state - The state value to apply (e.g., "working", "done", "error").
   */
  function setMarkdownCopyState(button, state) {
    if (!button) return;
    button.setAttribute("data-state", state || "");
  }

  /**
   * Create (or return an existing) modal backdrop used for copying Markdown and attach its close handlers.
   *
   * @param {Function} [getLabel] - Optional function (key, fallback) => string used to obtain localized labels for the dialog title and close button; when omitted or not a function, falls back to Japanese title "Markdownをコピー" and English close label "Close".
   * @returns {HTMLElement} The backdrop element with id "cgo-md-modal-backdrop"; the element is created and appended to document.body if it did not already exist.
   */
  function ensureMarkdownModal(getLabel) {
    let backdrop = document.getElementById("cgo-md-modal-backdrop");
    if (backdrop) return backdrop;

    const label = typeof getLabel === "function" ? getLabel("copy_markdown_button", "Markdownをコピー") : "Markdownをコピー";
    const closeLabel = typeof getLabel === "function" ? getLabel("close_button", "Close") : "Close";

    backdrop = document.createElement("div");
    backdrop.id = "cgo-md-modal-backdrop";
    backdrop.className = "cgo-md-modal-backdrop";
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <div class="cgo-md-modal" role="dialog" aria-modal="true" aria-labelledby="cgo-md-modal-title">
        <div class="cgo-md-modal-header">
          <div class="cgo-md-modal-title" id="cgo-md-modal-title">${label}</div>
          <button type="button" class="cgo-md-modal-close" aria-label="${closeLabel}">×</button>
        </div>
        <div class="cgo-md-modal-body">
          <textarea class="cgo-md-modal-textarea" spellcheck="false"></textarea>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const closeModal = () => { backdrop.hidden = true; };
    backdrop.querySelector(".cgo-md-modal-close")?.addEventListener("click", closeModal);
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) closeModal();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !backdrop.hidden) closeModal();
    });

    return backdrop;
  }

  /**
   * Open the Markdown copy modal, populate it with the provided text, and focus/select the textarea content.
   * @param {string} text - The Markdown text to display in the modal; if falsy, the textarea is cleared.
   * @param {function(string, string): string} [getLabel] - Optional label resolver used when creating the modal; receives (key, fallback).
   */
  function showMarkdownModal(text, getLabel) {
    const backdrop = ensureMarkdownModal(getLabel);
    const textarea = backdrop.querySelector(".cgo-md-modal-textarea");
    textarea.value = text || "";
    backdrop.hidden = false;
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, textarea.value.length);
    });
  }

  /**
   * Copy the provided text to the clipboard using the Clipboard API with an off-screen textarea fallback.
   * @param {string} text - The text to copy.
   * @returns {boolean} `true` if the text was copied to the clipboard; `false` if copying failed or `text` is empty.
   */
  async function copyTextRobust(text) {
    if (!text) return false;

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}

    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      ta.style.left = "-1000px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand("copy");
      ta.remove();
      return !!ok;
    } catch (_) {
      return false;
    }
  }

  /**
   * Create (or return an existing) modal backdrop used for image zoom previews.
   *
   * @param {Function} [getLabel] - Optional localized label resolver.
   * @returns {HTMLElement} The image zoom backdrop element.
   */
  function ensureImageZoomModal(getLabel) {
    let backdrop = document.getElementById("cgo-image-zoom-backdrop");
    if (backdrop) return backdrop;

    const closeLabel = typeof getLabel === "function"
      ? getLabel("close_button", "Close")
      : "Close";

    backdrop = document.createElement("div");
    backdrop.id = "cgo-image-zoom-backdrop";
    backdrop.className = "cgo-image-zoom-backdrop";
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <div class="cgo-image-zoom-dialog" role="dialog" aria-modal="true">
        <button type="button" class="cgo-image-zoom-close" aria-label="${closeLabel}">×</button>
        <img alt="">
        <div class="cgo-image-zoom-caption"></div>
      </div>`;
    document.body.appendChild(backdrop);

    const closeModal = () => { backdrop.hidden = true; };
    backdrop.querySelector(".cgo-image-zoom-close")?.addEventListener("click", closeModal);
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) closeModal();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !backdrop.hidden) closeModal();
    });

    return backdrop;
  }

  /**
   * Show a larger preview for an exported image.
   *
   * @param {HTMLImageElement} image - Image element that was clicked.
   * @param {Function} [getLabel] - Optional localized label resolver.
   * @returns {void}
   */
  function showImageZoom(image, getLabel) {
    const src = image?.getAttribute("data-cgo-full-src") || image?.currentSrc || image?.src || "";
    if (!src) return;

    const backdrop = ensureImageZoomModal(getLabel);
    const zoomImage = backdrop.querySelector(".cgo-image-zoom-dialog img");
    const caption = backdrop.querySelector(".cgo-image-zoom-caption");
    const figure = image.closest("figure");
    const captionText = figure?.querySelector("figcaption")?.textContent?.trim() || image.alt || "";

    zoomImage.src = src;
    zoomImage.alt = image.alt || captionText || "";
    caption.textContent = captionText;
    caption.hidden = !captionText;
    backdrop.hidden = false;
  }

  /**
   * Initialize syntax highlighting for all `pre code` blocks using `window.hljs`.
   *
   * If `window.hljs` is not present this function does nothing. When `IntersectionObserver`
   * is available it lazily highlights blocks as they enter the viewport (with a 200px
   * root margin) and marks processed blocks to avoid re-highlighting; otherwise it
   * highlights all blocks immediately.
   */
  function initLazyHighlight() {
    if (!window.hljs) return;
    const blocks = document.querySelectorAll("pre code");
    if (!("IntersectionObserver" in window)) {
      blocks.forEach((el) => {
        try { window.hljs.highlightElement(el); } catch (_) {}
      });
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target;
        if (el.dataset.hl === "1") {
          observer.unobserve(el);
          continue;
        }
        try {
          window.hljs.highlightElement(el);
          el.dataset.hl = "1";
        } catch (_) {}
        observer.unobserve(el);
      }
    }, { rootMargin: "200px 0px", threshold: 0.01 });
    blocks.forEach((el) => observer.observe(el));
  }

  /**
   * Waits for the global `hljs` library to become available and then initializes lazy highlighting.
   *
   * Polls for `window.hljs` every 50ms until present, then calls `initLazyHighlight`.
   */
  function waitForHljs() {
    if (window.hljs) {
      initLazyHighlight();
      return;
    }
    setTimeout(waitForHljs, 50);
  }

  /**
   * Trim a message into a short title suitable for the conversation navigator.
   *
   * @param {string} text - Raw message text.
   * @param {number} index - Zero-based fallback index.
   * @param {Function} getLabel - Localized label resolver.
   * @returns {string} A compact display title.
   */
  function getNavigatorTitle(text, index, getLabel) {
    const source = String(text || "")
      .replace(/\uE200(?:filecite|cite|filenavlist|navlist|schedule|forecast|standing|finance)\uE202[\s\S]*?\uE201/g, "")
      .replace(/[\uE200\uE201\uE202]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const fallbackBase = getLabel("conversation_navigator_item_fallback", "User message");
    const fallback = `${fallbackBase} ${index + 1}`;
    if (!source) return fallback;
    return source.length > 72 ? `${source.slice(0, 71)}...` : source;
  }

  /**
   * Build the fixed conversation navigator shown beside exported conversations.
   *
   * The control uses exported `.message.user` sections as anchors, so it works for
   * both standalone HTML exports and the lightweight viewer without changing the
   * export payload shape.
   *
   * @param {Object} options - Init options.
   * @param {Function} options.getLabel - Localized label resolver.
   * @returns {void}
   */
  function initConversationNavigator(options = {}) {
    if (document.getElementById("cgo-conversation-nav")) return;

    const getLabel = options.getLabel || ((key, fallback) => fallback || key);
    const sections = Array.from(document.querySelectorAll(".message.user[id]"));
    if (sections.length < 2) return;

    const root = document.createElement("div");
    root.id = "cgo-conversation-nav";
    root.className = "cgo-conversation-nav";
    const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

    const railLabel = getLabel("conversation_navigator_label", "Conversation navigator");
    const openLabel = getLabel("conversation_navigator_open_label", "Open conversation navigator");

    const rail = document.createElement("button");
    rail.type = "button";
    rail.className = "cgo-conversation-nav-rail";
    rail.setAttribute("aria-label", openLabel);
    rail.setAttribute("aria-expanded", "false");
    rail.title = railLabel;

    const track = document.createElement("span");
    track.className = "cgo-conversation-nav-track";
    rail.appendChild(track);

    const popover = document.createElement("div");
    popover.className = "cgo-conversation-nav-popover";
    popover.hidden = true;
    popover.setAttribute("role", "navigation");
    popover.setAttribute("aria-label", railLabel);

    const list = document.createElement("div");
    list.className = "cgo-conversation-nav-list";
    popover.appendChild(list);

    root.appendChild(rail);
    root.appendChild(popover);
    document.body.appendChild(root);

    const items = sections.map((section, index) => {
      const title = getNavigatorTitle(getMessageMarkdown(section), index, getLabel);

      const marker = document.createElement("span");
      marker.className = "cgo-conversation-nav-marker";
      marker.setAttribute("aria-hidden", "true");
      track.appendChild(marker);

      const row = document.createElement("button");
      row.type = "button";
      row.className = "cgo-conversation-nav-row";
      row.textContent = title;
      row.title = title;
      list.appendChild(row);

      return { section, marker, row, title, top: 0, pct: 0 };
    });

    let activeIndex = -1;
    let frame = 0;
    let isOpen = false;
    let closeTimer = 0;
    let navigationTargetIndex = -1;
    let navigationSettleTimer = 0;
    let navigationMaxTimer = 0;
    let navigationIgnoreScrollUntil = 0;
    const navigationSettleMs = prefersReducedMotion ? 0 : 140;
    const navigationMaxMs = prefersReducedMotion ? 0 : 2400;

    const cancelClose = () => {
      if (!closeTimer) return;
      clearTimeout(closeTimer);
      closeTimer = 0;
    };

    const scheduleClose = () => {
      cancelClose();
      closeTimer = setTimeout(() => {
        closeTimer = 0;
        setOpen(false);
      }, 220);
    };

    const setOpen = (nextOpen, options = {}) => {
      const wasOpen = isOpen;
      if (nextOpen) cancelClose();
      isOpen = !!nextOpen;
      popover.hidden = !isOpen;
      rail.setAttribute("aria-expanded", isOpen ? "true" : "false");
      root.classList.toggle("is-open", isOpen);
      if (isOpen && !wasOpen && options.syncActive !== false && activeIndex >= 0) {
        items[activeIndex]?.row.scrollIntoView({ block: "nearest" });
      }
    };

    const setActiveIndex = (nextIndex) => {
      if (nextIndex === activeIndex) return;
      if (activeIndex >= 0) {
        items[activeIndex]?.marker.classList.remove("is-active");
        items[activeIndex]?.row.classList.remove("is-active");
        items[activeIndex]?.row.removeAttribute("aria-current");
      }
      activeIndex = nextIndex;
      if (activeIndex >= 0) {
        items[activeIndex]?.marker.classList.add("is-active");
        items[activeIndex]?.row.classList.add("is-active");
        items[activeIndex]?.row.setAttribute("aria-current", "location");
      }
    };

    const clearNavigationTimers = () => {
      if (navigationSettleTimer) {
        clearTimeout(navigationSettleTimer);
        navigationSettleTimer = 0;
      }
      if (navigationMaxTimer) {
        clearTimeout(navigationMaxTimer);
        navigationMaxTimer = 0;
      }
    };

    const refresh = (options = {}) => {
      frame = 0;
      const updateActive = options.updateActive !== false && navigationTargetIndex < 0;
      const doc = document.documentElement;
      const scrollTop = window.scrollY || doc.scrollTop || 0;
      const scrollMax = Math.max(1, doc.scrollHeight - window.innerHeight);
      const probe = scrollTop + window.innerHeight * 0.42;
      let nextActive = 0;

      items.forEach((item, index) => {
        const rect = item.section.getBoundingClientRect();
        item.top = rect.top + scrollTop;
        const pct = Math.max(0, Math.min(100, (item.top / scrollMax) * 100));
        item.pct = pct;
        item.marker.style.top = `${pct}%`;
        if (item.top <= probe) nextActive = index;
      });

      if (updateActive) {
        setActiveIndex(nextActive);
      }
    };

    const scheduleRefresh = () => {
      if (navigationTargetIndex >= 0) return;
      if (frame) return;
      frame = requestAnimationFrame(refresh);
    };

    const finishNavigation = (options = {}) => {
      const targetIndex = navigationTargetIndex;
      if (targetIndex < 0) return;

      clearNavigationTimers();
      navigationTargetIndex = -1;

      const item = items[targetIndex];
      if (!item?.section) return;

      if (options.snap !== false) {
        item.section.scrollIntoView({ behavior: "auto", block: "start" });
      }
      setActiveIndex(targetIndex);
      if (isOpen) {
        item.row.scrollIntoView({ block: "nearest" });
      }
      navigationIgnoreScrollUntil = Date.now() + 180;
      refresh({ updateActive: false });
    };

    const scheduleNavigationSettle = () => {
      if (navigationTargetIndex < 0) return;
      if (navigationSettleTimer) clearTimeout(navigationSettleTimer);
      navigationSettleTimer = setTimeout(() => finishNavigation(), navigationSettleMs);
    };

    const startNavigation = (targetIndex) => {
      if (targetIndex < 0 || !items[targetIndex]?.section) return;

      clearNavigationTimers();
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      navigationIgnoreScrollUntil = 0;
      navigationTargetIndex = targetIndex;
      setActiveIndex(targetIndex);

      if (navigationMaxMs > 0) {
        navigationMaxTimer = setTimeout(() => finishNavigation(), navigationMaxMs);
      }
      scheduleNavigationSettle();
    };

    const cancelNavigation = () => {
      navigationIgnoreScrollUntil = 0;
      if (navigationTargetIndex < 0) return;
      clearNavigationTimers();
      navigationTargetIndex = -1;
      scheduleRefresh();
    };

    const scrollToItem = (item, options = {}) => {
      if (!item?.section) return;
      const targetIndex = items.indexOf(item);
      if (targetIndex < 0) return;

      if (options.syncList) {
        item.row.scrollIntoView({ block: "nearest" });
      }
      startNavigation(targetIndex);
      item.section.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "start",
      });
      scheduleNavigationSettle();
    };

    const getNearestRailItem = (event) => {
      const rect = track.getBoundingClientRect();
      if (!rect.height) return null;

      const clickPct = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
      let nearest = null;
      let nearestDistance = Infinity;

      for (const item of items) {
        const distance = Math.abs(item.pct - clickPct);
        if (distance < nearestDistance) {
          nearest = item;
          nearestDistance = distance;
        }
      }

      return nearest;
    };

    items.forEach((item) => {
      item.marker.addEventListener("click", (event) => {
        event.stopPropagation();
        scrollToItem(item, { syncList: true });
      });
      item.row.addEventListener("click", () => scrollToItem(item));
    });

    rail.addEventListener("click", (event) => {
      event.stopPropagation();
      if (event.detail === 0) {
        setOpen(!isOpen);
        return;
      }

      const item = getNearestRailItem(event);
      if (!item) {
        setOpen(!isOpen);
        return;
      }

      setOpen(true, { syncActive: false });
      scrollToItem(item, { syncList: true });
    });

    root.addEventListener("mouseenter", () => setOpen(true));
    root.addEventListener("mouseleave", scheduleClose);
    root.addEventListener("focusin", () => setOpen(true));
    root.addEventListener("focusout", () => {
      setTimeout(() => {
        if (!root.contains(document.activeElement)) scheduleClose();
      }, 0);
    });

    document.addEventListener("click", (event) => {
      if (isOpen && !root.contains(event.target)) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && isOpen) {
        setOpen(false);
        rail.focus();
      }
    });
    window.addEventListener("scroll", () => {
      if (Date.now() < navigationIgnoreScrollUntil) return;
      if (navigationTargetIndex >= 0) {
        scheduleNavigationSettle();
        return;
      }
      scheduleRefresh();
    }, { passive: true });
    window.addEventListener("scrollend", () => finishNavigation());
    window.addEventListener("wheel", cancelNavigation, { passive: true });
    window.addEventListener("touchstart", cancelNavigation, { passive: true });
    window.addEventListener("resize", scheduleRefresh);
    window.addEventListener("load", scheduleRefresh, { once: true });
    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(scheduleRefresh);
      observer.observe(document.body);
    }

    refresh();
  }

  /**
   * Synchronize rich-markup controls and text within the same rendered block.
   *
   * @param {HTMLInputElement} input - Changed radio or range input.
   * @returns {void}
   */
  function syncRichMarkupState(input) {
    const block = input?.closest?.(".cgo-rich-block");
    const stateName = input?.getAttribute?.("data-cgo-rich-state-input") || "";
    if (!block || !stateName) return;

    const value = input.value;
    for (const candidate of block.querySelectorAll("[data-cgo-rich-state-input]")) {
      if (candidate.getAttribute("data-cgo-rich-state-input") !== stateName) continue;
      if (candidate.type !== input.type) continue;
      if (candidate.type === "radio") candidate.checked = candidate.value === value;
      else if (candidate !== input) candidate.value = value;
    }
    for (const variant of block.querySelectorAll(".cgo-rich-expression-value")) {
      if (variant.getAttribute("data-cgo-rich-state") !== stateName) continue;
      variant.hidden = variant.getAttribute("data-cgo-rich-value") !== value;
    }
    for (const text of block.querySelectorAll("[data-cgo-rich-state-text]")) {
      if (text.getAttribute("data-cgo-rich-state-text") === stateName) text.textContent = value;
    }
  }

  function getChecklistInputs(block, state) {
    return Array.from(block.querySelectorAll("input[data-cgo-rich-checklist-input]"))
      .filter((input) => input.dataset.cgoRichChecklistInput === state);
  }

  function getCheckedChecklistIndices(inputs) {
    return new Set(inputs.filter((input) => input.checked)
      .map((input) => Number(input.dataset.cgoRichChecklistIndex)));
  }

  function syncChecklist(input) {
    const block = input.closest(".cgo-rich-block");
    if (!block) return;
    const state = input.dataset.cgoRichChecklistInput;
    const inputs = getChecklistInputs(block, state);
    for (const candidate of inputs) {
      if (candidate.dataset.cgoRichChecklistIndex === input.dataset.cgoRichChecklistIndex) {
        candidate.checked = input.checked;
      }
    }
    updateChecklistStatus(block, state, inputs);
  }

  function updateChecklistStatus(block, state, inputs) {
    const checked = getCheckedChecklistIndices(inputs).size;
    for (const count of block.querySelectorAll("[data-cgo-rich-checklist-count]")) {
      if (count.dataset.cgoRichChecklistCount === state) count.textContent = String(checked);
    }
    for (const bar of block.querySelectorAll("[data-cgo-rich-checklist-progress]")) {
      if (bar.dataset.cgoRichChecklistProgress !== state) continue;
      const total = Number(bar.dataset.cgoRichChecklistTotal);
      bar.style.width = `${total ? checked / total * 100 : 0}%`;
    }
    for (const button of block.querySelectorAll("[data-cgo-rich-checklist-requires]")) {
      if (button.dataset.cgoRichChecklistRequires === state) {
        button.disabled = checked < Number(button.dataset.cgoRichChecklistTotal);
      }
    }
  }

  async function copyChecklist(button, getLabel) {
    const block = button.closest(".cgo-rich-block");
    if (!block || button.disabled || button.dataset.cgoCopying) return;
    const report = JSON.parse(button.dataset.cgoRichChecklistCopy);
    let text = report.text;
    if (text === undefined) {
      const checked = getCheckedChecklistIndices(getChecklistInputs(block, report.state));
      const lines = report.items.map((item, index) => (checked.has(index) ? report.checked : report.unchecked) + item);
      text = report.heading + lines.join(report.separator);
    }
    await copyAndShowStatus(button, text, getLabel);
  }

  async function copyAndShowStatus(button, text, getLabel) {
    if (button.disabled || button.dataset.cgoCopying) return;
    const original = Array.from(button.childNodes);
    button.dataset.cgoCopying = "true";
    const copied = await copyTextRobust(text);
    if (!copied) showMarkdownModal(text, getLabel);
    button.textContent = copied
      ? getLabel("copied_button", "Copied")
      : getLabel("copy_failed_button", "Copy failed");
    setTimeout(() => {
      button.replaceChildren(...original);
      delete button.dataset.cgoCopying;
    }, 1200);
  }

  const models = new WeakMap();
  const appIndicators = new WeakMap();
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

  function getRichModel(block) {
    if (!block?.dataset.cgoRichModel || !globalThis.CGORichExpressions) return null;
    if (!models.has(block)) models.set(block, Object.assign(Object.create(null), JSON.parse(block.dataset.cgoRichModel)));
    return models.get(block);
  }

  function evaluateBinding(binding, values) {
    if (binding.tests) return binding.tests.every((test) => evaluateBinding(test, values) ?? true);
    return globalThis.CGORichExpressions.evaluate(binding.ast, { ...values, ...binding.locals });
  }

  function getModelSlot(input, values) {
    const name = input.dataset.cgoRichModelInput;
    if (!Object.hasOwn(values, name)) return null;
    const path = input.dataset.cgoRichModelPath;
    if (!path) return { container: values, key: name };
    let container = values;
    let key = name;
    for (const index of path.split(",")) {
      container = container[key];
      key = Number(index);
      if (!/^\d+$/.test(index) || !Array.isArray(container) || !Object.hasOwn(container, key)) return null;
    }
    return { container, key };
  }

  function refreshAppIndicators(block, values, restart = false) {
    for (const element of block.querySelectorAll("[data-cgo-app-indicator]")) {
      let indicator = appIndicators.get(element);
      if (!indicator) {
        indicator = { spec: JSON.parse(element.dataset.cgoAppIndicator) };
        appIndicators.set(element, indicator);
      }
      const state = values[indicator.spec.state];
      if (typeof state !== "string" || (!restart && indicator.state === state)) continue;
      clearTimeout(indicator.timer);
      indicator.state = state;
      const start = performance.now();
      function tick() {
        if (!element.isConnected) return;
        const elapsed = reducedMotion?.matches ? 0 : performance.now() - start;
        const result = globalThis.CGORichExpressions.readIndicator(indicator.spec.rule, state, elapsed);
        element.toggleAttribute("data-cgo-indicator-on", result.on);
        if (!reducedMotion?.matches && Number.isFinite(result.wait)) {
          indicator.timer = setTimeout(tick, Math.max(16, Math.ceil(result.wait)));
        }
      }
      tick();
    }
  }

  function refreshRichModel(block, values) {
    if (block.dataset.cgoRichDerived) {
      globalThis.CGORichExpressions.updateDerived(values, JSON.parse(block.dataset.cgoRichDerived));
    }
    for (const element of block.querySelectorAll("[data-cgo-rich-expression]")) {
      const binding = JSON.parse(element.dataset.cgoRichExpression);
      const value = evaluateBinding(binding, values);
      if (value === undefined) continue;
      if (binding.target === "hidden") element.hidden = !value;
      else if (binding.target === "disabled") element.disabled = Boolean(value);
      else if (binding.target === "flex") {
        if (Number.isFinite(value) && value >= 0) element.style.flex = `${value} 1 0px`;
      }
      else element.textContent = String(value);
    }
    refreshAppIndicators(block, values);
    const colors = ["primary", "secondary", "tertiary", "success", "warning", "danger", "subtle", "info"];
    for (const element of block.querySelectorAll("[data-cgo-rich-color-expression]")) {
      const value = evaluateBinding(JSON.parse(element.dataset.cgoRichColorExpression), values);
      if (typeof value !== "string") continue;
      const color = value.trim().toLowerCase();
      for (const name of colors) element.classList.toggle(`cgo-rich-color-${name}`, name === color);
      if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(color)) element.style.color = color;
      else element.style.removeProperty("color");
    }
    const nonnegativeSvg = ["r", "rx", "ry", "width", "height"];
    for (const graphic of block.querySelectorAll("[data-cgo-rich-svg-bindings]")) {
      for (const { id, attrs } of JSON.parse(graphic.dataset.cgoRichSvgBindings)) {
        const shape = graphic.querySelector(`#${CSS.escape(id)}`);
        if (!shape) continue;
        for (const binding of attrs) {
          const name = binding.target;
          if (name === "opacity") {
            const value = evaluateBinding(binding, values);
            shape.setAttribute("opacity", value ? "1" : "0");
            continue;
          }
          if (!["x", "y", "x1", "x2", "y1", "y2", "cx", "cy", ...nonnegativeSvg].includes(name)) continue;
          const value = evaluateBinding(binding, values);
          if (typeof value === "number") shape.setAttribute(name, String(nonnegativeSvg.includes(name) ? Math.max(0, value) : value));
        }
      }
    }
    for (const input of block.querySelectorAll("[data-cgo-rich-model-input]")) {
      const slot = getModelSlot(input, values);
      const value = slot?.container[slot.key];
      if (input.type === "checkbox") input.checked = value === true;
      else if (input.type === "radio") input.checked = input.value === value;
      else if (value !== undefined && input.value !== String(value)) input.value = String(value);
    }
    for (const output of block.querySelectorAll("[data-cgo-rich-state-text]")) {
      const value = values[output.dataset.cgoRichStateText];
      if (value !== undefined) output.textContent = String(value);
    }
  }

  function handleModelInput(event) {
    const input = event.target?.closest?.("[data-cgo-rich-model-input]");
    const block = input?.closest(".cgo-rich-block");
    const values = getRichModel(block);
    if (!values) return;
    const slot = getModelSlot(input, values);
    if (!slot) return;
    slot.container[slot.key] = input.type === "checkbox" ? input.checked : input.type === "range" ? Number(input.value) : input.value;
    refreshRichModel(block, values);
  }

  function initRichMarkupControls() {
    for (const input of document.querySelectorAll(".cgo-rich-radio input:checked[data-cgo-rich-state-input], .cgo-rich-slider[data-cgo-rich-state-input]")) {
      syncRichMarkupState(input);
    }
    function initIndicators() {
      for (const block of document.querySelectorAll(".cgo-rich-block:has([data-cgo-app-indicator])")) {
        const values = getRichModel(block);
        if (values) refreshAppIndicators(block, values, true);
      }
    }
    initIndicators();
    reducedMotion?.addEventListener("change", initIndicators);
  }

  /**
   * Initialize CGO export UI behavior and event handlers.
   *
   * Registers document-level handlers for markdown copying (with modal fallback), code copying, code collapse/expand, and thought-panel toggles, and optionally starts lazy syntax highlighting.
   *
   * @param {Object} [options] - Configuration options.
   * @param {boolean} [options.enableCodeActions=true] - When false, disables code-related copy and toggle actions.
   * @param {boolean} [options.enableHighlight=true] - When false, prevents initializing syntax highlighting.
   * @param {function(string, string): string} [options.getLabel] - Function to resolve UI labels; called as (key, fallback) and should return the label string.
   */
  function init(options = {}) {
    const enableCodeActions = options.enableCodeActions !== false;
    const enableHighlight = options.enableHighlight !== false;
    const getLabel = options.getLabel || ((key, fallback) => fallback || key);

    document.addEventListener("click", async (event) => {
      const zoomImage = event.target.closest(".cgo-image-external img");
      if (zoomImage) {
        event.preventDefault();
        showImageZoom(zoomImage, getLabel);
        return;
      }

      const checklistCopy = event.target.closest("button[data-cgo-rich-checklist-copy]");
      if (checklistCopy) {
        await copyChecklist(checklistCopy, getLabel);
        return;
      }

      const modelButton = event.target.closest("button[data-cgo-rich-model-copy], button[data-cgo-rich-model-actions]");
      if (modelButton) {
        const block = modelButton.closest(".cgo-rich-block");
        const values = getRichModel(block);
        if (!values || modelButton.disabled) return;
        if (modelButton.dataset.cgoRichModelCopy) {
          const text = evaluateBinding({ ast: JSON.parse(modelButton.dataset.cgoRichModelCopy) }, values);
          if (typeof text === "string") await copyAndShowStatus(modelButton, text, getLabel);
        } else {
          for (const { name, ast } of JSON.parse(modelButton.dataset.cgoRichModelActions)) {
            if (typeof values[name] !== "number") continue;
            const binding = ast[0] === "predicate" ? { ast: ast[2], locals: { [ast[1]]: values[name] } } : { ast };
            const result = evaluateBinding(binding, values);
            if (typeof result === "number") values[name] = result;
          }
          refreshRichModel(block, values);
        }
        return;
      }

      const checklistClear = event.target.closest("button[data-cgo-rich-checklist-clear]");
      const checklistBlock = checklistClear?.closest(".cgo-rich-block");
      if (checklistBlock) {
        const state = checklistClear.dataset.cgoRichChecklistClear;
        const inputs = getChecklistInputs(checklistBlock, state);
        for (const input of inputs) input.checked = false;
        updateChecklistStatus(checklistBlock, state, inputs);
        return;
      }

      const markdownCopyBtn = event.target.closest(".cgo-markdown-copy-btn");
      if (markdownCopyBtn) {
        const section = markdownCopyBtn.closest(".message");
        const text = getMessageMarkdown(section);
        if (!text) return;

        setMarkdownCopyState(markdownCopyBtn, "working");
        const ok = await copyTextRobust(text);

        if (ok) {
          setMarkdownCopyState(markdownCopyBtn, "done");
        } else {
          showMarkdownModal(text, getLabel);
          setMarkdownCopyState(markdownCopyBtn, "error");
        }

        setTimeout(() => setMarkdownCopyState(markdownCopyBtn, ""), 1200);
        return;
      }

      const copyBtn = event.target.closest(".cgo-code-copy-btn");
      if (copyBtn && enableCodeActions) {
        const codeEl = copyBtn.closest(".cgo-code-block")?.querySelector("code");
        if (!codeEl) return;

        const oldText = copyBtn.textContent;
        const ok = await copyTextRobust(codeEl.textContent || "");
        copyBtn.textContent = ok
          ? getLabel("copied_button", "Copied")
          : getLabel("copy_failed_button", "Copy failed");

        setTimeout(() => { copyBtn.textContent = oldText; }, 1200);
        return;
      }

      const toggleBtn = event.target.closest(".cgo-code-toggle-btn");
      if (toggleBtn && enableCodeActions) {
        const block = toggleBtn.closest(".cgo-code-block");
        if (!block) return;
        const collapsed = block.classList.toggle("is-collapsed");
        toggleBtn.textContent = collapsed
          ? getLabel("expand_code_button", "Expand")
          : getLabel("collapse_code_button", "Collapse");
        return;
      }

      const thoughtBtn = event.target.closest(".cgo-thought-toggle");
      if (thoughtBtn) {
        const wrap = thoughtBtn.closest(".cgo-thoughts");
        if (!wrap) return;

        const targetId = thoughtBtn.getAttribute("data-target") || "";
        const target = Array.from(wrap.querySelectorAll(".cgo-thought-panel"))
          .find((el) => el.getAttribute("data-thought-panel-id") === targetId) || null;
        if (!target) return;

        const willOpen = target.hasAttribute("hidden");
        for (const btn of wrap.querySelectorAll(".cgo-thought-toggle")) {
          btn.setAttribute("aria-expanded", "false");
        }
        for (const panel of wrap.querySelectorAll(".cgo-thought-panel")) {
          panel.hidden = true;
        }
        if (willOpen) {
          target.hidden = false;
          thoughtBtn.setAttribute("aria-expanded", "true");
        }
      }
    }, { passive: false });

    document.addEventListener("change", (event) => {
      const checkbox = event.target?.closest?.("input[data-cgo-rich-checklist-input]");
      if (checkbox) {
        syncChecklist(checkbox);
        return;
      }
      const input = event.target?.closest?.(".cgo-rich-radio input[data-cgo-rich-state-input]");
      if (input) syncRichMarkupState(input);
      if (event.target?.matches?.("select, input[type=radio], input[type=checkbox]")) handleModelInput(event);
    });

    document.addEventListener("input", (event) => {
      const input = event.target?.closest?.(".cgo-rich-slider[data-cgo-rich-state-input]");
      if (input) syncRichMarkupState(input);
      if (!event.target?.matches?.("select, input[type=radio], input[type=checkbox]")) handleModelInput(event);
    });

    if (enableHighlight) waitForHljs();
    initRichMarkupControls();
    initConversationNavigator({ getLabel });
  }

  window.CGOExportUI = { init };
})();
