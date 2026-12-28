# Credits

What Knight is built with, where it comes from, and under which licence. Texts are in [`licenses/`](licenses), or next to the files they belong to.

## In this repository

| What | Used for | Source | Licence |
|---|---|---|---|
| MediaPipe Tasks Vision 1.5.0 | Runs the vision networks | [google-ai-edge/mediapipe](https://github.com/google-ai-edge/mediapipe) | [Apache 2.0](licenses/Apache-2.0.txt), [notices](licenses/mediapipe-notice.txt) |
| Gesture Recognizer, Face Landmarker, Pose Landmarker Lite, EfficientDet-Lite0 | Finding hands, face, arms and objects | [MediaPipe models](https://ai.google.dev/edge/mediapipe/solutions/guide) by Google | [Apache 2.0](licenses/Apache-2.0.txt) |
| Three.js 0.188 | 3D drawing | [mrdoob/three.js](https://github.com/mrdoob/three.js) | [MIT](licenses/three.txt) |
| React 19.3 | Buttons and panels | [facebook/react](https://github.com/facebook/react) | [MIT](licenses/react.txt) |
| Zustand 5.1 | State of the interface | [pmndrs/zustand](https://github.com/pmndrs/zustand) | [MIT](licenses/zustand.txt) |
| Saira | All lettering | [Omnibus-Type/Saira](https://github.com/Omnibus-Type/Saira) | [SIL Open Font License 1.1](app/static/fonts/OFL.txt) |
| WebView2 SDK 1.0.4370.26 | Shows the page in a window | [Microsoft, NuGet](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26) | [Microsoft](vendor/webview2/WebView2.txt), [notices](vendor/webview2/WebView2-Notice.txt) |
| Pronunciation dictionary | British English for the voice | [misaki 0.9.4](https://github.com/hexgrad/misaki) by hexgrad, converted by `tools/lexicon.py` | [Apache 2.0](licenses/Apache-2.0.txt) |
| Element data | The periodic table | [PubChem](https://pubchem.ncbi.nlm.nih.gov/periodic-table/), National Library of Medicine, converted by `web/tools/elements.ts` | Public data |
| Coastlines | The small world map | [Natural Earth](https://www.naturalearthdata.com/) through [world-atlas 2.0.2](https://github.com/topojson/world-atlas), simplified by `web/tools/world.ts` | Public domain, [ISC](licenses/world-atlas.txt) |

The gauntlets, the suit, the helmet, the icons and the sounds were made for Knight.

The hand positions in `web/test/landmarks.json` were measured in the sample photographs of the MediaPipe documentation. The photographs are not included.

## Downloaded by the setup

| What | Used for | Source | Licence |
|---|---|---|---|
| Parakeet TDT 0.6B v2 by NVIDIA | Writes down speech | [istupakov/parakeet-tdt-0.6b-v2-onnx](https://huggingface.co/istupakov/parakeet-tdt-0.6b-v2-onnx), converted to ONNX from [nvidia/parakeet-tdt-0.6b-v2](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Silero VAD | Notices when somebody speaks | [onnx-community/silero-vad](https://huggingface.co/onnx-community/silero-vad), from [snakers4/silero-vad](https://github.com/snakers4/silero-vad) | MIT |
| Kokoro 82M, voice `bm_george` | Knight's voice | [onnx-community/Kokoro-82M-v1.0-ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX), from [hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) | Apache 2.0 |
| onnxruntime, onnx-asr, pythonnet, clr-loader, numpy, cffi, pycparser, protobuf, flatbuffers, packaging | Running the networks, talking to .NET | [PyPI](https://pypi.org/), exact versions in `requirements.txt` | MIT, MIT-0, BSD or Apache 2.0. Each package contains its licence. |

## Only with your own key

Dictation in Hindi and Gujarati and free requests use the API of [OpenAI](https://openai.com/policies/). Its terms apply.
