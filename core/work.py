"""Desktop commands over the pinned NovelRPG engine. Only player-visible data leaves this process."""

import json
import sys
from contextlib import closing
from pathlib import Path
from uuid import uuid4

ENGINE = (
    Path(__file__).resolve().parents[1] / "vendor/novel-rpg-skill/novel-rpg/scripts"
)
sys.path.insert(0, str(ENGINE))
from engine import (
    allowed,
    branch_info,
    change,
    checked_page,
    connect,
    require,
    snapshot,
)
from story import character_sheet, run


def view(root, db, branch):
    head = branch_info(db, branch)["head"]
    facts, pages, actions, pending = snapshot(db, head)
    scenes, chapters = [], []
    last_action = None
    for page in pages.values():
        # Old saves refer to manuscript files. Only read paths within this work.
        path = (root / page["file"]).resolve()
        require(root in path.parents, "存档引用了作品目录外的文件")
        action = actions.get(page.get("action"), {})
        if action.get("private"):
            continue
        entry = {k: page[k] for k in ("slot", "source", "volume", "chapter")}
        entry["text"] = checked_page(root, db, page)
        if page.get("source_type") == "edition":
            chapters.append(entry)
            continue
        if (
            action
            and not action.get("private")
            and not action.get("roll", {}).get("hidden")
        ):
            entry["intent"] = action["intent"]
            entry["roll"] = action.get("result")
        last_action = page.get("action")
        scenes.append(entry)
    unresolved = None
    if pending:
        action = actions[pending]
        if action.get("private") or action.get("roll", {}).get("hidden"):
            unresolved = {"private": True}
        else:
            unresolved = {
                "action": pending,
                "intent": action["intent"],
                "roll": action.get("result"),
            }
            for f in action["facts"]:
                if f["key"] == "desk.newVolume" and allowed(f, "player"):
                    unresolved["newVolume"] = f["value"]
    menu = facts.get("ui.choice", {})
    offers = facts.get("desk.checks", {})
    checks = (
        offers.get("value")
        if offers
        and allowed(offers, "player")
        and offers.get("source") == menu.get("source")
        else None
    )
    choices = (
        menu.get("value") if menu and allowed(menu, "player") and not pending else []
    )
    sheet = character_sheet(db, head, "player")
    delta = []
    if not pending and scenes and scenes[-1]["source"] == head and last_action:
        parent = db.execute(
            "SELECT parent FROM nodes WHERE id=?", (last_action,)
        ).fetchone()
        if parent and parent[0]:
            before = {
                f["key"]: f for f in character_sheet(db, parent[0], "player")["fields"]
            }
            for field in sheet["fields"]:
                old = before.get(field["key"])
                if not old or field["value"] != old["value"]:
                    delta.append(
                        {
                            "label": field["label"],
                            "before": old["value"] if old else None,
                            "after": field["value"],
                        }
                    )
    card_keys = {entry["key"] for entry in sheet["fields"]}
    visible = [
        f for f in facts.values() if allowed(f, "player") and f["value"] is not None
    ]
    companions = {}
    for f in visible:
        key = f["key"]
        actor = (
            key.removeprefix("sheet.")
            if key.startswith("sheet.") and isinstance(f["value"], list)
            else None
        )
        if key.startswith("character:"):
            actor = key[len("character:") :]
        if actor and actor != "player" and actor not in companions:
            card = character_sheet(db, head, actor)["fields"]
            if card:
                companions[actor] = card
    memory = [
        {"key": f["key"], "value": f["value"], "pinned": bool(f.get("pinned"))}
        for f in visible
        if f["key"] not in card_keys
        and not f["key"].startswith(("ui.", "desk.", "sheet."))
    ]
    setting_file = root / "设定.md"
    require(root in setting_file.resolve().parents, "设定文件超出作品目录")
    setting = (
        setting_file.read_text(encoding="utf-8-sig") if setting_file.is_file() else ""
    )
    return dict(
        title=db.execute("SELECT value FROM meta WHERE name='title'").fetchone()[0],
        head=head,
        branch=branch,
        scenes=scenes,
        chapters=chapters,
        pending=unresolved,
        choices=choices or [],
        delta=delta,
        checks=checks or [],
        fields=sheet["fields"],
        companions=companions,
        memory=memory,
        setting=setting,
    )


def apply_costs(fields, proposal, facts):
    """Apply bounded numeric changes only to existing public card values."""
    entries = {f["key"]: f for f in fields}
    changes, seen = [], set()
    require(isinstance(proposal, list) and len(proposal) <= 20, "无效的状态变更")
    for row in proposal:
        key, delta = row["key"], row["delta"]
        require(
            key in entries and key not in seen and type(delta) is int,
            "无效的角色卡字段或差值",
        )
        seen.add(key)
        value = entries[key]["value"]
        if (
            isinstance(value, dict)
            and type(value.get("current")) is int
            and type(value.get("max")) is int
        ):
            current = value["current"] + delta
            require(0 <= current <= value["max"], "资源变化超出角色卡范围")
            value = dict(value, current=current)
        else:
            require(type(value) is int and value + delta >= 0, "数量或属性变化超出范围")
            value += delta
        changes.append(dict(facts[key], value=value))
        changes[-1].pop("source", None)
    return changes


def command(root, req):
    op = req["op"]
    if op == "create":
        seed = req.get("seed") or json.loads(
            Path(__file__).with_name("opening.json").read_text(encoding="utf-8")
        )
        return run(root, dict(seed, op="init", session=True, title=req["title"]))
    with closing(connect(root)) as db:
        db.execute("BEGIN" if op == "view" else "BEGIN IMMEDIATE")
        active = db.execute("SELECT value FROM meta WHERE name='active'").fetchone()
        branch = active[0] if active else "main"
        state = view(root, db, branch)
        if op == "view":
            return state
        require(
            req["branch"] == branch and req["head"] == state["head"],
            "现场已变化，请刷新后再试",
        )
        common = dict(expected=state["head"], request=req["id"])
        if op == "act":
            require(not state["pending"], "请先完成已保存的行动")
            intent = req["intent"].strip()
            require(0 < len(intent) <= 4000, "请输入 1 至 4000 字的行动")
            args = dict(op="act", intent=intent, **common)
            new_volume = req.get("newVolume")
            if new_volume:
                require(
                    isinstance(new_volume, str) and 0 < len(new_volume.strip()) <= 120,
                    "新卷名无效",
                )
                require(
                    new_volume not in {p["volume"] for p in state["scenes"]},
                    "新卷名与既有卷重复",
                )
                args["facts"] = [
                    dict(key="desk.newVolume", value=new_volume, audience=["player"])
                ]
            if req.get("roll"):
                roll = req["roll"]
                args["roll"] = dict(
                    key=intent,
                    stakes=roll["stakes"],
                    rank=roll["rank"],
                    dc=roll["dc"],
                    modifier=roll.get("modifier", 0),
                )
            action = change(root, db, branch, args)
            db.commit()
            return action
        elif op == "record":
            pending = state["pending"]
            require(pending and not pending.get("private"), "没有待完成的公开行动")
            result = req["result"]
            facts = snapshot(db, state["head"])[0]
            changes = apply_costs(state["fields"], result["changes"], facts)
            checks = result.get("checks", [])
            if checks:
                changes.append(
                    dict(key="desk.checks", value=checks, audience=["player"])
                )
            for note in result.get("memories", []):
                require(
                    isinstance(note, str) and 0 < len(note) <= 500, "无效的公开记忆"
                )
                changes.append(
                    dict(key="memory." + uuid4().hex, value=note, audience=["player"])
                )
            updates = result.get("cardUpdates", [])
            if updates:
                index = facts.get("sheet.player")
                require(
                    index is None or allowed(index, "player"), "无法改写隐藏的角色卡"
                )
                rows = (
                    list(index["value"])
                    if index and isinstance(index["value"], list)
                    else [
                        {k: f[k] for k in ("key", "group", "label")}
                        for f in state["fields"]
                    ]
                )
                seen = {f["key"] for f in changes}
                for update in updates:
                    group, label, value = (
                        update[k] for k in ("group", "label", "value")
                    )
                    require(
                        all(
                            isinstance(v, str) and 0 < len(v.strip()) <= 80
                            for v in (group, label)
                        ),
                        "无效的角色卡标签",
                    )
                    require(
                        type(value) is int
                        and value >= 0
                        or isinstance(value, str)
                        and 0 < len(value) <= 500,
                        "无效的角色卡值",
                    )
                    row = next(
                        (
                            r
                            for r in rows
                            if r["group"] == group and r["label"] == label
                        ),
                        None,
                    )
                    if row is None:
                        row = {
                            "key": "card." + uuid4().hex,
                            "group": group,
                            "label": label,
                        }
                        rows.append(row)
                    old = facts.get(row["key"])
                    require(
                        not old
                        or allowed(old, "player")
                        and isinstance(old["value"], str),
                        "既有数值请用差值结算",
                    )
                    require(row["key"] not in seen, "同一项状态不能重复结算")
                    seen.add(row["key"])
                    change_fact = dict(
                        old or {"key": row["key"], "audience": ["player"]}, value=value
                    )
                    change_fact.pop("source", None)
                    changes.append(change_fact)
                if not index or rows != index["value"]:
                    changes.append(
                        dict(
                            key="sheet.player",
                            value=rows,
                            audience=index["audience"] if index else ["player"],
                        )
                    )
            change(
                root,
                db,
                branch,
                dict(
                    op="record",
                    action=pending["action"],
                    text=result["scene"],
                    choices=result["choices"],
                    facts=changes,
                    **(
                        {"volume": pending["newVolume"]}
                        if pending.get("newVolume")
                        else {}
                    ),
                    **common,
                ),
            )
        elif op == "publish":
            change(
                root,
                db,
                branch,
                dict(
                    op="publish",
                    volume=req["volume"],
                    chapter=req["chapter"],
                    text=req["text"],
                    sources=req["sources"],
                    **common,
                ),
            )
        else:
            raise ValueError("未知操作")
        db.commit()
        return {"ok": True}


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    try:
        print(
            json.dumps(
                command(Path(sys.argv[1]).resolve(), json.load(sys.stdin)),
                ensure_ascii=False,
            )
        )
    except (ValueError, KeyError, OSError, TypeError, RuntimeError) as error:
        sys.exit(str(error))
