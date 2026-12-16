// Без DOM: разбор брошенного и текст для поля (тест - tests/test_pure.py через node)

// Папки из dataTransfer события drop или paste - только если там одни папки (хоть одна); иначе null, и всё остаётся ядру.
// webkitGetAsEntry работает только во время самого события.
export function foldersOf(dt) {
  const items = [...(dt?.items || [])].filter((it) => it.kind === "file");
  if (!items.length) return null;
  const entries = items.map((it) => it.webkitGetAsEntry?.());
  return entries.every((en) => en && en.isDirectory) ? entries : null;
}

// пути в поле: через пробел; путь с пробелом или кавычкой - в кавычках
export function joinPaths(paths) {
  return paths.map((p) => (/[\s"'\\]/.test(p) ? `"${p.replace(/(["\\])/g, "\\$1")}"` : p)).join(" ");
}
