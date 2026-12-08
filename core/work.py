"""Desktop commands over the pinned NovelRPG engine. Only player-visible data leaves this process."""
import json
import sys
from contextlib import closing
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[1] / "vendor/novel-rpg-skill/novel-rpg/scripts"
sys.path.insert(0, str(ENGINE))
from engine import allowed, branch_info, change, checked_page, connect, require, snapshot
from story import character_sheet, run


def view(root, db, branch):
    head = branch_info(db, branch)["head"]
    facts, pages, actions, pending = snapshot(db, head)
    scenes, chapters = [], []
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
        if action and not action.get("private") and not action.get("roll", {}).get("hidden"):
            entry["intent"] = action["intent"]
            entry["roll"] = action.get("result")
        scenes.append(entry)
    unresolved = None
    if pending:
        action = actions[pending]
        if action.get("private") or action.get("roll", {}).get("hidden"):
            unresolved = {"private": True}
        else:
            unresolved = {"action": pending, "intent": action["intent"], "roll": action.get("result")}
    menu = facts.get("ui.choice", {})
    choices = menu.get("value") if menu and allowed(menu, "player") and not pending else []
    return dict(title=db.execute("SELECT value FROM meta WHERE name='title'").fetchone()[0],
                head=head, branch=branch, scenes=scenes, chapters=chapters, pending=unresolved,
                choices=choices or [], fields=character_sheet(db, head, "player")["fields"])


def apply_costs(fields, proposal, facts):
    """Apply bounded numeric changes only to existing public card values."""
    entries = {f["key"]: f for f in fields}
    changes, seen = [], set()
    require(isinstance(proposal, list) and len(proposal) <= 20, "无效的状态变更")
    for row in proposal:
        key, delta = row["key"], row["delta"]
        require(key in entries and key not in seen and type(delta) is int, "无效的角色卡字段或差值")
        seen.add(key)
        value = entries[key]["value"]
        if isinstance(value, dict) and type(value.get("current")) is int and type(value.get("max")) is int:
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
        seed = json.loads(Path(__file__).with_name("opening.json").read_text(encoding="utf-8"))
        return run(root, dict(seed, op="init", session=True, title=req["title"]))
    with closing(connect(root)) as db:
        db.execute("BEGIN" if op == "view" else "BEGIN IMMEDIATE")
        active = db.execute("SELECT value FROM meta WHERE name='active'").fetchone()
        branch = active[0] if active else "main"
        state = view(root, db, branch)
        if op == "view":
            return state
        require(req["branch"] == branch and req["head"] == state["head"], "现场已变化，请刷新后再试")
        common = dict(expected=state["head"], request=req["id"])
        if op == "act":
            require(not state["pending"], "请先完成已保存的行动")
            intent = req["intent"].strip()
            require(0 < len(intent) <= 4000, "请输入 1 至 4000 字的行动")
            args = dict(op="act", intent=intent, **common)
            if req.get("roll"):
                roll = req["roll"]
                args["roll"] = dict(key=intent, stakes=roll["stakes"], rank=roll["rank"], dc=roll["dc"], modifier=0)
            action = change(root, db, branch, args)
            db.commit()
            return action
        elif op == "record":
            pending = state["pending"]
            require(pending and not pending.get("private"), "没有待完成的公开行动")
            result = req["result"]
            facts = snapshot(db, state["head"])[0]
            changes = apply_costs(state["fields"], result["changes"], facts)
            change(root, db, branch, dict(op="record", action=pending["action"], text=result["scene"],
                                         choices=result["choices"], facts=changes, **common))
        elif op == "publish":
            change(root, db, branch, dict(op="publish", volume=req["volume"], chapter=req["chapter"],
                                         text=req["text"], sources=req["sources"], **common))
        else:
            raise ValueError("未知操作")
        db.commit()
        return {"ok": True}


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    try:
        print(json.dumps(command(Path(sys.argv[1]).resolve(), json.load(sys.stdin)), ensure_ascii=False))
    except (ValueError, KeyError, OSError, TypeError, RuntimeError) as error:
        sys.exit(str(error))
