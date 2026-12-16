import json
import os
import subprocess
import unittest

WEB = os.path.join(os.path.dirname(__file__), "..", "web", "pure.js")


def js(code):
    src = f'import * as m from "{os.path.realpath(WEB)}";\n{code}'
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", src], capture_output=True, text=True, check=True).stdout)


def dt(*kinds):
    items = ", ".join(f'{{kind: "file", webkitGetAsEntry: () => ({{name: "n{i}", isDirectory: {str(k == "dir").lower()}}})}}'
                      for i, k in enumerate(kinds))
    return f"{{items: [{items}]}}"


class Pure(unittest.TestCase):
    def test_only_folders_are_taken(self):
        self.assertEqual(js(f"console.log(JSON.stringify(m.foldersOf({dt('dir', 'dir')}).map(e => e.name)))"), ["n0", "n1"])

    def test_a_file_among_them_leaves_the_drop_to_the_core(self):
        self.assertIsNone(js(f"console.log(JSON.stringify(m.foldersOf({dt('dir', 'file')})))"))
        self.assertIsNone(js("console.log(JSON.stringify(m.foldersOf({items: []})))"))

    def test_paths_with_spaces_are_quoted(self):
        self.assertEqual(js('console.log(JSON.stringify(m.joinPaths(["~/a", "~/My Projects/b"])))'), '~/a "~/My Projects/b"')


class Paste(unittest.TestCase):
    # ⌘C в Finder и ⌘V в поле: Safari отдаёт папку в clipboardData так же, как при броске, и без плагина ядро отвечает
    # «это папка, со страницы её не прислать»
    def test_a_pasted_folder_is_taken_like_a_dropped_one(self):
        src = open(os.path.join(os.path.dirname(WEB), "main.js"), encoding="utf-8").read()
        self.assertIn('document.addEventListener("paste", onPaste, true)', src)
        body = src.split("function onPaste", 1)[1].split("\n}\n", 1)[0]
        self.assertIn("foldersOf(e.clipboardData)", body)
        self.assertIn('closest("fieldset")', body)   # поле карточки вопроса - ядру


class Unreachable(unittest.TestCase):
    # процесс не ответил при загрузке страницы - папку всё равно берёт плагин и пишет причину, а не отдаёт ядру
    # с его «это папка, со страницы её не прислать»
    def test_only_a_process_without_spotlight_leaves_the_folder_to_the_core(self):
        src = open(os.path.join(os.path.dirname(WEB), "main.js"), encoding="utf-8").read()
        self.assertNotIn("!spotlight) return", src)
        self.assertEqual(src.count("spotlight === false) return"), 2)
        self.assertIn("не отвечает на ${base()}", src)


if __name__ == "__main__":
    unittest.main()
