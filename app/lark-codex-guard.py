"""Manage only the library-owned, path-specific Codex global skill rules."""
import argparse
import json
import re
import sys
import tomllib
from pathlib import Path

BEGIN = "# >>> my-skill-library lark project-only >>>"
END = "# <<< my-skill-library lark project-only <<<"
LIBRARY = Path(__file__).resolve().parent.parent


def parse_config(text):
    try:
        return tomllib.loads(text.lstrip("\ufeff"))
    except tomllib.TOMLDecodeError as exc:
        raise ValueError("Codex 配置格式无效；请检查 config.toml 后重试。") from exc


def skill_ids():
    active = json.loads((LIBRARY / "collections" / "lark" / "active.json").read_text(encoding="utf-8"))
    snapshot = active.get("id", "")
    if not re.fullmatch(r"(?:local|release)-[a-f0-9]{20}", snapshot):
        raise ValueError("技能库活动快照无效。")
    manifest = json.loads((LIBRARY / "collections" / "lark" / "versions" / snapshot / "manifest.json").read_text(encoding="utf-8"))
    ids = sorted(manifest.get("skills", {}).keys())
    if not ids or any(not re.fullmatch(r"lark-[a-z0-9]+(?:-[a-z0-9]+)*", name) for name in ids):
        raise ValueError("技能库清单中的技能名称无效。")
    return ids


def block_for(home, ids, newline="\n"):
    lines = [BEGIN, "# 只禁用用户级路径；项目内同名技能不受这些规则影响。"]
    for directory in (".agents", ".codex"):
        for name in ids:
            path = (home / directory / "skills" / name / "SKILL.md").as_posix()
            lines.extend(("[[skills.config]]", "path = " + json.dumps(path, ensure_ascii=False), "enabled = false"))
    lines.append(END)
    return newline.join(lines) + newline


def markers(text):
    if text.count(BEGIN) != text.count(END) or text.count(BEGIN) > 1:
        raise ValueError("Codex 配置中的技能库规则标记不完整；请检查后重试。")
    if BEGIN not in text:
        return None
    start = text.index(BEGIN)
    end = text.index(END, start) + len(END)
    while end < len(text) and text[end] in "\r\n":
        end += 1
    return start, end


def enable(config, home, ids):
    data = config.read_bytes() if config.exists() else b""
    text = data.decode("utf-8-sig")
    parse_config(text)
    existing = markers(text)
    if existing:
        raise ValueError("Codex 配置已有技能库规则；请先使用 --disable 移除后再更新。")
    newline = "\r\n" if "\r\n" in text else "\n"
    prefix = "" if not text or text.endswith(("\n", "\r")) else newline
    block = prefix + block_for(home, ids, newline)
    parse_config(text + block)
    if config.exists() and config.read_bytes() != data:
        raise ValueError("Codex 配置在检查期间发生变化；请重试。")
    config.parent.mkdir(parents=True, exist_ok=True)
    with config.open("ab") as file:
        file.write(block.encode("utf-8"))
    print("已为", len(ids), "个飞书技能配置", len(ids) * 2, "条用户级路径禁用规则；项目路径未禁用。")


def disable(config, home=None):
    home = home or Path.home()
    data = config.read_bytes()
    text = data.decode("utf-8-sig")
    parse_config(text)
    match = markers(text)
    if not match:
        raise ValueError("Codex 配置中没有技能库规则。")
    start, end = match
    if text[end:].strip():
        raise ValueError("技能库规则后有其他配置，未修改；请手动移除两条标记之间的规则。")
    try:
        block_rules = tomllib.loads(text[start:end]).get("skills", {}).get("config", [])
    except tomllib.TOMLDecodeError as exc:
        raise ValueError("技能库规则块格式无效；请检查后重试。") from exc
    roots = [home / ".agents" / "skills", home / ".codex" / "skills"]
    for rule in block_rules:
        path = rule.get("path")
        owned = False
        if isinstance(path, str) and rule.get("enabled") is False and set(rule) <= {"path", "enabled"}:
            for root in roots:
                try:
                    relative = Path(path).relative_to(root)
                    owned = len(relative.parts) == 2 and relative.parts[1] == "SKILL.md" and bool(
                        re.fullmatch(r"lark-[a-z0-9]+(?:-[a-z0-9]+)*", relative.parts[0])
                    )
                except ValueError:
                    continue
                if owned:
                    break
        if not owned:
            raise ValueError("技能库规则块内还有项目技能开关或其他规则，未修改；请先恢复这些项目技能或手动移除全局路径规则。")
    prefix = text[:start]
    parse_config(prefix)
    if config.read_bytes() != data:
        raise ValueError("Codex 配置在检查期间发生变化；请重试。")
    # Truncate only the block that this tool appended; preserve all earlier bytes.
    offset = len(prefix.encode("utf-8")) + (3 if data.startswith(b"\xef\xbb\xbf") else 0)
    with config.open("r+b") as file:
        file.truncate(offset)
    print("已移除技能库的用户级路径禁用规则；其他配置保留。")


def main():
    parser = argparse.ArgumentParser()
    operation = parser.add_mutually_exclusive_group(required=True)
    operation.add_argument("--enable", action="store_true")
    operation.add_argument("--disable", action="store_true")
    parser.add_argument("--config", type=Path, default=Path.home() / ".codex" / "config.toml")
    parser.add_argument("--user-root", type=Path, default=Path.home())
    args = parser.parse_args()
    if args.enable:
        enable(args.config, args.user_root, skill_ids())
    else:
        disable(args.config, args.user_root)


if __name__ == "__main__":
    try:
        main()
    except (OSError, UnicodeError, ValueError, json.JSONDecodeError) as exc:
        print("配置隔离规则失败：" + str(exc), file=sys.stderr)
        sys.exit(1)
