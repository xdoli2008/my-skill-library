import importlib.util
import tempfile
import tomllib
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parent.parent / "app" / "lark-codex-guard.py"
SPEC = importlib.util.spec_from_file_location("lark_codex_guard", MODULE_PATH)
guard = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(guard)


class CodexGuardTest(unittest.TestCase):
    def test_adds_only_global_path_rules_and_removes_own_block(self):
        with tempfile.TemporaryDirectory(prefix="lark-guard-") as folder:
            root = Path(folder)
            config = root / "config.toml"
            original = '# User settings\nmodel = "example"\n[[skills.config]]\nname = "other"\nenabled = true\n'
            config.write_text(original, encoding="utf-8", newline="")
            guard.enable(config, root, ["lark-doc", "lark-shared"])
            rules = tomllib.loads(config.read_text(encoding="utf-8"))["skills"]["config"]
            self.assertEqual(len(rules), 5)
            self.assertEqual(rules[0], {"name": "other", "enabled": True})
            self.assertTrue(all(rule["enabled"] is False for rule in rules[1:]))
            self.assertTrue(all("/skills/lark-" in rule["path"] for rule in rules[1:]))
            self.assertTrue(all("/project/" not in rule["path"] for rule in rules[1:]))
            guard.disable(config, root)
            self.assertEqual(config.read_text(encoding="utf-8"), original)

    def test_does_not_remove_user_content_appended_after_block(self):
        with tempfile.TemporaryDirectory(prefix="lark-guard-") as folder:
            root = Path(folder)
            config = root / "config.toml"
            config.write_text('model = "example"\n', encoding="utf-8")
            guard.enable(config, root, ["lark-doc"])
            with config.open("a", encoding="utf-8") as file:
                file.write('\n[custom]\nvalue = "kept"\n')
            before = config.read_bytes()
            with self.assertRaisesRegex(ValueError, "后有其他配置"):
                guard.disable(config, root)
            self.assertEqual(config.read_bytes(), before)

    def test_does_not_remove_project_rules_inserted_inside_guard_block(self):
        with tempfile.TemporaryDirectory(prefix="lark-guard-") as folder:
            root = Path(folder)
            config = root / "config.toml"
            config.write_text('model = "example"\n', encoding="utf-8")
            guard.enable(config, root, ["lark-doc"])
            data = config.read_text(encoding="utf-8")
            extra = '[[skills.config]]\npath = "/project/.agents/skills/lark-doc/SKILL.md"\nenabled = false\n'
            config.write_text(data.replace(guard.END, extra + guard.END), encoding="utf-8")
            before = config.read_bytes()
            with self.assertRaisesRegex(ValueError, "还有项目技能开关"):
                guard.disable(config, root)
            self.assertEqual(config.read_bytes(), before)

    def test_invalid_existing_config_is_untouched(self):
        with tempfile.TemporaryDirectory(prefix="lark-guard-") as folder:
            root = Path(folder)
            config = root / "config.toml"
            config.write_text("broken = [\n", encoding="utf-8")
            before = config.read_bytes()
            with self.assertRaisesRegex(ValueError, "配置格式无效"):
                guard.enable(config, root, ["lark-doc"])
            self.assertEqual(config.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
