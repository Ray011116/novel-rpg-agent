"""Desktop commands over the pinned NovelRPG engine. Keep privileged queries separate from the player projection."""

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
    resolve_roll,
    snapshot,
    trail,
)
from story import MIN_VOLUME_CHARS, body_characters, require_complete_volume, character_sheet, packet, personal_note, recall, run


def view(root, db, branch, for_host=False):
    head = branch_info(db, branch)["head"]
    facts, pages, actions, pending = snapshot(db, head)
    scenes, chapters = [], []
    by_source = {}
    scene_events = {}
    for _, event in trail(db, head):
        if "page" in event and event["kind"] not in ("polish", "adopt"):
            scene_events[event["page"]["slot"]] = event
    for fact in facts.values():
        if not personal_note(fact):
            by_source.setdefault(fact["source"], []).append(fact)
    recent_slots = set()
    for slot, page in reversed(pages.items()):
        action_id = page.get("action")
        if page.get("source_type") == "edition":
            continue
        if actions.get(action_id, {}).get("private") and facts.get(
            "desk.scene." + str(action_id), {}
        ).get("source") != page["source"]:
            continue
        recent_slots.add(slot)
        if len(recent_slots) == 4:
            break
    last_action = None
    for page in pages.values():
        # Old saves refer to manuscript files. Only read paths within this work.
        path = (root / page["file"]).resolve()
        require(root in path.parents, "存档引用了作品目录外的文件")
        action = actions.get(page.get("action"), {})
        published = facts.get("desk.scene." + str(page.get("action")), {})
        if action.get("private") and published.get("source") != page["source"]:
            continue
        entry = {k: page[k] for k in ("slot", "source", "volume", "chapter")}
        # A mixed Skill scene may describe conversations outside the player's hearing.
        # Use the original scene's witness declarations even after prose revisions.
        # Corrections can replace a slot with a different action; retain that
        # record's declarations across later prose-only revisions.
        origin_event = scene_events[page["slot"]]
        original = origin_event.get("facts", [])
        scoped = [f for f in original if "recall" in f and not personal_note(f)]
        trusted = (origin_event["page"]["hash"] == page["hash"]
                   and all(allowed(f, "player") for f in scoped)
                   and any(f["key"] == "desk.narration" and allowed(f, "player") for f in original))
        accessible = [f for f in scoped if allowed(f, "player")]
        summaries = [f["value"] for f in by_source.get(page["source"], [])
                     if allowed(f, "player") and isinstance(f["value"], str)
                     and not f["key"].startswith(("desk.", "ui.", "plan."))]
        if for_host and page["slot"] not in recent_slots:
            entry["text"] = ""
        elif scoped and not trusted:
            entry["text"] = "\n".join(f["recall"].get("quote") or f["value"] for f in accessible)
        elif trusted or not for_host:
            entry["text"] = checked_page(root, db, page)
        else:
            entry["text"] = "\n".join(summaries)
        if for_host and page.get("source_type") != "edition":
            progress = next((f["value"] for f in original if f["key"] == "pace.beat"
                             and allowed(f, "player") and not personal_note(f)), None)
            if (origin_event["page"]["hash"] == page["hash"] and isinstance(progress, dict)
                    and all(isinstance(progress.get(k), str) and 0 < len(progress[k]) <= limit
                            for k, limit in (("focus", 80), ("outcome", 500)))):
                entry["beat"] = {key: progress[key] for key in ("focus", "outcome")}
            elif trusted:
                place = next((f["value"] for f in original if f["key"] == "scene.location" and allowed(f, "player")), None)
                if place and summaries:
                    entry["beat"] = {"focus": place, "outcome": summaries[-1][:240]}
        if page["slot"] in recent_slots:
            entry["context"] = entry["text"] if trusted or scoped else "\n".join(summaries)
        if not for_host:
            entry["bodyCharacters"] = body_characters(entry["text"])
        entry["citations"] = next((f["value"] for f in original
                                   if f["key"] == "desk.citations" and allowed(f, "player")), [])
        if page.get("source_type") == "edition":
            entry["sources"] = page.get("sources", [])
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
        if actor and actor not in ("gm", "player", "*") and actor not in companions:
            card = character_sheet(db, head, actor)["fields"]
            if card:
                companions[actor] = card
    memory = [
        {"key": f["key"], "value": f["value"], "pinned": bool(f.get("pinned"))}
        for f in visible
        if not personal_note(f) and f["key"] not in card_keys and f["key"] not in ("pace.beat", "book.volumeLength")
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
        volumeMinimum=MIN_VOLUME_CHARS,
        setting=setting,
    )


def volume_journey(scenes, volume):
    """Describe this branch's played volume, including older scenes from before beat tracking."""
    route = []
    played = [scene for scene in scenes if scene["volume"] == volume]
    for number, scene in enumerate(played, 1):
        beat = scene.get("beat")
        if not beat:
            continue
        if not route or route[-1]["focus"] != beat["focus"] or route[-1]["last"] != number - 1:
            route.append({"focus": beat["focus"], "first": number})
        route[-1].update(last=number, outcome=beat["outcome"])
    return {"scenesPlayed": len(played), "stages": route[-12:],
            "recentActions": [p["intent"][:240] for p in played[-10:] if p.get("intent")]}


def backstage(db, state):
    facts, _, actions, pending = snapshot(db, state["head"])
    require(pending, "本幕没有待结算行动")
    action = actions[pending]
    action_facts = {f["key"]: f["value"] for f in action["facts"]}
    volume = action_facts.get("desk.newVolume") or (
        state["scenes"][-1]["volume"] if state["scenes"] else "第一卷"
    )
    volumes = list(dict.fromkeys(p["volume"] for p in state["scenes"]))
    ordinal = volumes.index(volume) + 1 if volume in volumes else len(volumes) + 1
    volume_key = f"plan.volume.{ordinal:02}"
    cache = facts.get("desk.direction", {})
    secrets = [
        f
        for f in facts.values()
        if not personal_note(f) and not allowed(f, "player")
        and f["value"] is not None
        and not f["key"].startswith(("desk.", "plan."))
    ]
    plans = {
        k: f["value"]
        for k, f in facts.items()
        if k.startswith("plan.") and not personal_note(f) and f["value"] is not None
    }
    performer = action_facts.get("desk.performer")
    def memories(viewer):
        people = [name for name in state["companions"] if name in action["intent"]]
        if performer and performer not in people:
            people.append(performer)
        places = [f["value"] for f in facts.values()
                  if f["key"] in ("scene.location", "scene.place", "location")
                  and allowed(f, viewer) and isinstance(f["value"], str)]
        return recall(db, state["head"], viewer, action["intent"], people,
                      places, facts=facts)

    player_memories = memories("player")
    role = None
    if performer in state["companions"] and performer not in ("gm", "player", "*"):
        observations = packet(
            None, db, state["head"], {"viewer": performer, "limit": 36}
        )["facts"]
        role = {
            "name": performer,
            "now": [f["value"] for f in action["facts"]
                    if f["key"].startswith("witness.") and allowed(f, performer)],
            "observations": [
                f["value"] for f in observations if not personal_note(f) and not f["key"].startswith("desk.")
            ],
            "recollections": [{k: m[k] for k in ("summary", "quote") if k in m}
                              for m in memories(performer)],
        }
    recent_secrets = {f["key"] for f in secrets[-80:]}
    memory = state["memory"]
    recent_keys = {m["key"] for m in memory[-48:]}
    known = [
        {k: facts[m["key"]][k] for k in ("key", "value", "audience")}
        for m in memory
        if m["pinned"] or m["key"] in recent_keys
    ]
    return dict(
        action=pending,
        intent=action["intent"],
        roll=action.get("result"),
        spec=action.get("roll"),
        priorBackgroundRoll=facts.get("backstage.roll." + pending, {}).get("value"),
        volume=volume,
        volumeKey=volume_key,
        unitsKey=f"plan.units.{ordinal:02}",
        journey=volume_journey(state["scenes"], volume),
        volumeMinimum=state["volumeMinimum"],
        plans=plans,
        role=role,
        recollections=[dict(m, audience=facts[m["key"]]["audience"]) for m in memories("gm")],
        playerMemories=player_memories,
        known=known,
        secrets=[
            {k: f[k] for k in ("key", "audience", "value")}
            for f in secrets
            if f.get("pinned") or f["key"] in recent_secrets
        ],
        cached=cache.get("value")
        if cache.get("source") == state["head"]
        and cache.get("value", {}).get("action") == pending
        else None,
    )


def save_direction(root, db, branch, state, req, common):
    gm = backstage(db, state)
    require(not gm["cached"], "本幕已完成幕后筹备")
    proposal = req["proposal"]
    facts = []
    for field, key in (("series", "plan.series"), ("volumePlan", gm["volumeKey"]), ("unitPlan", gm["unitsKey"])):
        if key not in gm["plans"]:
            value = proposal.get(field)
            require(
                isinstance(value, str) and value.strip() and (field == "unitPlan" or len(value) <= 10000),
                "缺少完整的全书纲或卷纲",
            )
            facts.append(dict(key=key, value=value, audience=[], pinned=True))
    revision = proposal.get("seriesRevision")
    if revision and "plan.series" in gm["plans"] and gm["volumeKey"] not in gm["plans"]:
        require(
            isinstance(revision, str) and 0 < len(revision.strip()) <= 10000,
            "无效的卷末总纲调整",
        )
        facts.append(dict(key="plan.series", value=revision, audience=[], pinned=True))
    for note in proposal.get("notes") or []:
        audience, value = note["knownBy"], note["text"]
        require(
            isinstance(audience, list)
            and all(
                isinstance(a, str)
                and 0 < len(a.strip()) <= 100
                and a == a.strip()
                and a not in ("player", "*", "gm")
                for a in audience
            ),
            "无效的角色知识范围",
        )
        require(
            isinstance(value, str) and 0 < len(value.strip()) <= 1000, "无效的幕后笔记"
        )
        facts.append(
            dict(key="backstage." + uuid4().hex, value=value, audience=audience)
        )
    cue = proposal["cue"]
    require(isinstance(cue, str) and 0 < len(cue.strip()) <= 3500, "无效的公开线索")
    discoveries = proposal.get("discoveries") or []
    require(
        isinstance(discoveries, list)
        and len(discoveries) <= 6
        and all(isinstance(x, str) and 0 < len(x.strip()) <= 500 for x in discoveries),
        "无效的揭晓记录",
    )
    direction = dict(action=gm["action"], cue=cue, discoveries=discoveries,
                     references=gm["playerMemories"])
    if discoveries:
        direction["cue"] += "\n此幕亲历的新发现：" + "；".join(discoveries)
    check = proposal.get("hiddenCheck")
    if check and not gm["roll"] and not gm["priorBackgroundRoll"]:
        spec = {k: check[k] for k in ("rank", "modifier", "dc", "stakes")}
        spec.update(key="desk.background", hidden=True)
        require(
            isinstance(spec["stakes"], str)
            and spec["stakes"].strip()
            and spec["dc"] in (8, 12, 16, 20),
            "无效的暗骰",
        )
        for key in ("successCue", "failureCue"):
            require(
                isinstance(check[key], str) and 0 < len(check[key].strip()) <= 1200,
                "无效的暗骰后果",
            )
        result = resolve_roll(db, gm["action"], spec, False)
        direction["cue"] += (
            "\n"
            + check["successCue" if result["outcome"] == "success" else "failureCue"]
        )
        facts.append(
            dict(
                key="backstage.roll." + gm["action"],
                value=dict(spec=spec, result=result),
                audience=[],
            )
        )
    # Block accidental verbatim disclosure of a private fact. Intentional
    # discoveries are committed to player knowledge only with the public scene.
    public_text = json.dumps(
        [
            state["setting"],
            state["memory"],
            state["fields"],
            [s.get("context", "") for s in state["scenes"]],
            discoveries,
        ],
        ensure_ascii=False,
    )
    private_values = (
        [f["value"] for f in gm["secrets"]]
        + list(gm["plans"].values())
        + [f["value"] for f in facts]
    )
    for f in snapshot(db, state["head"])[0].values():
        quote = f.get("recall", {}).get("quote")
        if quote and not allowed(f, "player") and quote in direction["cue"]:
            raise ValueError("公开线索含未向玩家披露的私下原话")
    for value in private_values:
        if (
            isinstance(value, str)
            and len(value.strip()) >= 6
            and value in direction["cue"]
        ):
            require(value in public_text, "公开线索含未揭晓的幕后原文")
    facts.append(dict(key="desk.direction", value=direction, audience=[]))
    change(root, db, branch, dict(op="note", facts=facts, **common))
    db.commit()
    return {"cue": direction["cue"], "head": branch_info(db, branch)["head"],
            "references": direction["references"], "discoveries": discoveries}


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


def usage_totals(db):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='desktop_usage'").fetchone():
        return []
    return [dict(row) for row in db.execute("""
        SELECT volume, COUNT(*) AS calls,
               SUM(input) AS input, COUNT(input) AS input_known,
               SUM(output) AS output, COUNT(output) AS output_known,
               SUM(cached) AS cached, COUNT(cached) AS cached_known
        FROM desktop_usage GROUP BY volume ORDER BY MIN(rowid)
    """)]


def command(root, req):
    op = req["op"]
    if op == "create":
        seed = req.get("seed") or json.loads(
            Path(__file__).with_name("opening.json").read_text(encoding="utf-8")
        )
        return run(root, dict(seed, facts=[*seed.get("facts", []),
                            dict(key="desk.narration", value=True, audience=["player"])],
                            op="init", session=True, title=req["title"]))
    with closing(connect(root)) as db:
        db.execute("BEGIN" if op in ("view", "backstage", "export") else "BEGIN IMMEDIATE")
        if op == "usage-add":
            db.execute("""CREATE TABLE IF NOT EXISTS desktop_usage(
                id TEXT PRIMARY KEY, volume TEXT NOT NULL, input INTEGER, output INTEGER, cached INTEGER)""")
            for item in req["receipts"]:
                counts = [item[k] for k in ("input", "output", "cached")]
                require(all(v is None or type(v) is int and v >= 0 for v in counts), "无效的 token 计数")
                db.execute("INSERT INTO desktop_usage VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
                           (item["id"], req["volume"], *counts))
            db.commit()
            return {"ok": True}
        active = db.execute("SELECT value FROM meta WHERE name='active'").fetchone()
        branch = active[0] if active else "main"
        state = view(root, db, branch, for_host=op not in ("view", "export"))
        if op == "export":
            volume = req["volume"]
            chapters = [p for p in state["chapters"] if p["volume"] == volume]
            require(chapters, "本卷还没有定稿章节")
            preview = req.get("preview") is True
            if not preview:
                require_complete_volume(volume, sum(p["bodyCharacters"] for p in chapters))
            title = "# " + volume + (" · 试读稿" if preview else "")
            sections = ["## " + p["chapter"] + "\n\n" + p["text"] for p in chapters]
            return {"text": "\n\n".join([title, *sections]) + "\n"}
        if op == "view":
            state["usage"] = usage_totals(db)
            return state
        require(
            req["branch"] == branch and req["head"] == state["head"],
            "现场已变化，请刷新后再试",
        )
        if op == "backstage":
            return backstage(db, state)
        common = dict(expected=state["head"], request=req["id"])
        if op == "direction":
            return save_direction(root, db, branch, state, req, common)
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
            if req.get("performer"):
                require(req["performer"] in state["companions"], "请选择已知角色")
                args.setdefault("facts", []).append(
                    dict(key="desk.performer", value=req["performer"], audience=[])
                )
                witnessed = req.get("witnessed")
                if witnessed:
                    require(
                        isinstance(witnessed, str)
                        and 0 < len(witnessed.strip()) <= 600,
                        "配角所见最多 600 字",
                    )
                    args["facts"].append(
                        dict(
                            key="witness." + uuid4().hex,
                            value=witnessed.strip(),
                            audience=["player", req["performer"]],
                        )
                    )
            if req.get("roll"):
                roll = req["roll"]
                args["roll"] = dict(
                    key=intent[:200],
                    hidden=roll.get("hidden") is True,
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
            require(pending, "没有待完成的行动")
            private = pending.get("private")
            if private:
                gm = backstage(db, state)
                require(gm["cached"], "幕后行动尚未完成筹备")
                pending = {"action": gm["action"], "newVolume": gm["volume"]}
            result = req["result"]
            facts = snapshot(db, state["head"])[0]
            changes = apply_costs(state["fields"], result["changes"], facts)
            changes.append(dict(key="desk.narration", value=True, audience=["player"]))
            beat = result.get("beat")
            if beat:
                require(isinstance(beat, dict)
                        and isinstance(beat.get("focus"), str) and 0 < len(beat["focus"].strip()) <= 80
                        and isinstance(beat.get("outcome"), str) and 0 < len(beat["outcome"].strip()) <= 500
                        and beat["outcome"] in result["scene"], "本幕进展应引用公开实录里的结果")
                changes.append(dict(key="pace.beat", value=dict(volume=pending.get("newVolume") or (state["scenes"][-1]["volume"] if state["scenes"] else "第一卷"),
                                               focus=beat["focus"].strip(), outcome=beat["outcome"].strip()),
                                    audience=["player"]))
            if result.get("location"):
                changes.append(dict(key="scene.location", value=result["location"], audience=["player"]))
            if private:
                changes.append(
                    dict(key="desk.scene." + pending["action"], value=True, audience=[])
                )
            for name in result.get("contacts", []):
                key = "character:" + name
                if key not in facts:
                    changes.append(dict(key=key, value=name, audience=["player", name]))
            checks = result.get("checks", [])
            if checks:
                changes.append(
                    dict(key="desk.checks", value=checks, audience=["player"])
                )
            cached = facts.get("desk.direction", {})
            if cached.get("source") == state["head"] and cached["value"].get("action") == pending["action"]:
                references = cached["value"].get("references", [])
                cited = [m for m in references
                         if m["key"] in result.get("cited", [])
                         or (m.get("quote") and m["quote"] in result["scene"])]
                if cited:
                    changes.append(dict(key="desk.citations", value=cited, audience=["player"]))
                for ref in references:
                    key = ref["key"]
                    original = facts[key]
                    meta = original.get("recall", {})
                    if key in result.get("settled", []) and meta.get("promise") == "open":
                        details = {k: v for k, v in meta.items() if k != "quote"}
                        changes.append(dict(key=key, audience=original["audience"], tags=original.get("tags", []),
                                            value="已兑现：" + original["value"], recall=dict(details, promise="fulfilled")))
            for item in result.get("recollections", []):
                heard = item["heardBy"]
                require(isinstance(heard, list) and all(isinstance(a, str) and a.strip()
                        and a not in ("gm", "*") for a in heard), "原话需要明确听众")
                changes.append(dict(key="memory." + uuid4().hex, value=item["summary"],
                                    audience=list(dict.fromkeys(["player", *heard])),
                                    recall={k: item[k] for k in ("quote", "places", "people", "promise") if k in item}))
            discoveries = (
                cached["value"].get("discoveries", [])
                if cached.get("source") == state["head"]
                and cached["value"].get("action") == pending["action"]
                else []
            )
            shown = {r["index"] for r in result.get("reveals", [])
                     if isinstance(r, dict) and type(r.get("index")) is int
                     and isinstance(r.get("excerpt"), str) and r["excerpt"].strip()
                     and r["excerpt"] in result["scene"]}
            visible_discoveries = [d for i, d in enumerate(discoveries, 1)
                                   if i in shown or d in result["scene"]]
            unseen = set(discoveries) - set(visible_discoveries)
            memories = [m for m in result.get("memories", []) if m not in unseen]
            for note in dict.fromkeys([*memories, *visible_discoveries]):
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
                    **({"chapter": result["chapter"]} if result.get("chapter") else {}),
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
