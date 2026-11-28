"""產生 App Inventor 2 專案檔 app-inventor/PourOverScale.aia。

.aia 是 zip，內含畫面設定（Screen1.scm，JSON）和積木（Screen1.bky，Blockly XML）。
用這支程式產生，避免手刻 XML 出錯：

    python3 tools/build_aia.py

再到 https://ai2.appinventor.mit.edu/ 「專案 → 匯入專案 (.aia)」打開。
匯入後可以直接在網頁上拖拉修改；改完記得匯出回 app-inventor/ 覆蓋。
"""

import json
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

APP = "PourOverScale"
USER = "ai_wifi_pour_over_scale"
OUT = Path(__file__).resolve().parent.parent / "app-inventor" / f"{APP}.aia"

DARK = "&HFF2B1D14"
ACCENT = "&HFFA3561A"
LIGHT = "&HFFF7F1E8"
WHITE = "&HFFFFFFFF"
RED = "&HFFB3261E"

# ---------------------------------------------------------------- 畫面（.scm）

_uuid = [1000]


def comp(ctype, name, version, **props):
    _uuid[0] += 1
    c = {"$Name": name, "$Type": ctype, "$Version": str(version), "Uuid": str(_uuid[0])}
    children = props.pop("children", None)
    c.update({k: str(v) for k, v in props.items()})
    if children is not None:
        c["$Components"] = children
    return c


def label(name, text, **p):
    return comp("Label", name, 5, Text=text, **p)


def button(name, text, **p):
    return comp("Button", name, 7, Text=text, **p)


def hbox(name, children, **p):
    return comp("HorizontalArrangement", name, 4, Width="-2", children=children, **p)


def vbox(name, children, **p):
    return comp("VerticalArrangement", name, 4, Width="-2", children=children, **p)


screen = {
    "$Name": "Screen1", "$Type": "Form", "$Version": "27", "Uuid": "0",
    "AppName": APP, "Title": "Wi-Fi 手沖咖啡秤", "Sizing": "Responsive",
    "BackgroundColor": LIGHT, "Scrollable": "True", "Theme": "AppTheme.Light.DarkActionBar",
    "PrimaryColor": DARK, "AccentColor": ACCENT, "ShowListsAsJson": "True",
    "$Components": [
        hbox("arrConn", [
            comp("TextBox", "txtHost", 6, Hint="Arduino IP，例如 192.168.1.50", Width="-1050"),
            label("lblConn", "未連線", FontBold="True"),
        ]),
        vbox("arrRecipe", [
            label("lblRecipeTitle", "配方設定", FontSize="20", FontBold="True"),
            label("lblRecipeHint", "輸入每段注水克數與等待秒數。點清單中的段落可刪除。"),
            hbox("arrInput", [
                comp("TextBox", "txtGrams", 6, Hint="克數", NumbersOnly="True", Width="-1025"),
                comp("TextBox", "txtWait", 6, Hint="等待秒數", NumbersOnly="True", Width="-1025"),
                button("btnAdd", "新增段落"),
            ]),
            comp("ListView", "lstSteps", 6, Height="-1030", Width="-2", BackgroundColor=WHITE,
                 TextColor=DARK),
            hbox("arrRecipeButtons", [
                button("btnPreset", "載入範例"),
                button("btnTare", "歸零"),
            ]),
            label("lblWeightSmall", "目前重量：-- g"),
            label("lblError", "", TextColor=RED, Visible="False"),
            button("btnStart", "開始沖煮", Width="-2", BackgroundColor=ACCENT, TextColor=WHITE,
                   FontSize="18"),
        ]),
        vbox("arrBrew", [
            label("lblStep", "第 1 段 / 共 1 段", TextColor=ACCENT, FontBold="True"),
            label("lblInstruction", "注水", FontSize="26", FontBold="True"),
            label("lblWeight", "0.0", FontSize="56", FontBold="True"),
            label("lblTarget", "目標累積 -- g", FontSize="18"),
            label("lblRemaining", "還差 -- g", FontSize="18"),
            label("lblCountdown", "倒數 -- 秒", FontSize="18"),
            label("lblOver", "", TextColor=RED, FontBold="True", Visible="False"),
            button("btnStop", "結束並回到配方"),
        ], Visible="False"),
        comp("Web", "webWeight", 7, Timeout="1500"),
        comp("Web", "webTare", 7),
        comp("Clock", "clkPoll", 4, TimerInterval="250"),
        comp("Clock", "clkCountdown", 4, TimerInterval="1000", TimerEnabled="False"),
        comp("Notifier", "notifier", 6),
    ],
}

scm = "#|\n$JSON\n" + json.dumps(
    {"authURL": ["ai2.appinventor.mit.edu"], "YaVersion": "208", "Source": "Form", "Properties": screen},
    ensure_ascii=False,
) + "\n|#"

COMPONENT_TYPES = {}


def collect(c):
    COMPONENT_TYPES[c["$Name"]] = c["$Type"]
    for child in c.get("$Components", []):
        collect(child)


collect(screen)

# ---------------------------------------------------------------- 積木（.bky）


def b(btype, inner="", mutation=None):
    m = f"<mutation {mutation}></mutation>" if mutation is not None else ""
    return f'<block type="{btype}">{m}{inner}</block>'


def field(name, value):
    return f'<field name="{name}">{escape(str(value))}</field>'


def value(name, block):
    return f'<value name="{name}">{block}</value>'


def statement(name, blocks):
    return f'<statement name="{name}">{chain(blocks)}</statement>' if blocks else ""


def chain(blocks):
    """把多個敘述積木串成 next 鏈。"""
    if not blocks:
        return ""
    first, rest = blocks[0], blocks[1:]
    if not rest:
        return first
    assert first.endswith("</block>")
    return first[: -len("</block>")] + f"<next>{chain(rest)}</next></block>"


# 基本值
def txt(s): return b("text", field("TEXT", s))
def num(n): return b("math_number", field("NUM", n))
def true(): return b("logic_boolean", field("BOOL", "TRUE"))
def false(): return b("logic_boolean", field("BOOL", "FALSE"))


# 變數
def gget(name): return b("lexical_variable_get", field("VAR", f"global {name}"))
def gset(name, v): return b("lexical_variable_set", field("VAR", f"global {name}") + value("VALUE", v))
def pget(name): return b("lexical_variable_get", field("VAR", name))


def gdecl(name, v):
    return b("global_declaration", field("NAME", name) + value("VALUE", v))


# 元件
def _cm(name):
    return f'component_type="{COMPONENT_TYPES[name]}" is_generic="false" instance_name="{name}"'


def cget(name, prop):
    return b("component_set_get", field("COMPONENT_SELECTOR", name) + field("PROP", prop),
             f'{_cm(name)} set_or_get="get" property_name="{prop}"')


def cset(name, prop, v):
    return b("component_set_get", field("COMPONENT_SELECTOR", name) + field("PROP", prop) + value("VALUE", v),
             f'{_cm(name)} set_or_get="set" property_name="{prop}"')


def ccall(name, method, *args):
    inner = field("COMPONENT_SELECTOR", name) + "".join(value(f"ARG{i}", a) for i, a in enumerate(args))
    return b("component_method", inner, f'{_cm(name)} method_name="{method}"')


def event(name, ev, body):
    return b("component_event", field("COMPONENT_SELECTOR", name) + statement("DO", body),
             f'{_cm(name)} event_name="{ev}"')


# 程序
def proc(name, body):
    return b("procedures_defnoreturn", field("NAME", name) + statement("STACK", body), "")


def call(name):
    return b("procedures_callnoreturn", field("PROCNAME", name), f'name="{name}"')


# 運算
def join(*parts):
    return b("text_join", "".join(value(f"ADD{i}", p) for i, p in enumerate(parts)), f'items="{len(parts)}"')


def eq(a, c): return b("logic_compare", field("OP", "EQ") + value("A", a) + value("B", c))
def neq(a, c): return b("logic_compare", field("OP", "NEQ") + value("A", a) + value("B", c))
def cmp(op, a, c): return b("math_compare", field("OP", op) + value("A", a) + value("B", c))
def AND(a, c): return b("logic_operation", field("OP", "AND") + value("A", a) + value("B", c), 'items="2"')
def OR(a, c): return b("logic_operation", field("OP", "OR") + value("A", a) + value("B", c), 'items="2"')
def NOT(a): return b("logic_negate", value("BOOL", a))
def add(a, c): return b("math_add", value("NUM0", a) + value("NUM1", c), 'items="2"')
def sub(a, c): return b("math_subtract", value("A", a) + value("B", c))
def mx(a, c): return b("math_max", value("NUM0", a) + value("NUM1", c), 'items="2"')
def dec(a, places=1): return b("math_format_as_decimal", value("NUM", a) + value("PLACES", num(places)))
def isnum(a): return b("math_is_a_number", field("OP", "NUMBER") + value("NUM", a))


def lst(*items):
    return b("lists_create_with", "".join(value(f"ADD{i}", x) for i, x in enumerate(items)), f'items="{len(items)}"')


def lappend(lname, item):
    return b("lists_add_items", value("LIST", gget(lname)) + value("ITEM0", item), 'items="1"')


def lsel(lst_block, idx): return b("lists_select_item", value("LIST", lst_block) + value("NUM", idx))
def llen(lst_block): return b("lists_length", value("LIST", lst_block))
def lremove(lst_block, idx): return b("lists_remove_item", value("LIST", lst_block) + value("INDEX", idx))


def lookup(key, pairs, notfound):
    return b("lists_lookup_in_pairs", value("KEY", txt(key)) + value("LIST", pairs) + value("NOTFOUND", notfound))


def foreach(var, lst_block, body):
    return b("controls_forEach", field("VAR", var) + value("LIST", lst_block) + statement("DO", body))


def IF(cond, then, elifs=(), els=None):
    mut = []
    if elifs:
        mut.append(f'elseif="{len(elifs)}"')
    if els:
        mut.append('else="1"')
    inner = value("IF0", cond) + statement("DO0", then)
    for i, (c, body) in enumerate(elifs, start=1):
        inner += value(f"IF{i}", c) + statement(f"DO{i}", body)
    if els:
        inner += statement("ELSE", els)
    return b("controls_if", inner, " ".join(mut) if mut else None)


def state_is(s): return eq(gget("state"), txt(s))
def target(): return lsel(gget("targets"), gget("stepIndex"))
def now(): return ccall("clkPoll", "SystemTime")
def host_url(path): return join(txt("http://"), cget("txtHost", "Text"), txt(path))


def choose(message, title, yes, no):
    return ccall("notifier", "ShowChooseDialog", message, txt(title), txt(yes), txt(no), false())


# ---- 全域變數
globals_ = [
    gdecl("steps", lst()),
    gdecl("targets", lst()),
    gdecl("display", lst()),
    gdecl("state", txt("idle")),
    gdecl("prevState", txt("")),
    gdecl("stepIndex", num(1)),
    gdecl("weight", num(0)),
    gdecl("seq", num(0)),
    gdecl("lastSeq", num(-1)),
    gdecl("lastFreshMs", num(0)),
    gdecl("secondsLeft", num(0)),
    gdecl("sum", num(0)),
    gdecl("json", lst()),
]

# ---- 程序
procs = [
    proc("loadPreset", [
        gset("steps", lst(lst(num(40), num(30)), lst(num(80), num(20)), lst(num(80), num(0)))),
        call("refreshSteps"),
    ]),
    proc("refreshSteps", [
        gset("display", lst()),
        foreach("item", gget("steps"), [
            lappend("display", join(txt("注水 "), lsel(pget("item"), num(1)), txt(" g，等待 "),
                                    lsel(pget("item"), num(2)), txt(" 秒"))),
        ]),
        cset("lstSteps", "Elements", gget("display")),
        cset("btnStart", "Enabled", cmp("GT", llen(gget("steps")), num(0))),
        IF(cmp("EQ", llen(gget("steps")), num(0)),
           [cset("lblError", "Text", txt("至少需要一段。")), cset("lblError", "Visible", true())],
           els=[cset("lblError", "Visible", false())]),
    ]),
    proc("goRecipe", [
        gset("state", txt("idle")),
        cset("clkCountdown", "TimerEnabled", false()),
        cset("arrBrew", "Visible", false()),
        cset("arrRecipe", "Visible", true()),
    ]),
    proc("reachTarget", [
        IF(cmp("EQ", gget("stepIndex"), llen(gget("targets"))),
           [gset("state", txt("done"))],
           els=[
               gset("state", txt("waiting")),
               gset("secondsLeft", lsel(lsel(gget("steps"), gget("stepIndex")), num(2))),
               cset("clkCountdown", "TimerEnabled", true()),
           ]),
        call("render"),
    ]),
    proc("render", [
        cset("lblWeightSmall", "Text", join(txt("目前重量："), dec(gget("weight")), txt(" g"))),
        IF(NOT(state_is("idle")), [
            cset("lblStep", "Text", join(txt("第 "), gget("stepIndex"), txt(" 段 / 共 "),
                                         llen(gget("targets")), txt(" 段"))),
            cset("lblWeight", "Text", dec(gget("weight"))),
            cset("lblTarget", "Text", join(txt("目標累積 "), target(), txt(" g"))),
            cset("lblRemaining", "Text", join(txt("還差 "), dec(mx(num(0), sub(target(), gget("weight")))), txt(" g"))),
            IF(state_is("waiting"),
               [cset("lblCountdown", "Text", join(txt("倒數 "), gget("secondsLeft"), txt(" 秒")))],
               els=[cset("lblCountdown", "Text", txt("倒數 -- 秒"))]),
            IF(state_is("pouring"),
               [cset("lblInstruction", "Text", join(txt("注水到 "), target(), txt(" g")))],
               elifs=[
                   (state_is("waiting"), [cset("lblInstruction", "Text", txt("停水，等待中"))]),
                   (state_is("paused"), [cset("lblInstruction", "Text", txt("重量資料中斷，已暫停"))]),
                   (state_is("done"), [cset("lblInstruction", "Text", txt("沖煮完成"))]),
                   (state_is("confirm"), [cset("lblInstruction", "Text", txt("注水超量"))]),
               ],
               els=[cset("lblInstruction", "Text", txt("已重新連線"))]),
            IF(cmp("GTE", sub(gget("weight"), target()), num(1)),
               [cset("lblOver", "Text", join(txt("超量 "), dec(sub(gget("weight"), target())),
                                             txt(" g，下一段沿用原本的累積目標"))),
                cset("lblOver", "Visible", true())],
               els=[cset("lblOver", "Visible", false())]),
        ]),
    ]),
]

# ---- 事件
events = [
    event("Screen1", "Initialize", [call("loadPreset")]),
    event("btnPreset", "Click", [call("loadPreset")]),
    event("btnAdd", "Click", [
        IF(AND(AND(isnum(cget("txtGrams", "Text")), isnum(cget("txtWait", "Text"))),
               AND(cmp("GT", cget("txtGrams", "Text"), num(0)), cmp("GTE", cget("txtWait", "Text"), num(0)))),
           [
               lappend("steps", lst(cget("txtGrams", "Text"), cget("txtWait", "Text"))),
               cset("txtGrams", "Text", txt("")),
               cset("txtWait", "Text", txt("")),
               call("refreshSteps"),
           ],
           els=[
               cset("lblError", "Text", txt("注水量要大於 0，等待秒數不能小於 0。")),
               cset("lblError", "Visible", true()),
           ]),
    ]),
    event("lstSteps", "AfterPicking", [
        lremove(gget("steps"), cget("lstSteps", "SelectionIndex")),
        call("refreshSteps"),
    ]),
    event("btnTare", "Click", [
        cset("webTare", "Url", host_url("/tare")),
        ccall("webTare", "Get"),
    ]),
    event("btnStart", "Click", [
        gset("targets", lst()),
        gset("sum", num(0)),
        foreach("item", gget("steps"), [
            gset("sum", add(gget("sum"), lsel(pget("item"), num(1)))),
            lappend("targets", gget("sum")),
        ]),
        gset("stepIndex", num(1)),
        gset("state", txt("pouring")),
        gset("lastFreshMs", now()),
        cset("arrRecipe", "Visible", false()),
        cset("arrBrew", "Visible", true()),
        call("render"),
    ]),
    event("btnStop", "Click", [call("goRecipe")]),
    event("clkPoll", "Timer", [
        IF(NOT(b("text_isEmpty", value("VALUE", cget("txtHost", "Text")))), [
            cset("webWeight", "Url", host_url("/weight")),
            ccall("webWeight", "Get"),
        ]),
        IF(cmp("GT", sub(now(), gget("lastFreshMs")), num(2000)), [
            cset("lblConn", "Text", txt("資料中斷")),
            IF(OR(state_is("pouring"), state_is("waiting")), [
                gset("prevState", gget("state")),
                gset("state", txt("paused")),
                cset("clkCountdown", "TimerEnabled", false()),
                call("render"),
            ]),
        ]),
    ]),
    event("webWeight", "GotText", [
        IF(cmp("EQ", pget("responseCode"), num(200)), [
            gset("json", ccall("webWeight", "JsonTextDecode", pget("responseContent"))),
            gset("weight", lookup("grams", gget("json"), num(0))),
            gset("seq", lookup("seq", gget("json"), num(0))),
            IF(neq(gget("seq"), gget("lastSeq")), [
                gset("lastSeq", gget("seq")),
                gset("lastFreshMs", now()),
                cset("lblConn", "Text", txt("已連線")),
                IF(state_is("paused"), [
                    gset("state", txt("confirm-reconnect")),
                    choose(join(txt("已重新連線，目前 "), dec(gget("weight")), txt(" g，要繼續嗎？")),
                           "重新連線", "繼續", "重來"),
                ]),
            ]),
            IF(AND(state_is("pouring"), cmp("GTE", gget("weight"), target())), [call("reachTarget")]),
            call("render"),
        ]),
    ]),
    event("clkCountdown", "Timer", [
        IF(state_is("waiting"), [
            gset("secondsLeft", sub(gget("secondsLeft"), num(1))),
            IF(cmp("LTE", gget("secondsLeft"), num(0)), [
                cset("clkCountdown", "TimerEnabled", false()),
                gset("stepIndex", add(gget("stepIndex"), num(1))),
                IF(cmp("GTE", gget("weight"), target()),
                   [
                       gset("state", txt("confirm")),
                       choose(join(txt("已超過第 "), gget("stepIndex"), txt(" 段目標 "), target(),
                                   txt(" g，直接視為完成嗎？")), "注水超量", "是", "否"),
                   ],
                   els=[gset("state", txt("pouring"))]),
            ]),
            call("render"),
        ]),
    ]),
    event("notifier", "AfterChoosing", [
        IF(state_is("confirm"),
           [IF(eq(pget("choice"), txt("是")), [call("reachTarget")], els=[gset("state", txt("pouring"))])],
           elifs=[(state_is("confirm-reconnect"), [
               IF(eq(pget("choice"), txt("繼續")),
                  [
                      gset("state", gget("prevState")),
                      IF(state_is("waiting"), [cset("clkCountdown", "TimerEnabled", true())]),
                  ],
                  els=[call("goRecipe")]),
           ])]),
        call("render"),
    ]),
]


def place(blocks):
    out = []
    for i, blk in enumerate(blocks):
        x, y = (i % 3) * 700, (i // 3) * 600
        out.append(blk.replace("<block ", f'<block x="{x}" y="{y}" ', 1))
    return out


bky = ('<xml xmlns="https://developers.google.com/blockly/xml">'
       + "".join(place(globals_ + procs + events))
       + '<yacodeblocks ya-version="208" language-version="33"></yacodeblocks></xml>')

props = f"""main=appinventor.{USER}.{APP}.Screen1
name={APP}
assets=../assets
source=../src
build=../build
versioncode=1
versionname=1.0
useslocation=False
aname=PourOverScale
sizing=Responsive
showlistsasjson=True
tutorialURL=
subsetjson=
actionbar=True
theme=AppTheme.Light.DarkActionBar
color.primary={DARK.replace('&H', '&')}
color.primary.dark=&FF1A110B
color.accent={ACCENT.replace('&H', '&')}
"""

if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    base = f"src/appinventor/{USER}/{APP}"
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("youngandroidproject/project.properties", props)
        z.writestr(f"{base}/Screen1.scm", scm)
        z.writestr(f"{base}/Screen1.bky", bky)
    print(f"已產生 {OUT}")
