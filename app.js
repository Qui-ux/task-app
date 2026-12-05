/* 任务清单 App - 第一步：核心功能
 * 数据存在浏览器 localStorage，刷新不丢。
 * 提醒：提前 N 天 + 指定时刻，可选"只提醒一次"或"每天提醒直到截止"。
 */

const STORAGE_KEY = "taskApp.tasks.v1";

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
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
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
  const active = tasks.filter((t) => !t.done).sort((a, b) => {
    const pa = prioRank[a.priority || "normal"] ?? 1;
    const pb = prioRank[b.priority || "normal"] ?? 1;
    return pa - pb || a.deadline.localeCompare(b.deadline);
  });
  const done = tasks.filter((t) => t.done).sort((a, b) => b.deadline.localeCompare(a.deadline));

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
  saveTasks();
  render();
}

function toggleSubtask(taskId, subId) {
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return;
  const sub = (task.subtasks || []).find((s) => s.id === subId);
  if (sub) {
    sub.done = !sub.done;
    saveTasks();
    render();
  }
}

function removeTask(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  if (!confirm(`确定删除「${task.title}」吗？`)) return;
  tasks = tasks.filter((t) => t.id !== id);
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

// ---------- 启动 ----------
render();
updateRemindUI();
updateNotifyBtn();
checkReminders();
setInterval(checkReminders, 30 * 1000); // 每 30 秒检查一次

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
