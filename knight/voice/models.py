"""The networks for hearing and speaking: where they come from, and proof that they are the right ones."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

_FACE = "https://huggingface.co"


@dataclass(frozen=True)
class Model:
    """A file in the models folder."""

    path: str
    url: str
    size: int
    sha256: str


PARAKEET = f"{_FACE}/istupakov/parakeet-tdt-0.6b-v2-onnx/resolve/13288b36e8b7a7e90d46f10cae60d9c5ec7b1d45"
KOKORO = f"{_FACE}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231"
SILERO = f"{_FACE}/onnx-community/silero-vad/resolve/e71cae966052b992a7eca6b17738916ce0eca4ec"

# fmt: off
MODELS: tuple[Model, ...] = (
    Model("hearing/encoder-model.int8.onnx", f"{PARAKEET}/encoder-model.int8.onnx", 636386400, "4aa078000b297e76b2620d1d07becfb1fd612971845fd3e27fcca35e9114d89d"),
    Model("hearing/decoder_joint-model.int8.onnx", f"{PARAKEET}/decoder_joint-model.int8.onnx", 9716793, "097d6c656ab40d266b8030c369a4d836934cb7f3aaea7b8827a37784a1b6ee19"),
    Model("hearing/nemo128.onnx", f"{PARAKEET}/nemo128.onnx", 138778, "52a876971ab68a567d3654ae5790234601146ca2808381204e00fdc5b99a3c07"),
    Model("hearing/vocab.txt", f"{PARAKEET}/vocab.txt", 9384, "ec182b70dd42113aff6c5372c75cac58c952443eb22322f57bbd7f53977d497d"),
    Model("hearing/config.json", f"{PARAKEET}/config.json", 221, "eaab520009b972fb278a2ecdadb80661031aac7d14cda8b23b6a89eefe1ddd1c"),
    Model("hearing/silero_vad.onnx", f"{SILERO}/onnx/model.onnx", 2243022, "a4a068cd6cf1ea8355b84327595838ca748ec29a25bc91fc82e6c299ccdc5808"),
    Model("speaking/kokoro.onnx", f"{KOKORO}/onnx/model_quantized.onnx", 92361116, "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478"),
    Model("speaking/bm_george.bin", f"{KOKORO}/voices/bm_george.bin", 522240, "c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc"),
    Model("speaking/tokenizer.json", f"{KOKORO}/tokenizer.json", 3497, "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34"),
)
# fmt: on


def missing(folder: Path) -> list[Model]:
    """Files that are absent or incomplete. Contents are checked once, when they are downloaded."""
    return [m for m in MODELS if not (f := folder / m.path).is_file() or f.stat().st_size != m.size]
