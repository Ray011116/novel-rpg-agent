"""Create a disposable playable work using the standalone Skill's public operations."""
import argparse
import sys
from pathlib import Path
from uuid import uuid4


def create(root, skill):
    sys.path.insert(0, str(skill / "novel-rpg/scripts"))
    from story import run

    def call(op, **kwargs):
        return run(root, dict(op=op, **kwargs))

    def write(op, **kwargs):
        return call(op, expected=call("resume")["head"], request=uuid4().hex, **kwargs)

    choices = ["问阿遥还记不记得当时的话", "先去找站长"]
    line = "等末班车回来，我就还你钥匙。"
    call("init", title="末班车的钥匙", session=True, choices=choices,
         opening=dict(volume="第一卷", chapter="交班", text="夜班交接。"),
         facts=[dict(key="character:" + name, value=name + "在车站工作。", audience=["player", name])
                for name in ["阿遥", "站长"]])
    call("fork", name="相约之前")
    action = write("act", intent="我等站长离开才开口。")
    write("record", action=action["head"], choices=choices, volume="第一卷", chapter="末班车",
          text="请在黄线外等候。站长独自默念：仓底压着红封。等他走远，我只对阿遥说：“" + line + "”",
          facts=[
              dict(key="promise.key", value="玩家答应把钥匙还给阿遥，她亲耳听见", audience=["player", "阿遥"],
                   recall=dict(people=["阿遥"], places=["车站"], promise="open", quote=line)),
              dict(key="station.notice", value="站台广播提醒候车", audience=["*"],
                   recall=dict(places=["车站"], quote="请在黄线外等候。")),
              dict(key="station.private", value="站长记得信的位置", audience=["站长"],
                   recall=dict(places=["车站"], quote="仓底压着红封。")),
              dict(key="legacy.ticket", value="阿遥收下了旧车票", tags=["车站"], audience=["player","阿遥"]),
              dict(key="memo.private", value="私人收藏标记松石", audience=["player"]),
              dict(key="guess.private", value="玩家猜测标记玄铁", audience=["player"]),
          ])
    for n in range(2, 9):
        action = write("act", intent="继续旅程")
        write("record", action=action["head"], volume="第" + "一二三四五六七八"[n-1] + "卷",
              chapter="重逢" if n == 8 else "过站", choices=choices,
              text="重逢时我站在候车厅。" if n == 8 else "列车停了一站。",
              facts=[dict(key=f"log.{n}.{i}", value="一次工作交接", audience=["*"]) for i in range(10)])
    write("note", facts=[dict(key="scene.location", value="车站", audience=["*"])])
    call("fork", name="站长视角")
    print(root)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--skill", type=Path, default=Path(__file__).resolve().parents[1] / "vendor/novel-rpg-skill")
    args = parser.parse_args()
    create(args.directory.resolve(), args.skill.resolve())
