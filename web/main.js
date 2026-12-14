// Папка, брошенная в чат, - путём в поле ввода. Браузер отдаёт странице только имя папки, не путь, поэтому JS берёт
// имя и до 40 имён внутри неё (webkitGetAsEntry, только во время события drop), а процесс плагина (main.py, порт
// страницы + 16) ищет папку на диске через Spotlight и сверяет содержимое. Один ответ - путь сразу в поле; несколько -
// короткий список на выбор. Только на этом Mac (страница с 127.0.0.1 / localhost): с телефона процесса не достать, и
// там остаётся поведение ядра.
import { foldersOf, joinPaths } from "./pure.js";

const LOCAL = ["127.0.0.1", "localhost"].includes(location.hostname);
const base = () => `http://${location.hostname}:${Number(location.port || 80) + 16}`;
const KIDS = 40;

let hub = null, layer = null, hideTimer = 0, pending = null;

function field() {
  return document.querySelector("form.composer textarea");
}

// вставка в позицию курсора, через input: ядро сохраняет черновик и растит поле по этому событию
function insert(text) {
  const ta = field();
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
function popup(build) {
  close();
  const form = document.querySelector("form.composer");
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

function note(text) {
  popup((el) => { el.classList.add("fpth-note"); el.textContent = text; });
  hideTimer = setTimeout(close, 6000);
}

function choose(name, paths) {
  return new Promise((resolve) => {
    const done = (v) => { pending = null; resolve(v); };
    popup((el) => {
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

async function handle(entries) {
  const got = [], lost = [];
  for (const en of entries) {
    let paths;
    try { paths = await find(en); } catch { note("Плагин folder-path не отвечает: напишите путь к папке сами (⌥⌘C в Finder)"); return; }
    if (paths.length === 1) got.push(paths[0]);
    else if (paths.length > 1) { const p = await choose(en.name, paths); if (p) got.push(p); }
    else lost.push(en.name);
  }
  if (got.length) insert(joinPaths(got));
  if (lost.length) note(`Не нашёл через Spotlight: ${lost.join(", ")}. Напишите путь сами (⌥⌘C в Finder)`);
}

function onDrop(e) {
  if (!LOCAL || !document.querySelector("form.composer")) return;
  const main = document.getElementById("main");
  if (!main || !main.contains(e.target) || e.target.closest?.("fieldset")) return;   // поле файла в карточке вопроса - ядру
  const entries = foldersOf(e.dataTransfer);
  if (!entries) return;   // не только папки: файлы прикладывает ядро, как прежде
  e.preventDefault();
  e.stopImmediatePropagation();
  main.classList.remove("dragging");
  document.querySelector("form.composer")?.classList.remove("dragging");
  handle(entries);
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
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.append(st);
  document.addEventListener("drop", onDrop, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && layer) close(); }, true);
  document.addEventListener("pointerdown", (e) => { if (layer && !layer.contains(e.target)) close(); }, true);
}
