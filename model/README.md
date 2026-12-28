# Phrase model

The `.onnx` files and `tokens.txt` are the int8 version of
`sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01` from
[k2-fsa/sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/kws-models)
(Apache License 2.0).

`keywords.txt` lists the phrases. Each line is a phrase split into the model's
word pieces, then `:boost`, `#threshold` (lower = easier to trigger) and
`@label`, which `src/decide.js` turns into an action. The unusual spellings are
there because the model often hears "deafen" as "deaf in" or "deaf and". Lines
labelled `@ignore` and `@defend_me` are look-alikes, listed so they don't get
mistaken for "deafen me".
