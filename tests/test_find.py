import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import main  # noqa: E402


class Find(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = os.path.realpath(self.tmp.name)
        for d, kids in {"a/docs": ["x.md", "y.md"], "b/docs": ["x.md", "z.md"], "c/docs": []}.items():
            os.makedirs(os.path.join(self.root, d))
            for k in kids:
                open(os.path.join(self.root, d, k), "w").close()
        self.all = [os.path.join(self.root, d) for d in ("a/docs", "b/docs", "c/docs")]

    def tearDown(self):
        self.tmp.cleanup()

    def run_find(self, name, kids, found=None):
        with mock.patch.object(main, "mdfind", side_effect=lambda n, w=None: list(self.all if found is None else found)), \
                mock.patch.object(main, "HOME", self.root):
            return main.find(name, kids)

    def test_the_contents_pick_one_of_same_named_folders(self):
        self.assertEqual(self.run_find("docs", ["x.md", "z.md"]), ["~/b/docs"])

    def test_without_a_full_match_the_closest_ones_come(self):
        self.assertEqual(self.run_find("docs", ["x.md", "q.md"]), ["~/a/docs", "~/b/docs"])

    def test_an_empty_folder_gets_every_folder_of_that_name(self):
        self.assertEqual(self.run_find("docs", []), ["~/a/docs", "~/b/docs", "~/c/docs"])

    def test_nothing_found_is_empty(self):
        self.assertEqual(self.run_find("docs", ["x.md"], found=[]), [])

    def test_a_bad_name_is_not_searched(self):
        for n in ("", "..", " "):
            self.assertEqual(self.run_find(n, []), [])

    def test_quotes_in_the_name_do_not_break_the_query(self):
        self.assertEqual(main._quote('a"b\\c'), 'a\\"b\\\\c')

    def test_spotlight_only_on_macos_with_mdfind(self):
        for plat, which, want in (("darwin", "/usr/bin/mdfind", True), ("linux", "/usr/bin/mdfind", False),
                                  ("win32", None, False), ("darwin", None, False)):
            with mock.patch.object(main.sys, "platform", plat), mock.patch.object(main.shutil, "which", return_value=which):
                self.assertEqual(main.can_search(), want, plat)

    def test_the_port_stays_off_the_ports_of_other_hubs_and_plugins(self):
        # the core gives extra hubs their page and Files in pairs from 8801; the catalog's plugins take page + 8..12
        self.assertLess(8787 + main.OFFSET, 8801)
        self.assertNotIn(main.OFFSET, (1, 3, 5, 8, 9, 10, 11, 12))   # Files; 8790/8792 tailnet; plugins
        js = open(os.path.join(os.path.dirname(__file__), "..", "web", "main.js"), encoding="utf-8").read()
        self.assertIn(f"Number(location.port || 80) + {main.OFFSET}", js)

    def test_the_page_asks_the_platform_before_taking_a_drop(self):
        h = main.Handler.__new__(main.Handler)
        h.headers = {"Origin": f"http://127.0.0.1:{main.WEB_PORT}"}
        h.path = "/info"
        sent = []
        h.reply = lambda code, body, origin=None: sent.append((code, body))
        with mock.patch.object(main, "can_search", return_value=False):
            h.do_GET()
        self.assertEqual(sent, [(200, {"spotlight": False})])

    def test_only_the_hub_page_may_ask(self):
        h = main.Handler.__new__(main.Handler)
        h.headers = {"Origin": "http://evil.example"}
        sent = []
        h.reply = lambda code, body, origin=None: sent.append(code)
        self.assertIsNone(h.ours())
        self.assertEqual(sent, [403])


class Live(unittest.TestCase):
    def test_spotlight_finds_this_repo(self):
        here = os.path.realpath(os.path.join(os.path.dirname(__file__), ".."))
        if not here.startswith(os.path.expanduser("~") + "/"):
            self.skipTest("not under home")
        got = main.find(os.path.basename(here), ["main.py", "hub-plugin.json", "web"])
        if not got:
            self.skipTest("Spotlight has not indexed this folder")
        self.assertIn(main.tilde(here), got)


if __name__ == "__main__":
    unittest.main()
