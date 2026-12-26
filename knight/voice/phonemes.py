"""British pronunciation: text in, the sounds that the Kokoro voice was trained on out.

A dictionary of about 190,000 words does nearly all the work. The rest is word endings, numbers, words that sound
different depending on what follows, and rules for spelling out the few names that no dictionary has.
"""

from __future__ import annotations

import gzip
import re
from functools import cache
from pathlib import Path

VOWELS = "AIOQWYaiuɑɒɔəɛɜɪʊʌæɐ"
#: Names that people ask for and dictionaries miss.
OWN = {
    "spotify": "spˈɒtɪfˌI", "youtube": "jˈuːtjuːb", "google": "ɡˈuːɡᵊl", "gmail": "ʤˈiːmAl", "github": "ɡˈɪthʌb",
    "whatsapp": "wˈɒtsap", "netflix": "nˈɛtflɪks", "wikipedia": "wˌɪkɪpˈiːdɪə", "openai": "ˌQpᵊnˌAˈI", "vlc": "vˌiːˌɛlsˈiː",
    "bluetooth": "blˈuːtuːθ", "powerpoint": "pˈWəpɔɪnt", "onenote": "wˈɒnnQt", "outlook": "ˈWtlʊk", "kokoro": "kɒkˈɔːɹQ",
    "microsoft": "mˈIkɹəsɒft", "discord": "dˈɪskɔːd", "notepad": "nˈQtpad", "photoshop": "fˈQtQʃɒp", "valorant": "vˈaləɹənt",
    "minecraft": "mˈInkɹɑːft", "instagram": "ˈɪnstəɡɹam", "repulsor": "ɹɪpˈʌlsə", "repulsors": "ɹɪpˈʌlsəz", "wi-fi": "wˈIfI",
    "cesium": "sˈiːzɪəm", "nihonium": "nɪhˈQnɪəm", "moscovium": "mɒskˈQvɪəm", "livermorium": "lˌɪvəmˈɔːɹɪəm", "tennessine": "tˈɛnəsiːn",
    "oganesson": "ˌɒɡənˈɛsɒn", "flerovium": "flɪɹˈQvɪəm", "copernicium": "kˌɒpənˈɪsɪəm", "darmstadtium": "dɑːmstˈatɪəm",
    "roentgenium": "ɹɒntɡˈiːnɪəm", "hassium": "hˈasɪəm", "meitnerium": "mItnˈɪəɹɪəm", "seaborgium": "siːbˈɔːɡɪəm",
    "bohrium": "bˈɔːɹɪəm", "dubnium": "dˈʌbnɪəm", "rutherfordium": "ɹˌʌðəfˈɔːdɪəm", "lawrencium": "lɒɹˈɛnsɪəm",
}  # fmt: skip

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
_TENS = ["x", "x", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]


def number(n: int) -> str:
    """British style: 118 is "one hundred and eighteen"."""
    if n < 0:
        return f"minus {number(-n)}"
    if n < 20:
        return _UNITS[n]
    if n < 100:
        return _TENS[n // 10] + (f" {_UNITS[n % 10]}" if n % 10 else "")
    if n < 1000:
        return f"{_UNITS[n // 100]} hundred" + (f" and {number(n % 100)}" if n % 100 else "")
    for size, name in ((10**9, "billion"), (10**6, "million"), (10**3, "thousand")):
        if n >= size:
            rest = n % size
            return f"{number(n // size)} {name}" + (f"{' and' if rest < 100 else ''} {number(rest)}" if rest else "")
    raise AssertionError


def year(n: int) -> str:
    if 2000 <= n < 2010 or n % 1000 == 0:
        return number(n)
    if n % 100 == 0:
        return f"{number(n // 100)} hundred"
    return f"{number(n // 100)} {'oh ' if n % 100 < 10 else ''}{number(n % 100)}"


_ORDINAL = {"one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth", "nine": "ninth", "twelve": "twelfth"}  # fmt: skip


def ordinal(n: int) -> str:
    head, _, last = number(n).rpartition(" ")
    last = _ORDINAL.get(last) or (f"{last[:-1]}ieth" if last.endswith("y") else f"{last}th")
    return f"{head} {last}".strip()


def speakable(text: str) -> str:
    """Writes out numbers, units and signs."""
    text = text.replace("’", "'").replace("−", "-").replace("–", ", ").replace("—", ", ").replace("&", " and ")
    text = re.sub(r"\b(\d{1,2}):(\d\d)\b", lambda m: _clock(int(m[1]), int(m[2])), text)
    text = re.sub(r"(\d)\s*°\s*C\b", r"\1 degrees", text)
    text = re.sub(r"(\d)\s*%", r"\1 percent", text)
    text = re.sub(r"\b(in|since|of|from) (1[5-9]\d\d|20\d\d)\b(?![.,]\d)", lambda m: f"{m[1]} {year(int(m[2]))}", text)
    text = re.sub(r"\b(\d+)(?:st|nd|rd|th)\b", lambda m: ordinal(int(m[1])), text)
    text = re.sub(r"(?<=\d),(?=\d{3}\b)", "", text)
    text = re.sub(
        r"(?<![\w.])(-?)(\d+)\.(\d+)",
        lambda m: f"{'minus ' if m[1] else ''}{number(int(m[2]))} point {' '.join(_UNITS[int(d)] for d in m[3])}",
        text,
    )
    return re.sub(r"(?<!\w)(-?)(\d+)", lambda m: f"{'minus ' if m[1] else ''}{number(int(m[2]))}", text)


def _clock(hour: int, minute: int) -> str:
    if minute == 0:
        return f"{number(hour)} o'clock"
    return f"{number(hour)} {'oh ' if minute < 10 else ''}{number(minute)}"


@cache
def dictionary() -> dict[str, tuple[str, str]]:
    words = {}
    data = gzip.decompress((Path(__file__).parent / "british.gz").read_bytes()).decode()
    for line in data.split("\n"):
        word, said, *verb = line.split("\t")
        words[word] = (said, verb[0] if verb else said)
    for word, said in OWN.items():
        words[word] = (said, said)
    return words


def _known(word: str, verb: bool = False) -> str | None:
    words = dictionary()
    entry = words.get(word) or words.get(word.lower()) or words.get(word.capitalize())
    return entry[verb] if entry else None


def _ending(word: str) -> str | None:
    """Plural, past and -ing forms of words that are in the dictionary."""
    w = word.lower()
    if w.endswith(("'s", "s")) and not w.endswith("ss"):
        stems = (
            [w[:-2]]
            if w.endswith("'s")
            else [w[:-1], *([w[:-2]] if w.endswith("es") else []), *([w[:-3] + "y"] if w.endswith("ies") else [])]
        )
        for stem in stems:
            if said := _known(stem):
                return said + ("s" if said[-1] in "ptkfθ" else "ɪz" if said[-1] in "szʃʒʧʤ" else "z")
    if w.endswith("ed"):
        for stem in (w[:-1], w[:-2], w[:-3]):
            if said := _known(stem, verb=True):
                return said + ("t" if said[-1] in "pkfθʃsʧ" else "ɪd" if said[-1] in "td" else "d")
    if w.endswith("ing"):
        for stem in (w[:-3], w[:-3] + "e", w[:-4]):
            if said := _known(stem, verb=True):
                return said + ("ɹɪŋ" if said[-1] in "əː" else "ɪŋ")
    return None


_SPELLING = [(re.compile(p), s) for p, s in (
    (r"tion\b", "ʃᵊn"), (r"sion\b", "ʒᵊn"), (r"ture\b", "ʧə"), (r"ough", "ʌf"), (r"augh", "ɔː"), (r"igh", "I"), (r"tch", "ʧ"), (r"sch", "sk"),
    (r"ck", "k"), (r"ch", "ʧ"), (r"sh", "ʃ"), (r"th", "θ"), (r"ph", "f"), (r"wh", "w"), (r"qu", "kw"), (r"ng\b", "ŋ"), (r"\bkn", "n"), (r"\bwr", "ɹ"),
    (r"([bdfgklmnprstvz])\1", r"\1"), (r"ee|ea|ie\b|ey\b", "iː"), (r"oo", "uː"), (r"ou|ow", "W"), (r"oi|oy", "Y"), (r"ai|ay|ei", "A"), (r"au|aw", "ɔː"),
    (r"ar(?![aeiou])", "ɑː"), (r"or(?![aeiou])", "ɔː"), (r"(?:er|ir|ur)\b", "ə"), (r"(?:er|ir|ur)(?![aeiou])", "ɜː"), (r"a(?=[bcdfgklmnpstvz]e\b)", "A"),
    (r"i(?=[bcdfgklmnpstvz]e\b)", "I"), (r"o(?=[bcdfgklmnpstvz]e\b)", "Q"), (r"u(?=[bcdfgklmnpstvz]e\b)", "uː"), (r"(?<=[^aeiou])e\b", ""), (r"o\b", "Q"),
    (r"i\b", "i"), (r"(?<=[^aeiou])y\b", "i"), (r"\by", "j"), (r"y", "ɪ"), (r"a\b", "ə"), (r"c(?=[eiy])", "s"), (r"g(?=[eiy])", "ʤ"), (r"j", "ʤ"), (r"x", "ks"),
    (r"c", "k"), (r"q", "k"), (r"r(?![aeiou])", ""), (r"r", "ɹ"), (r"g", "ɡ"), (r"e", "ɛ"), (r"i", "ɪ"), (r"o", "ɒ"), (r"u", "ʌ"),
)]  # fmt: skip


def _guess(word: str) -> str:
    """Spelling rules, for names. Whatever a rule has turned into sound is put aside, so that no other rule sees it."""
    done: list[str] = []
    for pattern, sound in _SPELLING:

        def put(m: re.Match[str], sound: str = sound) -> str:
            done.append(m.expand(sound))
            return f" {chr(0xE000 + len(done) - 1)} "

        word = pattern.sub(put, word.lower())
    said = "".join(done[ord(c) - 0xE000] if 0xE000 <= ord(c) < 0xF000 else c for c in word if c != " ")
    vowel = re.search(f"[{VOWELS}]", said)
    return said[: vowel.start()] + "ˈ" + said[vowel.start() :] if vowel else said


def _letters(word: str) -> str:
    said = [_known(c.upper()) or "" for c in word if c.isalpha()]
    # Stress falls on the last letter: "USB", "CPU".
    return "".join(s.replace("ˈ", "ˌ") for s in said[:-1]) + said[-1] if said else ""


def _parts(word: str) -> str | None:
    """Joined words: "screenshot" from "screen" and "shot"."""
    w = word.lower()
    for i in range(len(w) - 3, 2, -1):
        a, b = _known(w[:i]), _known(w[i:])
        if a and b:
            return a + b.replace("ˈ", "ˌ")
    return None


@cache
def word(text: str) -> str:
    if len(text) > 1 and text.isupper() and not (len(text) > 4 and _known(text)):
        return _letters(text)
    return _known(text) or _ending(text) or _parts(text) or _guess(text)


def phonemes(text: str) -> str:
    tokens = re.findall(
        r"[A-Za-z]+(?:['-][A-Za-z]+)*|[.,!?;:]", re.sub(r"(?<=[a-z])(?=[A-Z][a-z])", " ", _whole(speakable(text)))
    )
    out: list[str] = []
    following = ""
    # Backwards, because "the", "a" and "to" depend on what comes next.
    for token in reversed(tokens):
        if not token[0].isalpha():
            out.append(token)
            following = ""
            continue
        low, vowel = token.lower(), bool(following) and following.lstrip("ˈˌ")[0] in VOWELS
        if low == "the":
            said = "ði" if vowel else "ðə"
        elif low in ("a", "an") and following:
            said = "ɐ" if low == "a" else "ɐn"
        elif low == "to" and following:
            said = "tʊ" if vowel else "tə"
        elif token == "I":
            said = "ˌI"
        elif "-" in token and not _known(token):
            said = " ".join(word(t) for t in token.split("-"))
        else:
            said = word(token)
        following = said
        out.append(said)
    line = " ".join(reversed(out))
    return re.sub(r" (?=[.,!?;:])", "", line).strip()


def _whole(text: str) -> str:
    """Names with a capital in the middle are looked up before they are split into words."""
    return re.sub(r"\b[A-Z][a-z]+[A-Z][A-Za-z]*\b", lambda m: m[0].lower() if m[0].lower() in dictionary() else m[0], text)
