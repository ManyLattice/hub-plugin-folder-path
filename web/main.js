// Папка, брошенная в чат или вставленная туда (⌘C в Finder, ⌘V в поле), - путём в поле ввода. Браузер отдаёт странице
// только имя папки, не путь, поэтому JS берёт имя и до 40 имён внутри неё (webkitGetAsEntry, только во время события
// drop или paste), а процесс плагина (main.py, порт
// страницы + 6) ищет папку на диске через Spotlight и сверяет содержимое. Один ответ - путь сразу в поле; несколько -
// короткий список на выбор. Только на этом Mac (страница с 127.0.0.1 / localhost): с телефона процесса не достать, и
// там остаётся поведение ядра.
import { foldersOf, joinPaths } from "./pure.js";

const LOCAL = ["127.0.0.1", "localhost"].includes(location.hostname);
const base = () => `http://${location.hostname}:${Number(location.port || 80) + 6}`;
const KIDS = 40;

let hub = null, layer = null, hideTimer = 0, pending = null;
// ответ процесса: true - Spotlight есть (macOS), false - нет (Linux, Windows: папку берёт ядро), null - ещё не ответил
// или не достучались; тогда папку всё равно берёт плагин и спрашивает процесс заново, а при сбое пишет причину
let spotlight = null;

function ask() {
  return fetch(`${base()}/info`, { headers: { "X-Hub": "1" }, cache: "no-store" })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`ответ ${r.status}`))))
    .then((d) => { spotlight = d?.spotlight === true; return spotlight; });
}

// поле ввода той формы, над которой бросили папку; бросили на ленту - поле чата под ней
function formOf(target) {
  return target?.closest?.("form.composer") || document.getElementById("main")?.querySelector("form.composer") || null;
}

// вставка в позицию курсора, через input: ядро сохраняет черновик и растит поле по этому событию
function insert(form, text) {
  const ta = form?.querySelector("textarea");
  if (!ta) return;
  const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
  const before = ta.value.slice(0, a), after = ta.value.slice(b);
  const pad = before && !/\s$/.test(before) ? " " : "";
  const tail = after && !/^\s/.test(after) ? " " : "";
  ta.value = before + pad + text + tail + after;
  const at = (before + pad + text + tail).length;
  ta.setSelectionRange(at, at);
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  ta.focus();
}

function readKids(entry) {
  return new Promise((done) => {
    const r = entry.createReader();
    r.readEntries((list) => done(list.slice(0, KIDS).map((x) => x.name)), () => done([]));
  });
}

async function find(entry) {
  const kids = await readKids(entry);
  const r = await fetch(`${base()}/find`, { method: "POST", headers: { "X-Hub": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ name: entry.name, kids }) });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()).paths || [];
}

function close() {
  clearTimeout(hideTimer);
  const p = pending; pending = null; p?.(null);   // список закрыт мимо пунктов - как «Отмена»
  layer?.remove();
  layer = null;
}

// окно над полем ввода: в своём слое на body (область страницы может быть своим слоем, fixed внутри неё не всплывёт)
function popup(form, build) {
  close();
  const box = form?.getBoundingClientRect();
  layer = document.createElement("div");
  layer.className = "fpth-pop";
  if (box) {
    layer.style.left = `${Math.max(8, box.left)}px`;
    layer.style.bottom = `${Math.max(8, innerHeight - box.top + 8)}px`;
    layer.style.maxWidth = `${Math.max(260, box.width)}px`;
  }
  build(layer);
  document.body.append(layer);
  return layer;
}

function note(form, text) {
  popup(form, (el) => { el.classList.add("fpth-note"); el.textContent = text; });
  hideTimer = setTimeout(close, 6000);
}

function choose(form, name, paths) {
  return new Promise((resolve) => {
    const done = (v) => { pending = null; resolve(v); };
    popup(form, (el) => {
      const h = document.createElement("div");
      h.className = "fpth-h";
      h.textContent = `Папок «${name}» несколько - какая?`;
      el.append(h);
      for (const p of paths) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "fpth-i";
        b.textContent = p;
        b.title = p;
        b.addEventListener("click", () => { close(); done(p); });
        el.append(b);
      }
      const x = document.createElement("button");
      x.type = "button";
      x.className = "fpth-x";
      x.textContent = "Отмена";
      x.addEventListener("click", () => { close(); done(null); });
      el.append(x);
    });
    pending = resolve;
  });
}

async function handle(form, entries) {
  const got = [], lost = [];
  const down = (err) => note(form, `Плагин folder-path не отвечает на ${base()} (${err?.message || err}): напишите путь к папке сами (⌥⌘C в Finder)`);
  if (spotlight === null) {
    try { await ask(); } catch (err) { down(err); return; }
    if (!spotlight) { note(form, "Spotlight на этой машине нет: напишите путь к папке сами"); return; }
  }
  for (const en of entries) {
    let paths;
    try { paths = await find(en); } catch (err) { down(err); return; }
    if (paths.length === 1) got.push(paths[0]);
    else if (paths.length > 1) { const p = await choose(form, en.name, paths); if (p) got.push(p); }
    else lost.push(en.name);
  }
  if (got.length) insert(form, joinPaths(got));
  if (lost.length) note(form, `Не нашёл через Spotlight: ${lost.join(", ")}. Напишите путь сами (⌥⌘C в Finder)`);
}

function onDrop(e) {
  if (!LOCAL || spotlight === false) return;   // без Spotlight (Linux, Windows) подсказку о папке даёт ядро
  const main = document.getElementById("main");
  if (!main || !main.contains(e.target) || e.target.closest?.("fieldset")) return;   // поле файла в карточке вопроса - ядру
  const form = formOf(e.target);
  if (!form) return;
  const entries = foldersOf(e.dataTransfer);
  if (!entries) return;   // не только папки: файлы прикладывает ядро, как прежде
  e.preventDefault();
  e.stopImmediatePropagation();
  main.classList.remove("dragging");
  form.classList.remove("dragging");
  handle(form, entries);
}

// ⌘V папки из Finder: в поле чата, не в поле карточки вопроса (там своя вставка ядра); файлы и текст - ядру, как прежде
function onPaste(e) {
  if (!LOCAL || spotlight === false) return;
  const main = document.getElementById("main");
  const form = e.target?.closest?.("form.composer");
  if (!main || !form || !main.contains(form) || e.target.closest("fieldset")) return;
  const entries = foldersOf(e.clipboardData);
  if (!entries) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  handle(form, entries);
}

const CSS = `
.fpth-pop { position: fixed; z-index: 2147483000; box-sizing: border-box; min-width: 260px; padding: 6px;
  display: flex; flex-direction: column; gap: 2px; border-radius: 12px; background: var(--popover, var(--card, #fff));
  color: var(--popover-foreground, var(--foreground, #111)); box-shadow: 0 8px 28px rgb(0 0 0 / 0.22), 0 0 0 1px rgb(127 127 127 / 0.18);
  font: 13px/1.35 var(--font, system-ui); }
.fpth-pop.fpth-note { padding: 10px 12px; }
.fpth-h { padding: 6px 8px 4px; color: var(--muted-foreground, #666); }
.fpth-i, .fpth-x { appearance: none; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left;
  padding: 7px 8px; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fpth-i { font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; }
.fpth-x { color: var(--muted-foreground, #666); }
.fpth-i:hover, .fpth-x:hover, .fpth-i:focus-visible, .fpth-x:focus-visible { background: color-mix(in srgb, currentColor 9%, transparent); outline: none; }
`;

export default function register(h) {
  hub = h;
  if (!LOCAL) return;
  ask().catch(() => {});   // не достучались - спросим снова, когда бросят папку
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.append(st);
  document.addEventListener("drop", onDrop, true);
  document.addEventListener("paste", onPaste, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && layer) close(); }, true);
  document.addEventListener("pointerdown", (e) => { if (layer && !layer.contains(e.target)) close(); }, true);
}
