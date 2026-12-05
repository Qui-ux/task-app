/* 任务清单 App - 第一步：核心功能
 * 数据存在浏览器 localStorage，刷新不丢。
 * 提醒：提前 N 天 + 指定时刻，可选"只提醒一次"或"每天提醒直到截止"。
 */

const STORAGE_KEY = "taskApp.tasks.v1";
const TOKEN_KEY = "taskApp.sync.token";
const BASE_KEY = "taskApp.sync.base";
const GIST_KEY = "taskApp.sync.gistId";
const SYNC_MARK = "task-app-sync-v1"; // Gist 描述里的固定标记，用来找到自己的那份

// ---------- 数据 ----------
let tasks = loadTasks();
let alerts = []; // 本次会话内弹出的页面提醒

function loadTasks() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveTasks() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  scheduleSync(); // 有 Token 且联网时，改动后自动同步
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// 改动追踪：同步靠 updatedAt 判断谁改得晚
function touch(task) {
  task.updatedAt = new Date().toISOString();
  return task;
}

// 墓碑删除：不物理删，同步时才能把"删除"这个动作传到云端
function tombstone(task) {
  task.deletedAt = new Date().toISOString();
  touch(task);
}

// 指纹：比较两条任务内容是否一致（忽略提醒记录，避免两端提醒状态不同被误判为冲突）
function fingerprint(t) {
  if (!t) return null;
  const { remindedAt, updatedAt, ...rest } = t;
  return JSON.stringify(rest);
}

// 数组指纹：比较整份任务列表，逐条忽略提醒记录和改动时间
function arrayFingerprint(list) {
  return JSON.stringify((list || []).map((t) => fingerprint(t)));
}

// ---------- 时间工具 ----------
function formatDate(d) {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function nowHM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function formatDeadline(iso) {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
}

// ---------- 提醒计算 ----------
// 返回这个任务应该提醒的日期列表（YYYY-MM-DD）
function getRemindDates(task) {
  if (!task.remind || !task.remind.enabled) return [];
  const deadline = new Date(task.deadline);
  const first = new Date(deadline);
  first.setDate(first.getDate() - (task.remind.daysBefore || 0));

  if (task.remind.repeat === "once") {
    return [formatDate(first)];
  }
  // daily：从首次提醒日到截止日，每天
  const dates = [];
  const cur = new Date(first);
  const end = new Date(deadline);
  while (cur <= end && dates.length < 62) {
    dates.push(formatDate(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

function checkReminders() {
  const today = formatDate(new Date());
  const hm = nowHM();
  let changed = false;

  tasks.forEach((task) => {
    if (task.done || !task.remind || !task.remind.enabled) return;
    const dates = getRemindDates(task);
    if (!dates.includes(today)) return;              // 今天不是提醒日
    if (task.remindedAt && task.remindedAt[today]) return; // 今天已提醒过
    if (hm < task.remind.time) return;               // 还没到提醒时刻

    fireReminder(task);
    task.remindedAt = task.remindedAt || {};
    task.remindedAt[today] = true;
    changed = true;
  });

  if (changed) saveTasks();
}

function fireReminder(task) {
  // 页面内提醒条
  alerts.push({ id: task.id, title: task.title, deadline: task.deadline });
  renderAlerts();

  // 浏览器系统通知
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("任务提醒", {
      body: `${task.title}\n截止：${formatDeadline(task.deadline)}`,
    });
  }
}

// ---------- 渲染 ----------
function render() {
  const prioRank = { high: 0, normal: 1, low: 2 };
  const visible = tasks.filter((t) => !t.deletedAt); // 墓碑不显示
  const active = visible.filter((t) => !t.done).sort((a, b) => {
    const pa = prioRank[a.priority || "normal"] ?? 1;
    const pb = prioRank[b.priority || "normal"] ?? 1;
    return pa - pb || a.deadline.localeCompare(b.deadline);
  });
  const done = visible.filter((t) => t.done).sort((a, b) => b.deadline.localeCompare(a.deadline));

  renderList("active-list", active, false);
  renderList("done-list", done, true);

  document.getElementById("active-count").textContent = active.length;
  document.getElementById("done-count").textContent = done.length;
  document.getElementById("active-empty").style.display = active.length ? "none" : "block";
}

function renderList(elId, list, isDone) {
  const ul = document.getElementById(elId);
  ul.innerHTML = "";
  const today = formatDate(new Date());

  list.forEach((task) => {
    const li = document.createElement("li");
    li.className = "task-item";

    const deadlineDay = formatDate(new Date(task.deadline));
    let deadlineClass = "";
    let deadlineText = formatDeadline(task.deadline);
    if (!isDone) {
      if (deadlineDay < today) {
        deadlineClass = "overdue";
        deadlineText += "（已逾期）";
      } else if (deadlineDay === today) {
        deadlineClass = "today";
        deadlineText += "（今天截止）";
      }
    }

    let remindText = "";
    if (task.remind && task.remind.enabled) {
      const mode = task.remind.repeat === "once" ? "仅一次" : "每天";
      remindText = `提前${task.remind.daysBefore}天 ${task.remind.time} · ${mode}`;
    }

    li.className = "task-item" +
      (task.priority === "high" ? " prio-high" : "") +
      (task.priority === "low" ? " prio-low" : "");

    li.innerHTML = `
      <input type="checkbox" class="task-check" ${isDone ? "checked" : ""}>
      <div class="task-body">
        <div class="task-title"></div>
        <div class="task-tags"></div>
        <div class="task-meta">
          <span class="deadline-text ${deadlineClass}"></span>
          <span class="repeat-badge" style="display:none">每周重复</span>
          ${remindText ? `<div class="task-remind-info">${remindText}</div>` : ""}
          <ul class="subtask-list"></ul>
        </div>
      </div>
      <div class="task-actions">
        <button class="btn-edit" type="button">编辑</button>
        <button class="btn-del" type="button">删除</button>
      </div>
    `;
    li.querySelector(".task-title").textContent = task.title;
    li.querySelector(".deadline-text").textContent = `截止 ${deadlineText}`;

    const tagsBox = li.querySelector(".task-tags");
    (task.tags || []).forEach((tag) => {
      const chip = document.createElement("span");
      chip.className = "tag-chip";
      chip.textContent = tag;
      tagsBox.appendChild(chip);
    });

    if (task.repeat === "weekly") {
      li.querySelector(".repeat-badge").style.display = "inline-block";
    }

    const subUl = li.querySelector(".subtask-list");
    (task.subtasks || []).forEach((sub) => {
      const sli = document.createElement("li");
      if (sub.done) sli.classList.add("checked");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = sub.done;
      cb.addEventListener("change", () => toggleSubtask(task.id, sub.id));
      const label = document.createElement("span");
      label.textContent = sub.title;
      sli.appendChild(cb);
      sli.appendChild(label);
      subUl.appendChild(sli);
    });

    li.querySelector(".task-check").addEventListener("change", () => toggleDone(task.id));
    li.querySelector(".btn-edit").addEventListener("click", () => startEdit(task.id));
    li.querySelector(".btn-del").addEventListener("click", () => removeTask(task.id));

    ul.appendChild(li);
  });
}

function renderAlerts() {
  const area = document.getElementById("alert-area");
  area.innerHTML = "";
  alerts.forEach((a) => {
    const div = document.createElement("div");
    div.className = "alert-item";
    const box = document.createElement("div");
    if (a.note) {
      box.textContent = a.note;
    } else {
      const strong = document.createElement("strong");
      strong.textContent = "任务提醒";
      const title = document.createElement("span");
      title.textContent = a.title;
      box.appendChild(strong);
      box.appendChild(document.createTextNode("："));
      box.appendChild(title);
      box.appendChild(document.createTextNode(`（截止 ${formatDeadline(a.deadline)}）`));
    }
    const btn = document.createElement("button");
    btn.className = "btn-text";
    btn.type = "button";
    btn.textContent = "知道了";
    btn.addEventListener("click", () => {
      alerts = alerts.filter((x) => x !== a);
      renderAlerts();
    });
    div.appendChild(box);
    div.appendChild(btn);
    area.appendChild(div);
  });
}

// ---------- 任务操作 ----------
function toggleDone(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;

  // 每周重复：完成后自动顺延 7 天，重新激活并重置子任务
  if (!task.done && task.repeat === "weekly") {
    const d = new Date(task.deadline);
    d.setDate(d.getDate() + 7);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    task.deadline = `${formatDate(d)}T${hh}:${mm}`;
    task.remindedAt = {};
    task.subtasks = (task.subtasks || []).map((s) => ({ ...s, done: false }));
    touch(task);
    alerts.push({
      id: uid(),
      note: `「${task.title}」是每周重复任务，已顺延到 ${formatDeadline(task.deadline)}，子任务已重置`,
    });
    saveTasks();
    render();
    renderAlerts();
    return;
  }

  task.done = !task.done;
  touch(task);
  saveTasks();
  render();
}

function toggleSubtask(taskId, subId) {
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return;
  const sub = (task.subtasks || []).find((s) => s.id === subId);
  if (sub) {
    sub.done = !sub.done;
    touch(task);
    saveTasks();
    render();
  }
}

function removeTask(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  if (!confirm(`确定删除「${task.title}」吗？`)) return;
  tombstone(task); // 墓碑代替物理删除，删除动作才能同步
  saveTasks();
  render();
}

// ---------- 表单 ----------
const form = document.getElementById("task-form");
const remindEnabledEl = document.getElementById("remind-enabled");

function readForm() {
  return {
    title: document.getElementById("task-title").value.trim(),
    deadline: document.getElementById("task-deadline").value,
    priority: document.getElementById("task-priority").value,
    tags: document.getElementById("task-tags").value
      .split(/[,，]/).map((s) => s.trim()).filter(Boolean),
    repeat: document.getElementById("task-repeat").value,
    subtaskTitles: document.getElementById("task-subtasks").value
      .split("\n").map((s) => s.trim()).filter(Boolean),
    remind: {
      enabled: remindEnabledEl.checked,
      daysBefore: parseInt(document.getElementById("remind-days").value, 10) || 0,
      time: document.getElementById("remind-time").value || "19:00",
      repeat: document.getElementById("remind-repeat").value,
    },
  };
}

// 编辑时保留同名子任务的完成状态
function mergeSubtasks(oldList, titles) {
  return titles.map((title) => {
    const old = (oldList || []).find((s) => s.title === title);
    return old ? { id: old.id, title, done: old.done } : { id: uid(), title, done: false };
  });
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const data = readForm();
  if (!data.title || !data.deadline) return;

  const id = document.getElementById("task-id").value;
  if (id) {
    const task = tasks.find((t) => t.id === id);
    if (task) {
      task.title = data.title;
      task.deadline = data.deadline;
      task.priority = data.priority;
      task.tags = data.tags;
      task.repeat = data.repeat;
      task.subtasks = mergeSubtasks(task.subtasks, data.subtaskTitles);
      task.remind = data.remind;
      task.remindedAt = {}; // 改了提醒设置，重置提醒记录
      touch(task);
    }
  } else {
    tasks.push({
      id: uid(),
      title: data.title,
      deadline: data.deadline,
      priority: data.priority,
      tags: data.tags,
      repeat: data.repeat,
      subtasks: mergeSubtasks([], data.subtaskTitles),
      remind: data.remind,
      done: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      remindedAt: {},
    });
  }

  saveTasks();
  resetForm();
  render();
  checkReminders(); // 新任务可能今天就要提醒
});

function startEdit(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  document.getElementById("task-id").value = task.id;
  document.getElementById("task-title").value = task.title;
  document.getElementById("task-deadline").value = task.deadline;
  document.getElementById("task-priority").value = task.priority || "normal";
  document.getElementById("task-tags").value = (task.tags || []).join(", ");
  document.getElementById("task-repeat").value = task.repeat || "none";
  document.getElementById("task-subtasks").value = (task.subtasks || []).map((s) => s.title).join("\n");
  remindEnabledEl.checked = task.remind.enabled;
  document.getElementById("remind-days").value = task.remind.daysBefore;
  document.getElementById("remind-time").value = task.remind.time;
  document.getElementById("remind-repeat").value = task.remind.repeat;
  document.getElementById("btn-submit").textContent = "保存修改";
  document.getElementById("btn-cancel").classList.remove("hidden");
  updateRemindUI();
  document.getElementById("task-title").focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function resetForm() {
  form.reset();
  document.getElementById("task-id").value = "";
  document.getElementById("remind-days").value = 3;
  document.getElementById("remind-time").value = "19:00";
  remindEnabledEl.checked = true;
  document.getElementById("btn-submit").textContent = "添加任务";
  document.getElementById("btn-cancel").classList.add("hidden");
  updateRemindUI();
}

document.getElementById("btn-cancel").addEventListener("click", resetForm);

// 提醒开关联动 + 提醒时间预览
function updateRemindUI() {
  document.getElementById("remind-detail").classList.toggle("hidden", !remindEnabledEl.checked);
  updateRemindPreview();
}

function updateRemindPreview() {
  const preview = document.getElementById("remind-preview");
  if (!remindEnabledEl.checked) {
    preview.textContent = "";
    return;
  }
  const deadlineVal = document.getElementById("task-deadline").value;
  if (!deadlineVal) {
    preview.textContent = "填了截止时间后，这里会显示具体提醒时间";
    return;
  }
  const data = readForm();
  const dates = getRemindDates({ deadline: data.deadline, remind: data.remind });
  if (!dates.length) {
    preview.textContent = "";
    return;
  }
  const fmt = (s) => {
    const d = new Date(s + "T00:00");
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  };
  if (data.remind.repeat === "once") {
    preview.textContent = `将于 ${fmt(dates[0])} ${data.remind.time} 提醒一次`;
  } else {
    preview.textContent = `${fmt(dates[0])} 至 ${fmt(dates[dates.length - 1])}，每天 ${data.remind.time} 提醒`;
  }
}

remindEnabledEl.addEventListener("change", updateRemindUI);
["task-deadline", "remind-days", "remind-time", "remind-repeat"].forEach((id) => {
  document.getElementById(id).addEventListener("input", updateRemindPreview);
  document.getElementById(id).addEventListener("change", updateRemindPreview);
});

// ---------- 通知权限 ----------
function updateNotifyBtn() {
  const btn = document.getElementById("btn-notify");
  if (!("Notification" in window)) {
    btn.textContent = "不支持通知";
    btn.disabled = true;
  } else if (Notification.permission === "granted") {
    btn.textContent = "通知已开启";
    btn.disabled = true;
  } else if (Notification.permission === "denied") {
    btn.textContent = "通知被浏览器拒绝";
  }
}

document.getElementById("btn-notify").addEventListener("click", async () => {
  if (!("Notification" in window)) return;
  await Notification.requestPermission();
  updateNotifyBtn();
  checkReminders();
});

// ---------- 云端同步（GitHub Secret Gist） ----------
let syncing = false;
let syncTimer = null;

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

function getBase() {
  try {
    return JSON.parse(localStorage.getItem(BASE_KEY)) || [];
  } catch (e) {
    return [];
  }
}

function setBase(list) {
  localStorage.setItem(BASE_KEY, JSON.stringify(list));
}

// 三路合并：base=上次同步的快照，local=本机，remote=云端
// 规则：只有一边改过 → 直接用改过的；两边都改且不同 → 保留两份（云端副本）
function mergeThreeWay(base, local, remote) {
  const byId = (list) => {
    const m = {};
    (list || []).forEach((t) => { if (t && t.id) m[t.id] = t; });
    return m;
  };
  const b = byId(base), l = byId(local), r = byId(remote);
  const ids = new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)]);
  const merged = [];
  let conflicts = 0;

  ids.forEach((id) => {
    const bt = b[id], lt = l[id], rt = r[id];
    const bFp = fingerprint(bt);
    const lChanged = !!lt && fingerprint(lt) !== bFp;
    const rChanged = !!rt && fingerprint(rt) !== bFp;

    if (!lChanged && !rChanged) {
      const pick = lt || rt;
      if (pick) merged.push(pick);
      return;
    }
    if (lChanged && !rChanged) { merged.push(lt); return; }
    if (!lChanged && rChanged) { merged.push(rt); return; }

    // 两边都改过
    if (!lt || !rt) { merged.push(lt || rt); return; }
    if (fingerprint(lt) === fingerprint(rt)) { merged.push(lt); return; }

    // 有一边删除 → 删除优先，避免已删任务复活
    if (lt.deletedAt || rt.deletedAt) {
      merged.push(touch({ ...(lt.deletedAt ? lt : rt), deletedAt: new Date().toISOString() }));
      return;
    }

    // 真冲突：本地保留原样，云端改成新 id 的副本
    merged.push(lt);
    const copy = JSON.parse(JSON.stringify(rt));
    copy.id = uid();
    copy.title = `${rt.title}（云端副本）`;
    copy.updatedAt = new Date().toISOString();
    merged.push(copy);
    conflicts++;
  });

  return { tasks: merged, conflicts };
}

function setSyncStatus(text, kind) {
  const el = document.getElementById("sync-status");
  if (!el) return;
  el.textContent = text;
  el.className = "sync-status" + (kind ? " " + kind : "");
}

async function ghRequest(path, token, options = {}) {
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (options.body) headers["Content-Type"] = "application/json";
  const res = await fetch("https://api.github.com" + path, { ...options, headers });
  if (!res.ok) {
    let msg = String(res.status);
    try {
      const j = await res.json();
      msg = j.message || msg;
    } catch (e) { /* 忽略解析失败 */ }
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

async function syncNow(manual) {
  const token = getToken();
  if (!token) {
    if (manual) {
      setSyncStatus("请先填 Token", "error");
      alerts.push({ id: uid(), note: "同步失败：还没有配置 GitHub Token。" });
      renderAlerts();
    }
    return;
  }
  if (syncing) return;
  if (navigator.onLine === false) {
    setSyncStatus("离线中，联网后自动同步", "warn");
    return;
  }

  syncing = true;
  setSyncStatus("同步中…");
  try {
    // 1. 找到自己的 gist（找不到就建一个 Secret Gist）
    let gistId = localStorage.getItem(GIST_KEY);
    let gist = null;
    if (gistId) {
      try {
        gist = await ghRequest("/gists/" + gistId, token);
      } catch (e) {
        gist = null; // 被删了就重新找
      }
    }
    if (!gist) {
      const list = await ghRequest("/gists?per_page=100", token);
      gist = (list || []).find((g) => (g.description || "").includes(SYNC_MARK));
      if (!gist) {
        gist = await ghRequest("/gists", token, {
          method: "POST",
          body: JSON.stringify({
            description: SYNC_MARK + " 任务清单同步数据（请勿删除）",
            public: false,
            files: { "tasks.json": { content: JSON.stringify({ version: 1, tasks: [] }) } },
          }),
        });
      }
      gistId = gist.id;
      localStorage.setItem(GIST_KEY, gistId);
    }

    // 2. 读云端任务
    let remote = [];
    const file = gist.files && gist.files["tasks.json"];
    if (file) {
      const content = file.truncated
        ? await (await fetch(file.raw_url)).text()
        : file.content;
      const parsed = JSON.parse(content);
      remote = Array.isArray(parsed.tasks) ? parsed.tasks : [];
    }

    // 3. 三路合并
    const base = getBase();
    const result = mergeThreeWay(base, tasks, remote);
    const changed = arrayFingerprint(result.tasks) !== arrayFingerprint(tasks) ||
                    arrayFingerprint(result.tasks) !== arrayFingerprint(remote);

    // 4. 有变化才推（避免无意义的 API 调用）
    if (changed || !file) {
      await ghRequest("/gists/" + gistId, token, {
        method: "PATCH",
        body: JSON.stringify({
          files: { "tasks.json": { content: JSON.stringify({ version: 1, tasks: result.tasks }) } },
        }),
      });
    }

    tasks = result.tasks;
    saveTasksRaw();
    setBase(JSON.parse(JSON.stringify(result.tasks)));

    const time = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
    setSyncStatus(`已同步 ${time} · ${tasks.filter((t) => !t.deletedAt).length} 条任务`, "ok");

    if (result.conflicts > 0) {
      alerts.push({
        id: uid(),
        note: `发现 ${result.conflicts} 条冲突，已保留两份（带"云端副本"字样），请手动合并后删除多余的一条。`,
      });
    }
    if (manual || result.conflicts > 0) renderAlerts();
    render();
  } catch (e) {
    const msg = String(e.message || e);
    let tip = msg;
    if (msg.includes("401")) tip = "Token 无效或已过期，请重新生成";
    else if (msg.includes("403")) tip = "权限不足：Token 需要勾选 gist";
    else if (msg.includes("Failed to fetch")) tip = "连不上 GitHub，检查网络";
    setSyncStatus("同步失败：" + tip, "error");
    if (manual) {
      alerts.push({ id: uid(), note: "同步失败：" + tip });
      renderAlerts();
    }
  } finally {
    syncing = false;
  }
}

// 存任务但不触发同步（同步内部用，避免递归）
function saveTasksRaw() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

function scheduleSync() {
  if (!getToken()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncNow(false), 2500); // 改动后 2.5 秒推一次
}

// ---------- 同步设置面板 ----------
const syncPanel = document.getElementById("sync-panel");
const tokenInput = document.getElementById("sync-token");

function updateSyncUI() {
  const has = !!getToken();
  tokenInput.value = getToken();
  document.getElementById("btn-sync-now").disabled = !has;
  document.getElementById("btn-sync-clear").disabled = !has;
  setSyncStatus(has ? "已配置 Token，随时可同步" : "未配置 Token", has ? "warn" : "");
}

document.getElementById("btn-sync-panel").addEventListener("click", () => {
  syncPanel.classList.toggle("hidden");
});

document.getElementById("btn-sync-save").addEventListener("click", async () => {
  const val = tokenInput.value.trim();
  if (!val) {
    setSyncStatus("请先粘贴 Token", "error");
    tokenInput.focus();
    return;
  }
  if (!/^gh[pousr]_/.test(val)) {
    if (!confirm("Token 通常以 ghp_ 或 github_pat_ 开头。确定要用这个值吗？")) return;
  }
  localStorage.setItem(TOKEN_KEY, val);
  updateSyncUI();
  await syncNow(true);
});

document.getElementById("btn-sync-now").addEventListener("click", () => syncNow(true));

document.getElementById("btn-sync-clear").addEventListener("click", () => {
  if (!confirm("清除本机保存的 Token？任务数据不会删除。")) return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(BASE_KEY);
  localStorage.removeItem(GIST_KEY);
  updateSyncUI();
  alerts.push({ id: uid(), note: "已清除本机 Token，自动同步已停止。任务数据仍保存在本地。" });
  renderAlerts();
});

// 导出 JSON 备份（本地全量数据，含墓碑，可保留删除记录）
document.getElementById("btn-backup").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), tasks }, null, 2)],
    { type: "application/json;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `任务清单备份-${formatDate(new Date())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// 联网 / 回到页面时自动同步
window.addEventListener("online", () => { if (getToken()) syncNow(false); });
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && getToken()) syncNow(false);
});

// ---------- 启动 ----------
render();
updateRemindUI();
updateNotifyBtn();
updateSyncUI();
checkReminders();
setInterval(checkReminders, 30 * 1000); // 每 30 秒检查一次
if (getToken()) {
  syncNow(false);                          // 打开页面先拉一次
  setInterval(() => syncNow(false), 3 * 60 * 1000); // 每 3 分钟轮询一次
}

// ---------- 导出日历 .ics（半自动同步到系统日历） ----------
function escICS(s) {
  return String(s)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function exportICS() {
  const list = tasks.filter((t) => !t.done && t.remind && t.remind.enabled);
  if (!list.length) {
    alerts.push({ id: uid(), note: "没有可导出的任务：先添加任务并开启提醒。" });
    renderAlerts();
    return;
  }

  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (d) =>
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TaskApp//CN", "CALSCALE:GREGORIAN"];
  let count = 0;

  list.forEach((t) => {
    const dates = getRemindDates(t);
    if (!dates.length) return;
    const [hh, mm] = (t.remind.time || "19:00").split(":").map(Number);
    const start = new Date(dates[0] + "T00:00");
    start.setHours(hh, mm, 0, 0);
    const end = new Date(start.getTime() + 15 * 60000);

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${t.id}@taskapp`);
    lines.push(`DTSTAMP:${fmt(new Date())}`);
    lines.push(`DTSTART:${fmt(start)}`);  // 本地时间，不带 Z
    lines.push(`DTEND:${fmt(end)}`);
    lines.push(`SUMMARY:任务提醒：${escICS(t.title)}`);
    lines.push(`DESCRIPTION:截止 ${escICS(formatDeadline(t.deadline))}`);
    if (t.remind.repeat === "daily" && dates.length > 1) {
      lines.push(`RRULE:FREQ=DAILY;COUNT=${dates.length}`);
    }
    lines.push("BEGIN:VALARM", "TRIGGER:-PT0M", "ACTION:DISPLAY", `DESCRIPTION:${escICS(t.title)}`, "END:VALARM");
    lines.push("END:VEVENT");
    count++;
  });

  lines.push("END:VCALENDAR");
  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "任务提醒.ics";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);

  alerts.push({
    id: uid(),
    note: `已导出 ${count} 条提醒到「任务提醒.ics」，用手机日历打开/导入即可生成系统级提醒。改了任务后重新导出一次。`,
  });
  renderAlerts();
}

document.getElementById("btn-export").addEventListener("click", exportICS);

// ---------- PWA：注册 Service Worker（离线缓存） ----------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((err) => {
      console.log("Service Worker 注册失败：", err);
    });
  });
}

// ---------- PWA：安装到主屏幕 ----------
let deferredInstallPrompt = null;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); // 拦下默认提示，改用我们自己的按钮
  deferredInstallPrompt = e;
  document.getElementById("btn-install").classList.remove("hidden");
});

document.getElementById("btn-install").addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  document.getElementById("btn-install").classList.add("hidden");
});

window.addEventListener("appinstalled", () => {
  document.getElementById("btn-install").classList.add("hidden");
});
