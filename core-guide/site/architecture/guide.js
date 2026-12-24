/* Static, relative URLs make the same guide usable under file:// and /<repo>/. */
(() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const english = document.documentElement.lang === "en";
  const local = (zh, en) => english ? en : zh;
  const languageLink = $("#language");
  const otherPage = languageLink.getAttribute("href");
  function syncLanguage() {
    languageLink.href = otherPage + location.hash;
  }
  languageLink.addEventListener("click", syncLanguage);
  const repo = "https://github.com/jocker-cn/chat-runtime-context/blob/c7d609a72e8a5cce29e122e24ec587143d848297/";
  const groups = window.CORE_CATALOG;
  const parts = groups.flatMap(g => g.items.map(([name, purpose, kind, file, x, y, height]) =>
    ({ name, purpose, kind, file, x, y, height, group: g.name, category: g.category, label: g.label })));
  const chapters = $$("#sidebar nav a").map((link, i) => ({
    id: link.hash.slice(1),
    text: link.firstElementChild.nextSibling.textContent.trim(),
    group: i < 3 ? local("核心设计", "Architecture") : i < 5 ? local("开发接入", "Integration") : local("参考资料", "Reference"),
    icon: link.firstElementChild.dataset.icon,
    link,
  }));
  const enc = text => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const paths = {
    menu: "M4 6h16M4 12h16M4 18h16",
    search: "M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5",
    moon: "M20.8 14.1A9.1 9.1 0 0 1 9.9 3.2 9.1 9.1 0 1 0 20.8 14.1Z",
    sun: "M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM12 1v2M12 21v2M1 12h2M21 12h2M4.3 4.3l1.5 1.5m12.4 12.4 1.5 1.5m0-15.4-1.5 1.5M5.8 18.2l-1.5 1.5",
    external: "M14 4h6v6M20 4l-9 9M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5",
    git: "M9 21v-3c-3 .8-4.5-.4-5-1.5-.4-.8-.8-1.3-1.5-1.5M15 21v-3.3c0-.9-.2-1.5-.8-2 3.6-.4 6.3-1.8 6.3-6.1 0-1.4-.5-2.6-1.5-3.6.3-1 .3-2.1 0-3.4-1.7-.1-3 .8-4.1 1.5a13 13 0 0 0-5.8 0C8 3.4 6.7 2.5 5 2.6 4.7 3.9 4.7 5 5 6c-1 1-1.5 2.2-1.5 3.6 0 4.3 2.7 5.7 6.3 6.1-.6.5-.8 1.1-.8 2",
    boxes: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    stream: "M8 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM8 5h13M4 12h6m4 0h7m-7 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM10 19h11m-11 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
    flow: "M2 9h6v6H2zM16 2h6v6h-6zM16 16h6v6h-6zM8 12h4M16 5h-2q-2 0-2 2v10q0 2 2 2h2",
    view: "M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM2 9h20M6 6h.1M9 6h.1M6 13h12M6 17h7",
    code: "m7 6-5 6 5 6m10-12 5 6-5 6M14 3l-4 18",
    play: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM10 8.5l5.5 3.5-5.5 3.5z",
    list: "M3 4h4v4H3zM11 6h10M3 10h4v4H3zM11 12h10M3 16h4v4H3zM11 18h10",
    download: "M12 3v12M7 10l5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4",
    chevron: "m9 6 6 6-6 6",
    left: "m15 6-6 6 6 6",
    expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
    arrow: "M3 12h17m-6-6 6 6-6 6",
    lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 15v2",
    book: "M12 6v15Q8 18 2 19V4q6-1 10 2 4-3 10-2v15q-6-1-10 2",
    edit: "M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4M13 21h8",
    plus: "M5 12h14M12 5v14", minus: "M5 12h14", close: "m6 6 12 12M18 6 6 18",
    copy: "M9 9h12v12H9zM15 6V3H3v12h3",
    check: "M4 12l5 5L20 6",
  };
  const svg = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  const icon = name => `<i data-icon="${name}">${svg(name)}</i>`;
  $$("i[data-icon]").forEach(i => { i.innerHTML = svg(i.dataset.icon); });
  function sourceLink(a, file) {
    a.href = repo + file;
    a.target = "_blank";
    a.rel = "noopener";
    a.title = file.replace("#L", ":");
  }
  $$("[data-src]").forEach(a => sourceLink(a, a.dataset.src));
  $$("a[href^='https://']").forEach(a => {
    a.target = "_blank";
    a.rel = "noopener";
  });
  $$("table").forEach(table => {
    const labels = [...table.querySelectorAll("th")].map(t => t.textContent);
    table.querySelectorAll("td").forEach(td => { td.dataset.label = labels[td.cellIndex]; });
  });

  const doc = document.documentElement;
  function theme(mode) {
    doc.dataset.theme = mode;
    $("#theme").innerHTML = icon(mode === "dark" ? "sun" : "moon");
    $("#theme").ariaLabel = mode === "dark" ? local("切换为浅色", "Use light theme") : local("切换为深色", "Use dark theme");
  }
  theme(doc.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  $("#theme").onclick = () => {
    theme(doc.dataset.theme === "dark" ? "light" : "dark");
    try { localStorage.setItem("core-guide-theme", doc.dataset.theme); } catch { /* file: may restrict storage */ }
  };
  function toggleMenu(open) {
    document.body.classList.toggle("menu-open", open);
    $("#scrim").hidden = !open;
    $("#menu").setAttribute("aria-expanded", String(open));
    $("#menu").ariaLabel = open ? local("关闭目录", "Close navigation") : local("展开目录", "Open navigation");
  }
  $("#menu").onclick = () => toggleMenu($("#scrim").hidden);
  $("#scrim").onclick = () => toggleMenu(false);
  matchMedia("(max-width: 980px)").addEventListener("change", () => toggleMenu(false));

  // Selecting a diagram node exposes its precise responsibility and its source.
  const notes = english ? window.guideNotes : {
    AgUiAgentSource: "实现 AnswerSource。调用 agent.runAgent，同时向 Core 提供运行事件流和独立的消息读取器。",
    AsyncQueue: "把 Agent 的启动、完成和错误回调转成可异步迭代的分支事件。流式正文通过消息读取器更新。",
    AgentMessageReader: "订阅 onMessagesChanged 后通知下游。读取时直接返回 agent.messages，不另存一份回答。",
    CompareChatRuntime: "同一轮可以并行调用多个 Agent。每个来源有独立分支，可分别取消和查看。",
    ChatRuntimeSnapshot: "保存本会话的运行状态、轮次顺序、分支索引和选择。每个分支另有 messageReader 提供正文。",
    BranchMessageHub: "共享同一来源的消息订阅，通过分支作用域排除旧消息和本轮提问，再把变更通知相关视图。",
    ChatProvider: "让下层组件通过 Hook 访问运行时和业务扩展。消息卡片可以取得引用、预览等操作。",
    TurnView: "用 renderInput 显示问题，再为可见分支创建 BranchView。选定一路后默认只显示选中的回答。",
    BranchView: "订阅本分支的状态和消息，交给 FrameListView 分组，最后由 renderer.getCard 选择卡片。",
  };
  const nodes = $$("[data-node]");
  $("#node-info").setAttribute("aria-live", "polite");
  function inspect(name) {
    if (!Object.hasOwn(notes, name)) return;
    nodes.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.node === name)));
    $("#node-name").textContent = name;
    $("#node-info").textContent = notes[name];
    $("#node-more").href = "#components/" + name;
  }
  nodes.forEach(b => {
    b.onclick = () => {
      inspect(b.dataset.node);
      if (matchMedia("(max-width: 765px)").matches) $(".node-details").scrollIntoView({ block: "nearest" });
    };
  });
  inspect("CompareChatRuntime");

  const steps = [
    ["输入先进入队列", "CommandComposer 将问题交给 useChatSession。queue.enqueue 保存待发项。QueueScheduler 选择已到期的项目，目标把它转成 runtime.send(input, options)。简单页面也可以直接调用 send。", "src/chat/demo/extension-poc/useChatSession.ts#L102"],
    ["一轮提问可以有多路回答", "send 创建 ChatTurn 和一条 user 消息。根据 branchIds 选择来源，为每个来源创建 ChatBranch，分别启动 consumeSource。返回的句柄标识本轮和分支。", "src/core/chat/runtime/CompareChatRuntime.ts#L228"],
    ["来源把输入交给 Agent", "run 将用户消息加入 Agent，调用 runAgent(parameters, subscriber)。取消信号连接到 abortRun。每个来源拥有自己的消息列表。", "src/core/chat/source/AgUiAgentSource.ts#L76"],
    ["业务事件变为协议事件", "SseAdapterAgent 继承 BackendTransportAgent。它将后端数据先作为 RAW 发出，再转换成 AG-UI 事件。SDK 根据事件调用订阅者、更新消息列表。", "src/chat/demo/adapters/backendTransportAgent.ts#L111"],
    ["状态路径决定这轮是否仍在运行", "AgentSubscriber 将运行回调转成 branch-started、branch-completed 或 branch-error。Runtime 消费异步队列。收到结束标记后仍等事件流关闭，再更新分支最终状态。", "src/core/chat/runtime/CompareChatRuntime.ts#L1003"],
    ["正文路径只通知相关分支", "onMessagesChanged 触发读取。BranchMessageHub 用 FrameScheduler 合并通知，BranchMessageScope 依据运行前已有消息和本轮输入筛出回答。结束时同步读取最后一次。", "src/core/chat/runtime/BranchMessageHub.ts#L42"],
    ["轮次和选择决定渲染结构", "ChatRuntimeView 提供 ChatProvider 与焦点管理。ChatRuntimeContent 订阅状态和 turnIds，TurnView 负责提问与可见分支。提问在收到回答前即可显示。", "src/core/chat/view/ChatRuntimeView.tsx#L76"],
    ["每个 BranchView 只读取自己的回答", "useBranchRenderState 汇集分支状态和 messageReader 的消息。没有消息时 BranchView 返回空，有内容时交给 FrameListView 组织消息组。", "src/core/chat/view/BranchView.tsx#L26"],
    ["业务卡片收到消息和上下文", "FrameGroup 与 FrameListItem 组织渲染单元，FrameSlot 内的 FrameMessage 调用 getCard。渲染器按 role 查询，再匹配条件或回退到 fallback。", "src/core/chat/frame/createFrameRenderer.tsx#L44"],
  ];
  if (english) steps.forEach((row, i) => { [row[0],row[1]] = window.guideSteps[i]; });
  const stepNodes = $$("[data-step]");
  let step = 0;
  function showStep(n) {
    step = Math.min(Math.max(0, n), steps.length - 1);
    stepNodes.forEach((b, i) => b.setAttribute("aria-pressed", String(i === step)));
    const [title, detail, path] = steps[step];
    $("#step-index").textContent = (step + 1) + " / " + steps.length;
    $("#step-title").textContent = title;
    $("#step-explain").textContent = detail;
    sourceLink($("#step-src"), path);
    $("#prev-step").disabled = !step;
    $("#next-step").disabled = step === steps.length - 1;
  }
  stepNodes.forEach((b, n) => {
    b.onclick = () => {
      showStep(n);
      $(".trace-detail").scrollIntoView({ block: "nearest" });
    };
  });
  $("#prev-step").onclick = () => showStep(step - 1);
  $("#next-step").onclick = () => showStep(step + 1);
  showStep(0);

  // Search and filter the same component data used by the editable diagram.
  const query = $("#catalog-q");
  const category = $("#category");
  const kind = $("#kind");
  const categories = new Map(parts.map(p => [p.category, p.label]));
  for (const [id, text] of categories) category.add(new Option(text, id));
  const norm = s => s.toLowerCase().replace(/[\s_-]+/g, "");
  const partText = p => [p.name, p.purpose, p.kind, p.file, p.group, p.label].join(" ");
  const byName = new Map(parts.map(p => [p.name, p]));
  let selectedPart = "";
  function filterCatalog() {
    const needle = norm(query.value);
    const items = parts.filter(p => (!selectedPart || selectedPart === p.name)
      && (!category.value || p.category === category.value) && (!kind.value || p.kind === kind.value)
      && norm(partText(p)).includes(needle));
    $("#result-count").textContent = local("显示 ", "Showing ") + items.length + " / " + parts.length + local(" 个节点", " components");
    $("#clear-catalog").hidden = !query.value && !category.value && !kind.value && !selectedPart;
    const sections = [];
    for (const g of groups) {
      const matching = items.filter(p => p.group === g.name);
      if (!matching.length) continue;
      const rows = matching.map(p => {
        const display = local("源码", "Source");
        return `<div class="catalog-row">
          <div><strong><a href="#components/${p.name}">${p.name}</a></strong>
            <small class="${p.kind === local("公开导出", "Public API") ? "exported" : ""}">${p.kind}</small></div>
          <span>${enc(p.purpose)}</span>
          <button class="link-button locate" data-target="${p.name}" aria-label="${local("在图中定位 ","Locate ")}${p.name}">${icon("expand")}${local("图中定位","Locate")}</button>
          <a target="_blank" rel="noopener" href="${repo + p.file}" aria-label="${local("查看 " + p.name + " 源码","View source for " + p.name)}" title="${p.file.replace("#L",":")}">${display} ${icon("external")}</a>
        </div>`;
      }).join("");
      const hue = ["extensions", "navigation", "focus"].includes(g.category) ? "view" : g.category;
      sections.push(`<section class="${hue}"><h2>${g.name}<small>${g.label} · ${matching.length}</small></h2>${rows}</section>`);
    }
    if (selectedPart) {
      const p = byName.get(selectedPart);
      sections.push(`<p class="aside-note">${notes[p.name] || p.purpose + local("。", ".")} <a href="#components/@${p.category}">${local("查看同组组件","Browse this group")}</a></p>`);
    }
    $("#catalog").classList.toggle("single", items.length === 1);
    if (items.length === 1) {
      const file = items[0].file;
      sections.push(`<p class="catalog-file">${local("定义位置　","Defined in ")}<a href="${repo + file}" target="_blank" rel="noopener"><code>${file.replace("#L",":")}</code></a></p>`);
    }
    $("#catalog").innerHTML = sections.join("") || local("<p>没有匹配的组件。请更换关键词或清除筛选。</p>", "<p>No matches. Try another keyword or clear the filters.</p>");
  }
  function enterCatalog(part) {
    category.value = part.startsWith("@") ? part.slice(1) : "";
    kind.value = "";
    selectedPart = byName.has(part) ? part : "";
    query.value = selectedPart;
    filterCatalog();
  }
  function changeCatalog() {
    if (location.hash.includes("/")) history.replaceState(null, "", "#components");
    selectedPart = "";
    syncLanguage();
    filterCatalog();
  }
  query.oninput = changeCatalog;
  kind.onchange = changeCatalog;
  category.onchange = changeCatalog;
  $("#clear-catalog").onclick = () => {
    query.value = category.value = kind.value = "";
    changeCatalog();
    query.focus();
  };

  const searchDialog = $("#search-dialog");
  const searchInput = $("#search-input");
  const searchList = $("#hits");
  const searchable = [];
  for (const chapter of chapters) {
    const article = document.getElementById(chapter.id);
    const title = article.querySelector("h1").textContent;
    searchable.push({ key: chapter.id, name: chapter.text, desc: title, text: article.querySelector(".lead").textContent, icon: chapter.icon });
    for (const h of article.querySelectorAll("h2[id]")) {
      let words = "";
      for (let sib = h.nextElementSibling; sib && sib.tagName !== "H2"; sib = sib.nextElementSibling) {
        if (!sib.classList.contains("code-box")) words += sib.textContent;
      }
      searchable.push({ key: chapter.id + "/" + h.id, name: h.textContent, desc: chapter.text, text: words, icon: chapter.icon });
    }
  }
  searchable.push({ key: "integration/project", name: local("项目 SSE 接入", "Connect a project SSE service"), desc: local("自定义消息与序列化", "Custom events and serialization"), text: "createAgent /api/deepseek/chat/stream serializeRun", icon: "code" });
  for (const p of parts) searchable.push({ key: "components/" + p.name, name: p.name, desc: p.purpose, text: partText(p), icon: "boxes" });
  const score = (item, term) => {
    const label = norm(item.name);
    if (term === label) return 5;
    if (label.startsWith(term)) return 4;
    if (label.includes(term)) return 3;
    if (norm(item.desc).includes(term)) return 2;
    return norm(item.text).includes(term) ? 1 : 0;
  };
  let hit = 0;
  function choose(index, scroll) {
    const links = $$("#hits a");
    if (!links.length) return;
    hit = (index + links.length) % links.length;
    links.forEach((a, i) => a.classList.toggle("chosen", i === hit));
    if (scroll) links[hit].scrollIntoView({ block: "nearest" });
  }
  function find() {
    const term = norm(searchInput.value);
    const matches = term
      ? searchable.map(item => ({ item, priority: score(item, term) })).filter(r => r.priority)
        .sort((a, b) => b.priority - a.priority).slice(0, 40).map(r => r.item)
      : searchable.filter(item => !item.key.includes("/"));
    searchList.innerHTML = matches.map(m =>
      `<a href="#${m.key}">${icon(m.icon)}<div><strong>${enc(m.name)}</strong><small>${enc(m.desc)}</small></div>${icon("chevron")}</a>`
    ).join("") || local("<p>没有匹配结果。可以尝试“分支”、“消息”或“AG-UI”。</p>", "<p>No matches. Try branch, message or AG-UI.</p>");
    $$("#hits a").forEach((a, i) => { a.onpointermove = () => choose(i, false); });
    searchList.scrollTop = 0;
    choose(0);
  }
  function search() {
    toggleMenu(false);
    searchInput.value = "";
    find();
    searchDialog.showModal();
    searchInput.focus();
  }
  $$("[data-search]").forEach(b => { b.onclick = search; });
  searchInput.oninput = find;
  searchInput.onkeydown = e => {
    if (["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) e.preventDefault();
    if (e.key === "ArrowDown") choose(hit + 1, true);
    if (e.key === "ArrowUp") choose(hit - 1, true);
    if (e.key === "Enter") $$("#hits a")[hit]?.click();
  };
  searchDialog.onclick = e => {
    const box = searchDialog.getBoundingClientRect();
    if (e.target.closest("a") || e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) searchDialog.close();
  };

  // Copy the unformatted source, including comments and JSX.
  let timer;
  function toast(msg) {
    $("#toast").textContent = msg;
    clearTimeout(timer);
    timer = setTimeout(() => { $("#toast").textContent = ""; }, 2200);
  }
  async function copyText(value) {
    try { await navigator.clipboard.writeText(value); return true; } catch {
      const box = document.createElement("textarea");
      box.style.cssText = "position:fixed;left:0;top:0;opacity:0;";
      box.value = value;
      const focused = document.activeElement;
      document.body.append(box);
      box.select();
      let okay = false;
      try { okay = document.execCommand("copy"); } finally { box.remove(); focused.focus({ preventScroll: true }); }
      return okay;
    }
  }
  function highlight(code) {
    // Escape all text before adding spans. Match simple TypeScript and JSON tokens.
    const regex = /(\/\/[^\n]*|"(?:\\.|[^"\\])*"|\b(?:import|export|default|function|type|const|await|return|new|from|async|typeof|void|if|try|catch|true|false|in)\b|\b[A-Z][\w]+\b)/g;
    code.innerHTML = code.textContent.split(regex).map((v, i) => {
      if (!(i % 2)) return enc(v);
      const c = v.startsWith("//") ? "comment" : v.startsWith('"') ? "s" : /^[A-Z]/.test(v) ? "n" : "k";
      return `<span class="${c}">${enc(v)}</span>`;
    }).join("");
  }
  $$(".code-box").forEach(box => {
    const code = box.querySelector("code");
    if (code.textContent) highlight(code);
    const b = document.createElement("button");
    b.className = "link-button copy";
    b.innerHTML = icon("copy") + local("复制", "Copy");
    b.onclick = async () => {
      if (!code.textContent) return;
      if (!await copyText(code.textContent)) {
        const range = document.createRange();
        range.selectNodeContents(code);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        toast(local("已选中代码，请按 Ctrl+C 复制", "Code selected. Press Ctrl+C to copy."));
        return;
      }
      b.innerHTML = icon("check") + local("已复制", "Copied");
      setTimeout(() => { b.innerHTML = icon("copy") + local("复制", "Copy"); }, 1600);
    };
    box.firstElementChild.append(b);
  });

  // Keep the original illustration sharp. Zoom is anchored to the visible center.
  const viewer = $("#viewer");
  const image = $("#image-view");
  const pane = $(".image-pane");
  const figures = { overview: local("核心架构总览", "Architecture"), components: local("组件全图", "Component map"), flow: local("组件流转图", "Message flow") };
  let scale = 1;
  function fitScale() {
    return Math.min(pane.clientWidth / image.naturalWidth, pane.clientHeight / image.naturalHeight, 1);
  }
  function zoom(requested, clientX, clientY) {
    if (!image.naturalWidth) return;
    const fit = fitScale();
    const start = image.getBoundingClientRect();
    const old = pane.getBoundingClientRect();
    const x = clientX ?? old.left + pane.clientWidth / 2;
    const y = clientY ?? old.top + pane.clientHeight / 2;
    const px = (x - start.left) / start.width;
    const py = (y - start.top) / start.height;
    scale = Math.max(fit, Math.min(2, requested || fit));
    image.style.width = Math.floor(image.naturalWidth * scale) + "px";
    image.style.height = Math.floor(image.naturalHeight * scale) + "px";
    const rect = image.getBoundingClientRect();
    pane.scrollLeft += rect.left + px * rect.width - x;
    pane.scrollTop += rect.top + py * rect.height - y;
    pane.classList.toggle("zoom", scale > fit + .001);
    $("#smaller").disabled = scale <= fit + .001;
    $("#larger").disabled = scale >= 2;
    $("#fit").textContent = scale > fit + .001 ? Math.round(scale * 100) + "%" : local("适应", "Fit");
    $("#fit").title = local("恢复到适应窗口", "Fit to window");
  }
  const area = $("#map-area");
  const spot = $("#spot");
  // Map regions and node coordinates use the component page in the draw.io file.
  const mapWidth = 3600;
  const mapHeight = 2770;
  const regions = {
    source: [60,367,1136,1650], runtime: [1232,367,1136,1650], view: [2404,367,1136,1650],
    extensions: [60,2131,1136,532], navigation: [1232,2131,1136,532], focus: [2404,2131,1136,532],
  };
  for (const [id, label] of categories) area.add(new Option(label, id));
  function frame(box, selected = false) {
    const [x, y, w, h] = box;
    const ratio = Math.min((pane.clientWidth - 22) * mapWidth / (image.naturalWidth * w),
      (pane.clientHeight - 22) * mapHeight / (image.naturalHeight * h));
    zoom(Math.min(.61, selected ? ratio : Math.max(.34, ratio)));
    pane.scrollLeft = image.clientWidth * (x + w / 2) / mapWidth - pane.clientWidth / 2;
    pane.scrollTop = image.clientHeight * y / mapHeight - (selected ?
      (pane.clientHeight - image.clientHeight * h / mapHeight) / 2 : 12);
  }
  function fitImage() {
    spot.hidden = true;
    area.value = "";
    zoom(0);
  }
  area.onchange = () => {
    spot.hidden = true;
    if (area.value) frame(regions[area.value]);
    else fitImage();
  };
  function openDiagram(id, part) {
    $("#figure-name").textContent = image.alt = figures[id];
    const url = (english ? "./en/" : "./") + "architecture/core-" + id + ".png";
    $("#image-dl").href = url;
    area.hidden = id !== "components";
    area.value = "";
    image.style.visibility = "hidden";
    spot.hidden = true;
    viewer.showModal();
    image.onload = () => {
      if (!viewer.open) return;
      image.style.visibility = "";
      fitImage();
      if (!part) return;
      const { x, y, height: h } = part;
      const w = 540;
      spot.style.left = x * 100 / mapWidth + "%";
      spot.style.top = y * 100 / mapHeight + "%";
      spot.style.width = w * 100 / mapWidth + "%";
      spot.style.height = h * 100 / mapHeight + "%";
      spot.hidden = false;
      frame([x, y, w, h], true);
    };
    image.onerror = () => { viewer.close(); toast(local("图片加载失败，请检查文件", "Could not load image. Check the file.")); };
    image.src = url;
  }
  $$("[data-zoom]").forEach(button => {
    button.onclick = () => openDiagram(button.dataset.zoom);
  });
  $("#catalog").onclick = e => {
    const btn = e.target.closest("button[data-target]");
    if (btn) openDiagram("components", byName.get(btn.dataset.target));
  };
  $("#exit-image").onclick = () => viewer.close();
  $("#smaller").onclick = () => zoom(scale / 1.42);
  $("#larger").onclick = () => zoom(scale * 1.42);
  $("#fit").onclick = fitImage;
  window.addEventListener("resize", () => { if (viewer.open && image.complete) fitImage(); });
  pane.onwheel = e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoom(scale * (e.deltaY > 0 ? .82 : 1.23), e.clientX, e.clientY);
  };
  let drag = null;
  pane.onpointerdown = e => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    pane.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, left: pane.scrollLeft, top: pane.scrollTop };
    pane.classList.add("drag");
  };
  pane.onpointermove = e => {
    if (!drag) return;
    pane.scrollLeft = drag.left + drag.x - e.clientX;
    pane.scrollTop = drag.top + drag.y - e.clientY;
  };
  pane.onpointerup = e => {
    if (drag && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 4 && !pane.classList.contains("zoom")) {
      zoom(scale * 2, e.clientX, e.clientY);
    }
    drag = null;
    pane.classList.remove("drag");
  };
  pane.onpointercancel = () => { drag = null; pane.classList.remove("drag"); };

  // The real React + AG-UI bundle is needed only on the runnable example page.
  let unmount, loading;
  function loadDemo() {
    if (window.CorePlay) return Promise.resolve();
    if (!loading) loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "./architecture/example/runtime-demo.js";
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
    return loading;
  }
  async function runDemo() {
    const host = $("#live-demo");
    try {
      await loadDemo();
      if ($("#demo").hidden || unmount) return;
      $("#full-example").textContent = window.CorePlay.source;
      highlight($("#full-example"));
      unmount = window.CorePlay.mount(host);
    } catch {
      loading = undefined;
      host.innerHTML = english ? "<p>Unable to load the demo. Check the bundle or download the TSX example.</p>" : "<p>无法加载示例。请确认示例脚本与文档保存在同一目录结构中，或下载完整 TSX。</p>";
    }
  }
  function choosePath(type) {
    $$("[data-path]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.path === type)));
    $$("[data-example]").forEach(box => { box.hidden = box.dataset.example !== type; });
  }
  $$("[data-path]").forEach(b => {
    b.onclick = () => {
      choosePath(b.dataset.path);
      history.replaceState(null, "", "#integration/" + b.dataset.path);
      syncLanguage();
    };
  });
  function adjacent(n) {
    const prev = chapters[n - 1], next = chapters[n + 1];
    $("#prev-next").innerHTML =
      (prev ? `<a href="#${prev.id}"><small>${local("上一节","Previous")}</small><span>${icon("left")}${prev.text}</span></a>` : "") +
      (next ? `<a href="#${next.id}" class="forward"><small>${local("下一节","Next")}</small><span>${next.text}${icon("arrow")}</span></a>` : "");
  }
  function navigate(initial = false) {
    syncLanguage();
    if (location.hash === "#main") return;
    let target;
    try { target = decodeURIComponent(location.hash.slice(1)); } catch { target = ""; }
    const [id, section = ""] = target.split("/");
    const chapter = chapters.find(c => c.id === id) || chapters[0];
    const article = document.getElementById(chapter.id);
    if (chapter.id !== "demo" && unmount) {
      unmount();
      unmount = undefined;
    }
    $$("main article").filter(a => a.parentElement.id === "main").forEach(a => { a.hidden = a !== article; });
    toggleMenu(false);
    if (searchDialog.open) searchDialog.close();
    if (viewer.open) viewer.close();
    chapters.forEach(c => {
      if (c === chapter) c.link.setAttribute("aria-current", "page");
      else c.link.removeAttribute("aria-current");
    });
    $("#group").textContent = chapter.group;
    $("#chapter").textContent = chapter.text;
    sourceLink($("#page-src"), article.dataset.source);
    document.title = article.querySelector("h1").textContent + " · Chat Runtime";
    if (chapter.id === "components") enterCatalog(section);
    if (chapter.id === "integration" && (!section || ["standard", "project"].includes(section))) {
      choosePath(section || "standard");
    }
    if (chapter.id === "demo") runDemo();
    adjacent(chapters.indexOf(chapter));
    if (!initial) $("#main").focus({ preventScroll: true });
    const subhead = document.getElementById(chapter.id === "integration" && ["project", "standard"].includes(section) ? "agent" : section);
    if (subhead && subhead.tagName === "H2" && article.contains(subhead)) subhead.scrollIntoView({ block: "start" });
    else window.scrollTo(0, 0);
  }
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && document.body.classList.contains("menu-open")) {
      toggleMenu(false);
      $("#menu").focus();
    }
    if (viewer.open) {
      if (e.key === "+" || e.key === "=") zoom(scale * 1.42);
      if (e.key === "-") zoom(scale / 1.42);
      if (e.key === "0") fitImage();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" ||
        e.key === "/" && !e.target.closest("input, textarea, select, [contenteditable]")) {
      e.preventDefault();
      if (!searchDialog.open) search();
    }
  });
  document.addEventListener("click", e => {
    const a = e.target.closest("a[href^='#']");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (a.hash === "#main") {
      e.preventDefault();
      $("#main").focus();
      window.scrollTo(0, 0);
    } else if (a.hash === location.hash) {
      e.preventDefault();
      navigate();
    }
  });
  window.addEventListener("hashchange", () => navigate());
  navigate(true);
})();
