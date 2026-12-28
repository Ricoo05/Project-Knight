"""What people say, and what they mean by it.

A fixed grammar rather than a language model: it answers in under a millisecond, needs no internet, and does the same
thing every time. Sentences it does not know can go to OpenAI, if somebody added a key (see `cloud.py`).
"""

from __future__ import annotations

import difflib
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import NamedTuple


class Command(NamedTuple):
    name: str
    value: str = ""
    count: int = 1  # type: ignore[assignment]


@dataclass(frozen=True)
class Context:
    """The same words can mean different things."""

    #: An element is open in the lab: "next" and "zoom in" are about the model.
    lab: bool = False
    armed: bool = False
    dictating: bool = False


ELEMENTS = [
    "hydrogen",
    "helium",
    "lithium",
    "beryllium",
    "boron",
    "carbon",
    "nitrogen",
    "oxygen",
    "fluorine",
    "neon",
    "sodium",
    "magnesium",
    "aluminium",
    "silicon",
    "phosphorus",
    "sulfur",
    "chlorine",
    "argon",
    "potassium",
    "calcium",
    "scandium",
    "titanium",
    "vanadium",
    "chromium",
    "manganese",
    "iron",
    "cobalt",
    "nickel",
    "copper",
    "zinc",
    "gallium",
    "germanium",
    "arsenic",
    "selenium",
    "bromine",
    "krypton",
    "rubidium",
    "strontium",
    "yttrium",
    "zirconium",
    "niobium",
    "molybdenum",
    "technetium",
    "ruthenium",
    "rhodium",
    "palladium",
    "silver",
    "cadmium",
    "indium",
    "tin",
    "antimony",
    "tellurium",
    "iodine",
    "xenon",
    "cesium",
    "barium",
    "lanthanum",
    "cerium",
    "praseodymium",
    "neodymium",
    "promethium",
    "samarium",
    "europium",
    "gadolinium",
    "terbium",
    "dysprosium",
    "holmium",
    "erbium",
    "thulium",
    "ytterbium",
    "lutetium",
    "hafnium",
    "tantalum",
    "tungsten",
    "rhenium",
    "osmium",
    "iridium",
    "platinum",
    "gold",
    "mercury",
    "thallium",
    "lead",
    "bismuth",
    "polonium",
    "astatine",
    "radon",
    "francium",
    "radium",
    "actinium",
    "thorium",
    "protactinium",
    "uranium",
    "neptunium",
    "plutonium",
    "americium",
    "curium",
    "berkelium",
    "californium",
    "einsteinium",
    "fermium",
    "mendelevium",
    "nobelium",
    "lawrencium",
    "rutherfordium",
    "dubnium",
    "seaborgium",
    "bohrium",
    "hassium",
    "meitnerium",
    "darmstadtium",
    "roentgenium",
    "copernicium",
    "nihonium",
    "flerovium",
    "moscovium",
    "livermorium",
    "tennessine",
    "oganesson",
]
SPELLINGS = {"aluminum": "aluminium", "sulphur": "sulfur", "caesium": "cesium"}
NUMBER = {name: i + 1 for i, name in enumerate(ELEMENTS)}

_UNITS = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
]
_TENS = {
    w: 20 + 10 * i for i, w in enumerate(["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"])
}
_SMALL = {w: i for i, w in enumerate(_UNITS)}


def _numbers(text: str) -> str:
    """Turns "twenty five" into "25"."""

    def pair(m: re.Match[str]) -> str:
        tens, unit = m.group(1), m.group(2)
        return str(_TENS[tens] + (_SMALL[unit] if unit else 0))

    units = "|".join(_UNITS[1:10])
    text = re.sub(rf"\b({'|'.join(_TENS)})(?:[ -]({units}))?\b", pair, text)
    text = re.sub(r"\b(?:one|a) hundred\b", "100", text)
    return re.sub(rf"\b({'|'.join(_UNITS)})\b", lambda m: str(_SMALL[m.group(1)]), text)


_BEFORE = re.compile(
    r"^(?:please|can you|could you|would you|will you|i want you to|i want to|i would like to|i'd like to|i need you to|"
    r"let's|let us|go ahead and|just|now|then|and|okay|ok|so|um|uh|well|quickly|hey|kindly)\b[ ,]*"
)
_AFTER = re.compile(r"[ ,]*\b(?:please|for me|thank you|thanks|right now|right away|again|if you can|will you)$")


def normal(text: str) -> str:
    """Lower case, no punctuation, digits for numbers, without politeness."""
    text = text.lower().replace("’", "'").replace("%", " percent").replace("per cent", "percent")
    text = re.sub(r",(?!\d)|(?<!\d),|\.+(?=\s|$)|(?<=\s)\.|^\.+|[!?;:\"“”]", " ", text)
    text = re.sub(r"\s+", " ", _numbers(text)).strip()
    for edge in (_BEFORE, _AFTER):
        while (shorter := edge.sub("", text).strip()) != text and shorter:
            text = shorter
    return text


SUIT = r"(?:the |my )?(?:suit|armou?r|gauntlets?|gloves?)"
SHOW = r"(?:(?:show|open|go to|switch to|change to|bring up|give me|display|take me to)(?: me)?(?: the| to)? )?"
CONTROL = r"(?:the )?(?:desktop|mouse|pointer|cursor|windows|hand|computer|pc)"
WINDOW = r"(?: (?:the |this )?(?:window|app|application|program))?"
ARROW = r"(?:the )?(up|down|left|right)(?: arrow| key| arrow key)?"
TIMES = r"(?: (\d+)(?: times| steps)?| (twice|once|a bit|a little|a lot|more|further))?"
FINISH = {
    "midnight": "midnight|midnight blue|blue|blue and silver|navy|navy blue",
    "crimson": "crimson|red|red and gold|gold and red|classic|mark 3|mark 7|scarlet",
    "steel": "steel|silver|mark 2|metal|chrome",
    "stealth": "stealth|black|dark|night",
    "hologram": "hologram|holographic|glass|ghost",
}

Rule = tuple[re.Pattern[str], str, "str | Callable[[re.Match[str]], str]", "Callable[[re.Match[str]], int] | None"]


def _count(m: re.Match[str], group: int = 1) -> int:
    n, word = m.group(group), m.group(group + 1)
    if n:
        return max(1, min(50, int(n)))
    return {"twice": 2, "a lot": 4, "more": 2, "further": 2}.get(word or "", 1)


def _rule(
    pattern: str,
    name: str,
    value: str | Callable[[re.Match[str]], str] = "",
    count: Callable[[re.Match[str]], int] | None = None,
) -> Rule:
    return re.compile(rf"(?:{pattern})\Z"), name, value, count


#: Words for keys that mean the same in nearly every program.
EDITING = {
    r"undo(?: that| it)?": "ctrl+z", r"redo(?: that| it)?": "ctrl+y",
    r"copy(?: that| it| this)?": "ctrl+c", r"paste(?: that| it| this| here)?": "ctrl+v",
    r"cut(?: that| it| this)?": "ctrl+x", r"select (?:all|everything)": "ctrl+a",
    r"save(?: that| it| this|(?: the)? (?:file|document))?": "ctrl+s", r"print(?: this| it)?": "ctrl+p",
    r"(?:open |new )(?:a )?(?:new )?tab": "ctrl+t", r"close (?:the |this )?tab": "ctrl+w",
    r"(?:go to (?:the )?)?next tab|tab right": "ctrl+tab",
    r"(?:go to (?:the )?)?(?:previous|last) tab|tab left": "ctrl+shift+tab",
    r"(?:reopen|restore)(?: the| that)?(?: closed| last)? tab": "ctrl+shift+t",
    r"(?:open |new )(?:a )?(?:new )?window": "ctrl+n",
    r"refresh(?: (?:the )?page| it)?|reload(?: (?:the )?page| it)?": "f5",
    r"new line|next line|line break|enter|return|press enter|submit|confirm|send(?: it)?": "enter",
    r"escape|dismiss": "escape", r"backspace|delete that character": "backspace",
    r"delete(?: it| this)?": "delete", r"space|space ?bar": "space",
    r"new paragraph": "enter+enter", r"bold": "ctrl+b", r"italics?": "ctrl+i", r"underline": "ctrl+u",

}  # fmt: skip

RULES: list[Rule] = [
    # Stopping comes first.
    _rule(r"stop|cancel|never ?mind|be quiet|quiet|hush|shut up|silence|enough|that's enough|abort|wait", "stop"),
    _rule(r"(?:go to |back to )?sleep|stop listening|mute yourself|go away|microphone off|mute the microphone", "sleep"),
    # The mouse
    _rule(
        rf"(?:take|start|engage|enable|begin|activate|give me|initiate)(?: {CONTROL})?(?: control| mode)(?: of {CONTROL})?|control {CONTROL}|{CONTROL} control(?: on)?|let me drive|take over|take the wheel|(?:engage|activate|take) {CONTROL}",
        "control",
        "on",
    ),
    _rule(
        rf"(?:stop|end|release|disengage|disable|give back|exit|leave|deactivate|drop|cancel)(?: {CONTROL})?(?: control| mode)|{CONTROL} control off|let go(?: of {CONTROL})?|(?:release|let go of|give back) {CONTROL}|hands off|i'll take it from here",
        "control",
        "off",
    ),
    # The armour
    _rule(
        rf"suit up|soot up|suited up|arm up|{SUIT} (?:up|on)|put (?:on )?{SUIT}(?: on| back on)?|(?:wear|equip|deploy|assemble|activate|power up) {SUIT}",
        "suit",
        "on",
    ),
    _rule(
        rf"suit (?:down|off|of)|{SUIT} (?:off|of|down)|(?:take|remove|retract|drop|disassemble|power down)(?: off)? {SUIT}(?: off)?|stand down",
        "suit",
        "off",
    ),
    _rule(
        r"fire|fire (?:the |your |my )?(?:repulsors?|weapons?|palm lights?|blast)|(?:use |charge )?(?:the )?repulsors?|shoot|blast|blast it|fire at will|open fire",
        "fire",
    ),
    *(
        _rule(
            rf"(?:(?:show|use|apply|try|make it|paint it|change (?:it )?to|switch to|set|go|put on)(?: me)?(?: the)? )?(?:{words}) (?:finish|suit|armou?r|{'mode|' if name == 'stealth' else ''}paint|colou?r|one|look)|(?:make it|paint it|go) (?:{words})|{'stealth' if name == 'stealth' else 'crimson' if name == 'crimson' else name + ' finish'}",
            "finish",
            name,
        )
        for name, words in FINISH.items()
    ),
    _rule(
        rf"(?:next|another|different|new|change (?:the |my )?|switch (?:the |my )?)\s*(?:finish|colou?r|paint|{SUIT}|look)(?: finish| colou?r)?",
        "finish",
        "next",
    ),
    # Views
    _rule(rf"{SHOW}(?:the )?(?:suit|mirror|camera|ar|augmented reality)(?: view| mode)", "view", "suit"),
    _rule(rf"{SHOW}(?:the )?holograms?(?: view| mode)?|(?:workshop|studio)(?: view| mode)?", "view", "hologram"),
    _rule(
        rf"{SHOW}(?:the )?(?:computer )?(?:vision|visions|landmarks|skeleton|diagnostics view|pipeline|analysis)(?: view| mode)?|show me (?:what|how) you (?:can )?see(?: me| things| it)?|how (?:do|can) you see(?: me| things| that)?",
        "view",
        "vision",
    ),
    _rule(
        rf"{SHOW}(?:the )?(?:elements?|periodic table|element lab|lab|laboratory|chemistry)(?: view| mode| lab)?|(?:back to )?(?:the )?table",
        "view",
        "elements",
    ),
    # The camera and Knight's own window
    _rule(
        r"(?:turn |switch )?(?:off |stop |disable )?(?:the )?(?:camera|webcam)(?: off)|(?:turn off|switch off|stop|disable|close) (?:the |your )?(?:camera|webcam|eyes)",
        "camera",
        "off",
    ),
    _rule(
        r"(?:turn |switch )?(?:the )?(?:camera|webcam)(?: on)|(?:turn on|switch on|start|enable) (?:the |your )?(?:camera|webcam)|open your eyes",
        "camera",
        "on",
    ),
    _rule(
        r"(?:small|mini|little|compact|tiny)(?: window| mode| view)?|shrink(?: yourself| the window)?|get out of the way|step aside|make yourself small|minimi[sz]e yourself",
        "window",
        "mini",
    ),
    _rule(
        r"come back|(?:full|big|large|main)(?: window| view| size)|open knight|show yourself|come here|make yourself big",
        "window",
        "studio",
    ),
    _rule(r"(?:go |enter |leave |exit |toggle )?full ?screen(?: mode)?|immersive(?: mode)?", "window", "immersive"),
    _rule(
        r"(?:quit|exit|close|shut down|turn off|switch off)(?: knight| yourself| the program)|goodbye|good bye|bye|bye bye|power down|shut ?down|quit|see you(?: later)?|that will be all",
        "quit",
    ),
    _rule(rf"{SHOW}(?:your |knight |the )?(?:settings|preferences|options)", "panel", "settings"),
    _rule(
        rf"{SHOW}(?:the |all )?(?:help|guide|gestures|commands|instructions|manual)|what can (?:you|i) (?:do|say)|what do you do|how does (?:this|it) work|help(?: me)?",
        "help",
    ),
    _rule(r"close (?:the |this )?(?:panel|settings|guide|help|preferences)", "panel", "close"),
    # Questions
    _rule(
        r"what(?:'s| is)? (?:the )?time(?: is it)?(?: now)?|time|what time is it|do you have the time|tell me the time",
        "time",
    ),
    _rule(
        r"what(?:'s| is)? (?:the |today's )?(?:date|day)(?: is it)?(?: today)?|what day is (?:it|today)|date|today's date",
        "date",
    ),
    _rule(
        r"(?:how much |what(?:'s| is) the |how's the |how is the )?(?:battery|power|charge)(?: level| status| left| percentage| do (?:i|we|you) have(?: left)?| is left)?",
        "battery",
    ),
    _rule(
        r"what (?:do|can) you see|what(?:'s| is) (?:in front of you|this|that|there|on (?:the )?camera|in view)|describe (?:what you see|this|the (?:scene|room|picture))|look around|look at this|what am i holding|scan(?: the room| this)?|analy[sz]e(?: this)?",
        "see",
    ),
    _rule(
        r"how many fingers(?: am i (?:holding|showing)(?: up)?| do you see| is this| are these)?|count my fingers", "fingers"
    ),
    _rule(
        r"how far (?:away )?is my hand(?: away)?|how far am i|distance(?: to my hand)?|measure (?:the )?distance", "distance"
    ),
    _rule(
        r"(?:give me a |run (?:a |the )?)?(?:status|status report|report|diagnostics?|system check|systems check|systems)(?: report| check)?|how are (?:you|we|things)(?: doing| running)?|how's it going|are you (?:ok|okay|ready|there|online)|you there",
        "status",
    ),
    _rule(r"who are you|what are you|what(?:'s| is) your name|introduce yourself|who (?:made|built) you", "who"),
    _rule(
        r"thank you(?: very much| so much)?|thanks|good (?:job|work)|well done|nice(?: work| one| job)?|great|perfect|awesome|cool",
        "thanks",
    ),
    _rule(r"hello|hi|good (?:morning|afternoon|evening)|hey|wake up|you up|daddy's home|i'm (?:home|back)", "hello"),
    # The lab, from anywhere
    _rule(rf"{SHOW}(?:inside )?(?:the )?(?:nucleus|atomic nucleus|core)", "lab", "nucleus"),
    _rule(rf"{SHOW}(?:the )?(?:electron )?(?:orbitals?|electron cloud|electron clouds)", "lab", "orbital"),
    _rule(rf"{SHOW}(?:the |a )?(?:molecule|compound)", "lab", "molecule"),
    _rule(rf"{SHOW}(?:the |a |an )?(proton|neutron|electron|gluon|up quark|down quark)", "lab", lambda m: m.group(1)),
    # Windows
    _rule(
        r"(?:show|go to)(?: me)?(?: the| my)? desktop|minimi[sz]e (?:everything|all)|hide (?:everything|all)",
        "keys",
        "win+d",
    ),
    _rule(rf"minimi[sz]e{WINDOW}|hide(?: it| this| the window)?", "front", "minimize"),
    _rule(rf"maximi[sz]e{WINDOW}|make (?:it|this)(?: window)? (?:bigger|big|full)", "front", "maximize"),
    _rule(rf"restore{WINDOW}", "front", "restore"),
    _rule(r"close (?:it|this|that|(?:the |this |that )?(?:window|app|application|program))", "front", "close"),
    _rule(
        r"switch (?:window|windows|app|apps|to the other (?:window|app)|back)|(?:next|other|previous|last) (?:window|app)",
        "keys",
        "alt+tab",
    ),
    _rule(r"(?:show )?(?:task view|all windows|open windows|my windows)", "keys", "win+tab"),
    _rule(
        r"(?:snap|move|put|dock)(?: (?:it|this|the window|window|this window))?(?: to)?(?: the)? (left|right)(?: side| half)?",
        "keys",
        lambda m: f"win+{m.group(1)}",
    ),
    _rule(
        r"(?:take |capture )?(?:a )?(?:screenshot|screen ?shot|picture of the screen)|capture (?:the )?screen",
        "keys",
        "win+print screen",
    ),
    _rule(r"lock(?: (?:the |my )?(?:computer|pc|screen|laptop|windows))?", "lock"),
    _rule(r"(?:show |hide |open |close |toggle )?(?:the )?(?:on-?screen )?keyboard", "keyboard"),
    # Mouse buttons and scrolling
    _rule(r"(?:left )?click(?: here| there| it| that| on (?:it|this|that))?|select(?: this| that| it)?|tap", "click"),
    _rule(r"double[ -]?click(?: here| there| it| that)?|open (?:it|this|that)", "click", "double"),
    _rule(r"right[ -]?click(?: here| there| it| that)?|context menu|more options", "click", "right"),
    _rule(rf"(?:scroll|go|move) (up|down){TIMES}", "scroll", lambda m: m.group(1), lambda m: _count(m, 2)),
    _rule(rf"keep scrolling(?: (up|down))?{TIMES}", "scroll", lambda m: m.group(1) or "down", lambda m: 2 * _count(m, 2)),
    _rule(rf"page (up|down){TIMES}", "keys", lambda m: f"page {m.group(1)}", lambda m: _count(m, 2)),
    _rule(
        r"(?:scroll |go |jump )?(?:to )?(?:the )?(?:very )?(?:top|beginning|start)(?: of (?:the )?page)?",
        "keys",
        "ctrl+home",
    ),
    _rule(r"(?:scroll |go |jump )?(?:to )?(?:the )?(?:very )?(?:bottom|end)(?: of (?:the )?page)?", "keys", "ctrl+end"),
    _rule(rf"zoom in{TIMES}|closer|magnify", "zoom", "in", lambda m: _count(m, 1)),
    _rule(rf"zoom out{TIMES}|further away", "zoom", "out", lambda m: _count(m, 1)),
    _rule(r"(?:reset|normal|actual) (?:zoom|size)", "keys", "ctrl+0"),
    # Editing
    *(_rule(words, "keys", keys) for words, keys in EDITING.items()),
    _rule(r"(?:go )?back(?: a page| one page| up)?|previous page|return to the last page", "back"),
    _rule(r"(?:go )?forwards?(?: a page| one page)?", "forward"),
    _rule(rf"(?:press |hit |arrow )?{ARROW}{TIMES}", "keys", lambda m: m.group(1), lambda m: _count(m, 2)),
    # Music and sound
    _rule(
        r"play|pause|resume|(?:play|pause|resume|stop|start|continue)(?: the| my| some)? (?:music|song|video|playback|track|audio|movie)|unpause",
        "keys",
        "play",
    ),
    _rule(
        r"(?:play |skip to |go to )?(?:the )?next (?:song|track|video)|skip(?: this| it)?(?: song| track)?",
        "keys",
        "next track",
    ),
    _rule(r"(?:play |go to )?(?:the )?(?:previous|last) (?:song|track|video)", "keys", "previous track"),
    _rule(
        r"(?:turn (?:it |the (?:volume|sound|music) )?up|(?:turn up|increase|raise)(?: the)? (?:volume|sound|music)|(?:volume|sound) up|louder)(?: (?:by )?(\d+)(?: percent)?)?",
        "volume",
        "up",
        lambda m: int(m.group(1) or 10),
    ),
    _rule(
        r"(?:turn (?:it |the (?:volume|sound|music) )?down|(?:turn down|decrease|lower|reduce)(?: the)? (?:volume|sound|music)|(?:volume|sound) down|quieter|softer)(?: (?:by )?(\d+)(?: percent)?)?",
        "volume",
        "down",
        lambda m: int(m.group(1) or 10),
    ),
    _rule(
        r"(?:set |turn )?(?:the )?(?:volume|sound)(?: to| at)? (\d+)(?: percent)?",
        "volume",
        "to",
        lambda m: min(100, int(m.group(1))),
    ),
    _rule(r"(?:full|maximum|max) volume", "volume", "to", lambda m: 100),
    _rule(r"(?:un)?mute(?: (?:the )?(?:sound|volume|music|computer|audio|it))?|sound (?:off|on)", "keys", "mute"),
    # Dictation
    _rule(
        r"(?:take|start|begin)(?: a)? (?:dictation|dictating|note|letter)|(?:start|begin) (?:typing|writing)|dictate|dictation(?: mode)?(?: on)?|type (?:for me|what i say|everything i say)|write (?:this|that) down|listen and type",
        "dictation",
        "on",
    ),
    _rule(
        r"(?:take dictation|dictate|dictation|type|write)(?: to me)? in (english|hindi|gujarati)",
        "dictation",
        lambda m: m.group(1),
    ),
    _rule(r"(?:switch|change)(?: the)?(?: language)? to (english|hindi|gujarati)", "dictation", lambda m: m.group(1)),
    _rule(
        r"(?:stop|end|finish)(?: the)? (?:dictation|dictating|typing|writing)|dictation off|that's (?:all|it)|i'm done|end of dictation",
        "dictation",
        "off",
    ),
    _rule(r"(?:scratch|delete|erase|remove|undo) (?:that|the last (?:sentence|bit|part|line)|last sentence)", "scratch"),
]

#: Only while an element is open in the lab.
LAB: list[Rule] = [
    _rule(r"(?:go |step )?(?:back|out|up)|(?:go )?up a level|previous level", "lab", "back"),
    _rule(r"next(?: one| element)?|(?:go )?forwards?", "lab", "next"),
    _rule(r"previous(?: one| element)?|last one", "lab", "previous"),
    _rule(
        rf"(?:zoom in|closer|magnify|bigger|make it bigger|enlarge(?: it)?){TIMES}", "lab", "larger", lambda m: _count(m, 1)
    ),
    _rule(
        rf"(?:zoom out|further away|smaller|make it smaller|shrink(?: it)?){TIMES}", "lab", "smaller", lambda m: _count(m, 1)
    ),
    _rule(r"freeze|stop (?:moving|spinning|it)|hold still|pause", "lab", "freeze"),
    _rule(r"unfreeze|(?:start )?mov(?:e|ing)|spin|continue|play", "lab", "move"),
    _rule(
        r"(?:tell me (?:more|about (?:it|this))|what is (?:it|this)|read (?:it|this)(?: to me)?|explain(?: this| it)?|describe (?:it|this))",
        "lab",
        "tell",
    ),
    _rule(r"(?:go )?inside|go in|deeper|enter", "lab", "nucleus"),
    _rule(r"close(?: it| this)?", "view", "elements"),
]

_ELEMENT = re.compile(
    rf"(?:{SHOW}(?:the )?(?:element )?|tell me about |what(?:'s| is) |explain |describe |find |examine |inspect )"
    r"(?:the )?(?:element |atom )?(?P<name>[a-z]+)(?: atom| element)?\Z"
)
_OPEN = re.compile(
    r"(?:open|launch|start|run|bring up|fire up|load)(?: up)?(?: the| my)? (?P<what>.+?)(?: app| application| program)?\Z"
)
_GO = re.compile(
    r"(?:go to|visit|browse to|open)(?: the)?(?: website| site| page)? (?P<what>\S+(?: dot \S+)+|\S+\.[a-z]{2,}\S*)\Z"
)
_PRESS = re.compile(r"(?:press|hit|push)(?: the)? (?P<keys>.+?)(?: key| button)?(?: (?P<n>\d+) times| (?P<w>twice))?\Z")
_SEARCH = [
    (re.compile(p, re.I | re.S), where)
    for p, where in (
        (r"(?:search|look)(?: on| in)? youtube for (?P<q>.+)", "youtube"),
        (r"(?:search|look)(?: for| up)? (?P<q>.+?) (?:on|in) youtube\W*\Z", "youtube"),
        (r"(?:play|watch|find) (?P<q>.+?) on youtube\W*\Z", "youtube"),
        (r"(?:search|google|look up)(?:(?: on)?(?: the)? (?:web|internet|google)| online)?(?: for)? (?P<q>.+)", "web"),
        (r"(?:where is|show me|find|navigate to|directions to) (?P<q>.+?) on (?:the )?maps?\W*\Z", "maps"),
        (r"find (?P<q>.+?) (?:online|on (?:the )?(?:web|internet|google))\W*\Z", "web"),
    )
]
_TYPE = re.compile(r"(?:type|write|enter the text|spell)(?: out)?(?: the (?:words?|text))?[ ,:]+(?P<text>.+)", re.I | re.S)
_CALL = re.compile(r"(?:call|address) me (?P<name>[\w' -]{1,24})", re.I)
_KEYWORDS = {
    "control": "ctrl", "command": "ctrl", "return": "enter", "windows": "win", "window": "win", "start": "win", "esc": "escape",
    "del": "delete", "spacebar": "space", "option": "alt", "plus": "=", "minus": "-", "comma": ",", "period": ".",
    "slash": "/", "pageup": "page up", "pagedown": "page down",
}  # fmt: skip


def _press(words: str) -> str | None:
    """ "control shift t" to "ctrl+shift+t"."""
    from .keys import code

    words = re.sub(r"(?<=\w)-(?=\w)", " ", words)
    words = re.sub(r"\b(?:plus|and)\b|\+", " ", words) if len(words.split()) > 1 else words
    words = re.sub(r"\bpage (up|down)\b", r"page\1", re.sub(r"\b(?:arrow|key|bar)\b", "", words))
    words = re.sub(r"\bf (\d+)\b", r"f\1", words)
    # A "T" after another word often arrives in two pieces.
    words = re.sub(r"\bat e$", "t", words)
    names = [_KEYWORDS.get(w, w) for w in words.split()]
    try:
        for n in names:
            code(n)
    except KeyError:
        return None
    return "+".join(names) if names else None


#: Said slightly wrong, or heard slightly wrong, these are still recognised.
KNOWN = {
    "suit up": Command("suit", "on"), "suit down": Command("suit", "off"), "take control": Command("control", "on"),
    "release control": Command("control", "off"), "stealth finish": Command("finish", "stealth"),
    "midnight finish": Command("finish", "midnight"), "crimson finish": Command("finish", "crimson"), "steel finish": Command("finish", "steel"),
    "hologram finish": Command("finish", "hologram"), "vision mode": Command("view", "vision"),
    "hologram mode": Command("view", "hologram"), "periodic table": Command("view", "elements"),
    "fire repulsors": Command("fire"), "take dictation": Command("dictation", "on"),
    "stop dictation": Command("dictation", "off"), "scratch that": Command("scratch"),
    "what do you see": Command("see"), "status report": Command("status"), "scroll down": Command("scroll", "down"),
    "scroll up": Command("scroll", "up"), "right click": Command("click", "right"), "go to sleep": Command("sleep"),
    "double click": Command("click", "double"), "how many fingers am i holding up": Command("fingers"),
    "what can you do": Command("help"), "next finish": Command("finish", "next"),
}  # fmt: skip

#: These change nothing but Knight's own picture. They need no name, and a mistake does no harm.
HARMLESS = ("suit", "finish", "fire", "view", "panel", "help", "lab")

#: The recogniser compares what it hears with these when the words make no sense, see `voice/bias.py`. The number is how
#: badly one may fit, as a logarithm. Everyday sentences start at -13.8. What reaches into Windows has to fit better.
BY_SOUND = {k: -11.5 if c.name in HARMLESS and c.name != "help" else -7.0 for k, c in KNOWN.items()} | {
    "elements": -11.5,
    "show me how you see": -11.5,
    "take the armour off": -11.5,
}

#: What the ear makes of short commands in some accents, collected with twelve voices.
_HEARD = {
    **dict.fromkeys(("sudab", "sudap", "suit ab", "suit app", "suit a", "shoot up", "suitup", "sue tup"), "suit up"),
    **dict.fromkeys(("next table", "next taboo", "next tablet", "next tap", "next top"), "next tab"),
    "stealth fineschi": "stealth finish",
}


def _one(text: str, context: Context) -> Command | None:
    """A single command. `text` keeps its capitals and punctuation, for things that get typed."""
    plain = normal(text)
    if not plain:
        return None
    plain = _HEARD.get(plain, plain)
    raw = text.strip()
    while (
        shorter := re.sub(r"^(?i:please|can you|could you|would you|just|now|and|then|okay|ok|so)\b[ ,]*", "", raw)
    ) != raw:
        raw = shorter

    for pattern, name, value, count in [*(LAB if context.lab else []), *RULES]:
        if m := pattern.match(plain):
            return Command(name, value(m) if callable(value) else value, count(m) if count else 1)
    if m := _CALL.match(raw):
        return Command("address", m.group("name").strip(" .!,'").lower())
    if m := _TYPE.match(raw):
        return Command("type", m.group("text").strip())
    for pattern, where in _SEARCH:
        if m := pattern.match(raw):
            return Command("search", f"{where}:{m.group('q').strip(' .!?')}")
    if (m := _ELEMENT.match(plain)) and (element := SPELLINGS.get(m["name"], m["name"])) in NUMBER:
        return Command("element", element)
    if SPELLINGS.get(plain, plain) in NUMBER:
        return Command("element", SPELLINGS.get(plain, plain))
    if m := _PRESS.match(plain):
        times = int(m["n"]) if m["n"] else 2 if m["w"] else 1
        if keys := _press(m["keys"]):
            return Command("keys", keys, min(times, 50))
    if m := _GO.match(plain):
        return Command("site", m["what"].replace(" dot ", ".").replace(" ", ""))
    if m := _OPEN.match(plain):
        return Command("open", m["what"])
    near = difflib.get_close_matches(plain, KNOWN, n=1, cutoff=0.84)
    return KNOWN[near[0]] if near else None


_JOIN = re.compile(r"[ ,]+(?:and then|then|and)[ ,]+", re.I)


def _exact(text: str) -> bool:
    plain = normal(text)
    plain = _HEARD.get(plain, plain)
    element = _ELEMENT.match(plain)
    return (
        any(rule[0].match(plain) for rule in RULES)
        or any(pattern.match(text) for pattern, _ in _SEARCH)
        or bool(element and element["name"] in NUMBER)
    )


def parse(text: str, context: Context | None = None) -> list[Command]:
    """The commands in a sentence, in order. Empty if it is not understood."""
    context = context or Context()
    whole = _one(text, context)
    if whole and whole.name != "open":
        return [whole]
    # "Open Notepad and type hello" is two commands. What follows "type" is never split.
    if joint := _JOIN.search(text):
        first, rest = _one(text[: joint.start()], context), parse(text[joint.end() :], context)
        if first and first.name != "open" and rest:
            return [first, *rest]
        if first and rest and rest[0].name not in ("open", "element"):
            return [first, *rest]
        if first and rest and re.match(r"(?i)\W*(?:open|launch|start|run|show)\b", text[joint.end() :]):
            return [first, *rest]
    return [whole] if whole else []


# The name

_VERBS = [
    "open",
    "close",
    "pause",
    "play",
    "show",
    "take",
    "make",
    "scroll",
    "search",
    "launch",
    "start",
    "stop",
    "mute",
    "unmute",
    "resume",
    "skip",
    "type",
    "write",
    "press",
    "click",
    "select",
    "copy",
    "paste",
    "undo",
    "redo",
    "save",
    "print",
    "refresh",
    "reload",
    "zoom",
    "turn",
    "switch",
    "set",
    "go",
    "move",
    "snap",
    "put",
    "maximize",
    "minimize",
    "restore",
    "lock",
    "fire",
    "shoot",
    "scan",
    "describe",
    "call",
    "dictate",
    "find",
    "look",
    "bring",
    "give",
    "run",
    "release",
    "engage",
    "activate",
    "deploy",
    "remove",
    "suit",
    "wear",
    "quit",
    "exit",
    "shut",
    "wake",
    "freeze",
    "double",
    "right",
    "volume",
    "read",
    "tell",
    "explain",
]
_IRREGULAR = {
    "took": "take", "made": "make", "wrote": "write", "went": "go", "goes": "go", "gave": "give", "found": "find", "ran": "run",
    "brought": "bring", "froze": "freeze", "shot": "shoot", "undid": "undo", "undoes": "undo", "wore": "wear", "woke": "wake",
    "stopped": "stop", "skipped": "skip", "snapped": "snap", "scanned": "scan", "told": "tell", "shown": "show",
}  # fmt: skip


def _forms(verb: str) -> dict[str, str]:
    es = verb.endswith(("s", "sh", "ch", "x", "o"))
    past = f"{verb}d" if verb.endswith("e") else f"{verb}ed"
    return {f"{verb}{'es' if es else 's'}": verb, past: verb}


#: "Knight, open Spotify" often sounds like "Knight opens Spotify". Right after the name, both are an order.
_ORDER = {form: verb for v in _VERBS for form, verb in _forms(v).items()} | _IRREGULAR


def _order(text: str) -> str:
    word = re.match(r"[A-Za-z]+", text)
    verb = _ORDER.get(word[0].lower()) if word else None
    return verb + text[len(word[0]) :] if word and verb else text


_NAME = r"(?:knight|knights|night|nite|nights|naight|kn[iy]ght)"
_CALLED = re.compile(
    rf"^\W*(?:(?:hey|hi|hello|ok|okay|yo|so|and|uh|um|alright|right)[ ,]+)?{_NAME}(?!-)\b[\s,.!?:;-]*", re.I
)
#: What the name sometimes turns into. Only counts in front of an exact command.
_ALMOST = (
    "light|might|mite|kite|nike|nate|nigh|nine|ninth|9th|9|knife|neat|nice|bite|neight|naik|nait|nick|knit|mike|no|now|not"
)
_NEARLY = re.compile(rf"^\W*(?:{_ALMOST})\b[\s,.!?:;-]*", re.I)
_SENTENCE = re.compile(r"[.!?]+\s+")
_INSIDE = re.compile(rf"(?:\A\W*|[.!?]\s+)(?:(?:hey|hi|hello|ok|okay)[ ,]+)?{_NAME}(?!-)\b[\s,.!?:;-]*", re.I)
#: The first word was the name, or was meant to be.
NAMED = re.compile(rf"^(?:{_NAME}|{_ALMOST})\b", re.I)
_CALLED_LAST = re.compile(rf"[\s,]+{_NAME}\W*\Z", re.I)
_NIGHT_PHRASE = re.compile(r"^\W*night (?:time|mode|sky|shift|before|after|and day|club|out|light|vision goggles)\b", re.I)


def called(text: str) -> str | None:
    """What was said to Knight, without the name. None if it was not addressed."""
    rest = _addressed(text)
    if rest is not None and (parse(rest) or not _SENTENCE.search(rest)):
        return rest
    # Somebody else was talking before or after: "... at ten tomorrow. Knight, suit up. Then we".
    for m in reversed(list(_INSIDE.finditer(text))):
        order = _order(_SENTENCE.split(text[m.end() :], maxsplit=1)[0].strip())
        if parse(order) and not _NIGHT_PHRASE.match(text[m.start() :].lstrip(" .!?")):
            return order
    return rest


def understood(text: str) -> bool:
    rest = called(text)
    return bool(parse(text if rest is None else rest))


def unaddressed(text: str, context: Context | None = None) -> Command | None:
    """A command that somebody gave without the name. Only whole sentences of a few plain words count."""
    plain = normal(text)
    if not 2 <= len(plain.split()) <= 6 or not (_exact(text) or _OPEN.match(plain)):
        return None
    commands = parse(text, context)
    return commands[0] if len(commands) == 1 else None


def _addressed(text: str) -> str | None:
    if (m := _CALLED.match(text)) and not _NIGHT_PHRASE.match(text):
        return _order(text[m.end() :].strip())
    if (m := _NEARLY.match(text)) and " " in (rest := _order(text[m.end() :].strip())) and _exact(rest):
        return rest
    # At the end the word is ambiguous: "take control, Knight" and "see you tomorrow night".
    if (m := _CALLED_LAST.search(text)) and parse(text[: m.start()]):
        return text[: m.start()].strip()
    return None


def proper(text: str) -> str:
    """The name is often written down as "night"."""
    if called(text) is None:
        return text
    if m := _NEARLY.match(text):
        return f"Knight, {text[m.end() :]}"
    return re.sub(rf"\b{_NAME}\b", "Knight", text, count=1, flags=re.I)
