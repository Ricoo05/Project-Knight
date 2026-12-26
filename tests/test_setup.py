"""The setup: downloads that stop, arrive damaged or continue, and the shortcut."""

from __future__ import annotations

import hashlib
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from knight.setup import shortcut, work
from knight.voice.models import Model

BODY = bytes(range(256)) * 9000
SUM = hashlib.sha256(BODY).hexdigest()


class Server(ThreadingHTTPServer):
    ranges = True
    #: The connection breaks after so many bytes.
    stop = 0
    busy = False
    asked: list[str]


class Handler(BaseHTTPRequestHandler):
    server: Server

    def do_GET(self) -> None:
        wish = self.headers.get("Range", "")
        self.server.asked.append(wish)
        if self.server.busy:
            self.send_error(503)
            return
        first = int(wish.removeprefix("bytes=").rstrip("-") or 0) if self.server.ranges else 0
        body = BODY[first:]
        self.send_response(206 if first else 200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body[: self.server.stop or None])

    def log_message(self, *_: object) -> None:
        pass


@pytest.fixture
def server(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Server]:
    monkeypatch.setattr(work, "MODELS", tmp_path)
    s = Server(("127.0.0.1", 0), Handler)
    s.asked = []
    threading.Thread(target=s.serve_forever, args=(0.02,), daemon=True).start()
    yield s
    s.shutdown()
    s.server_close()


def model(server: Server, checksum: str = SUM) -> Model:
    return Model("hearing/ear.onnx", f"http://127.0.0.1:{server.server_port}/ear.onnx", len(BODY), checksum)


def test_a_download_reports_its_way(server: Server, tmp_path: Path) -> None:
    seen: list[float] = []
    work.Setup(lambda part, share, words: seen.append(share or 0))._download(model(server), 0, len(BODY) * 2)
    assert (tmp_path / "hearing/ear.onnx").read_bytes() == BODY
    assert seen == sorted(seen)
    assert seen[-1] == 0.5


def test_a_broken_connection_is_picked_up_again(server: Server, tmp_path: Path) -> None:
    server.stop = 700_000
    work.Setup(lambda *_: None)._download(model(server), 0, 1)
    assert server.asked == [f"bytes={n}-" for n in range(0, len(BODY), 700_000)]
    assert (tmp_path / "hearing/ear.onnx").read_bytes() == BODY


def test_the_next_setup_continues_after_the_last_byte(server: Server, tmp_path: Path) -> None:
    part = tmp_path / "hearing/ear.onnx.part"
    part.parent.mkdir()
    part.write_bytes(BODY[:900_000])
    work.Setup(lambda *_: None)._download(model(server), 0, 1)
    assert server.asked == ["bytes=900000-"]
    assert (tmp_path / "hearing/ear.onnx").read_bytes() == BODY
    assert not part.exists()


def test_a_server_that_cannot_continue_starts_again(server: Server, tmp_path: Path) -> None:
    server.ranges = False
    part = tmp_path / "hearing/ear.onnx.part"
    part.parent.mkdir()
    part.write_bytes(BODY[:5000])
    work.Setup(lambda *_: None)._download(model(server), 0, 1)
    assert (tmp_path / "hearing/ear.onnx").read_bytes() == BODY


def test_a_damaged_file_is_never_used(server: Server, tmp_path: Path) -> None:
    with pytest.raises(work.Problem, match="damaged"):
        work.Setup(lambda *_: None)._download(model(server, "0" * 64), 0, 1)
    assert list((tmp_path / "hearing").iterdir()) == []


def test_cancelling_keeps_what_has_arrived(server: Server, tmp_path: Path) -> None:
    setup = work.Setup(lambda *_: setup.cancelled.set())
    with pytest.raises(work.Cancelled):
        setup._download(model(server), 0, 1)
    assert 0 < (tmp_path / "hearing/ear.onnx.part").stat().st_size < len(BODY)
    assert not (tmp_path / "hearing/ear.onnx").exists()


def test_it_gives_up_with_words_when_nothing_arrives(server: Server, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(work, "PAUSE", 0.0)
    server.busy = True
    with pytest.raises(work.Problem, match="continues from there"):
        work.Setup(lambda *_: None)._download(model(server), 0, 1)
    assert len(server.asked) == work.TRIES


def test_new_requirements_ask_for_the_setup_again(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    home = tmp_path / "python"
    home.mkdir()
    (home / "python.exe").touch()
    environment = tmp_path / ".venv"
    (environment / "Scripts").mkdir(parents=True)
    (environment / "Scripts/pythonw.exe").touch()
    (environment / "pyvenv.cfg").write_text(f"home = {home}\nversion = 3.13\n", "utf8")
    wishes = tmp_path / "requirements.txt"
    wishes.write_text("numpy==1", "utf8")
    monkeypatch.setattr(work, "ENVIRONMENT", environment)
    monkeypatch.setattr(work, "STAMP", environment / "knight.txt")
    monkeypatch.setattr(work, "REQUIREMENTS", wishes)
    assert not work.ready()
    work.STAMP.write_text(work.stamp(), "utf8")
    assert work.ready()
    wishes.write_text("numpy==2", "utf8")
    assert not work.ready()
    wishes.write_text("numpy==1", "utf8")
    # Python itself was removed or replaced.
    (home / "python.exe").unlink()
    assert not work.ready()


def test_a_shortcut_of_somebody_else_stays(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    first, second = (tmp_path / name for name in shortcut.NAMES)
    assert shortcut.create(tmp_path)
    old = first.read_bytes()
    assert shortcut.create(tmp_path)
    assert not second.exists()
    monkeypatch.setattr(shortcut, "ROOT", tmp_path / "another-place")
    assert shortcut.create(tmp_path)
    assert first.read_bytes() == old
    new = second.read_bytes()
    monkeypatch.setattr(shortcut, "ROOT", tmp_path / "a-third-place")
    assert not shortcut.create(tmp_path)
    assert (first.read_bytes(), second.read_bytes()) == (old, new)


def test_the_shortcut_does_not_wait_for_the_voice(monkeypatch: pytest.MonkeyPatch) -> None:
    done: list[str] = []
    monkeypatch.setattr(work, "ready", lambda: True)
    monkeypatch.setattr(work.shortcut, "create", lambda: done.append("shortcut"))
    monkeypatch.setattr(work.Setup, "_networks", lambda self, wanted: done.append("voice"))
    monkeypatch.setattr(work.Setup, "_practise", lambda self: done.append("lines"))
    work.Setup(lambda *_: None).run(voice=True, link=True)
    assert done == ["shortcut", "voice", "lines"]
