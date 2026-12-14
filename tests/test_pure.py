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


if __name__ == "__main__":
    unittest.main()
