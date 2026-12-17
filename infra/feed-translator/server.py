"""Internal Vietnamese and English translator."""

import json
import re
import unicodedata
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import BoundedSemaphore

import ctranslate2
import sentencepiece

models = {}
for target, folder in (("en", "vi-en"), ("vi", "en-vi")):
    tokenizer = sentencepiece.SentencePieceProcessor(model_file=f"/opt/{folder}/sentencepiece.model")
    translator = ctranslate2.Translator(f"/opt/{folder}/model", compute_type="int8", inter_threads=2, intra_threads=2)
    models[target] = tokenizer, translator
workers = BoundedSemaphore(2)
literal = re.compile(
    r"(\r\n|\r|\n|(?:https?://|www\.)[^\s<>]+|[\w.+%-]+@[\w.-]+\.\w{2,}|"
    r"\[[A-Z0-9_-]+\]|(?<!\w)(?:\+?\d[ .-]?){8,}\d(?!\w))"
)
sentence_break = re.compile(r"(?<=[.!?])([ \t]+)")


def prose_chunks(text, tokenizer):
    tokens = tokenizer.encode(unicodedata.normalize("NFC", text), out_type=str)
    if len(tokens) <= 72:
        yield text, tokens
        return
    # Keep the separator outside the model and split again if either half is long.
    middle = len(text) // 2
    gap = re.search(r"\s+", text[middle:])
    start = middle + gap.start() if gap else middle
    end = middle + gap.end() if gap else middle
    yield from prose_chunks(text[:start], tokenizer)
    if end > start:
        yield text[start:end], []
    yield from prose_chunks(text[end:], tokenizer)


@lru_cache(maxsize=512)
def translate(text, target):
    tokenizer, translator = models[target]
    parts = []
    jobs = {}
    for index, segment in enumerate(literal.split(text)):
        if index % 2:
            parts.append(segment)
            continue
        for sentence in sentence_break.split(segment):
            core = sentence.strip()
            if not any(char.isalpha() for char in core):
                parts.append(sentence)
                continue
            start = len(sentence) - len(sentence.lstrip())
            parts.append(sentence[:start])
            for chunk, tokens in prose_chunks(core, tokenizer):
                if tokens and any(char.isalpha() for char in chunk):
                    jobs.setdefault(tuple(tokens), []).append(len(parts))
                parts.append(chunk)
            parts.append(sentence[start + len(core):])
    if jobs:
        results = translator.translate_batch(
            list(jobs), max_batch_size=24, beam_size=2,
            max_input_length=0, max_decoding_length=140, replace_unknowns=True,
        )
        for positions, result in zip(jobs.values(), results, strict=True):
            # The model can generate a literal SentencePiece word marker.
            value = tokenizer.decode(result.hypotheses[0]).replace("▁", " ").strip()
            if not value:
                raise ValueError("Empty translation")
            for index in positions:
                parts[index] = value
    return "".join(parts)


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        if self.path != "/translate":
            self.reply(404, {"error": "Not found"})
            return
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 1 <= size <= 24576:
                raise ValueError("Invalid body length")
            payload = json.loads(self.rfile.read(size))
            text = payload.get("text") if isinstance(payload, dict) else None
            if not isinstance(text, str) or not text.strip() or len(text) > 3000:
                raise ValueError("Invalid post")
            target = payload.get("locale", "en")
            if target not in ("vi", "en"):
                raise ValueError("Invalid locale")
        except (ValueError, UnicodeError):
            self.reply(400, {"error": "Invalid post"})
            return
        if not workers.acquire(timeout=12):
            self.reply(503, {"error": "Translation is busy"})
            return
        try:
            value = translate(text, target)
        except Exception:
            self.reply(502, {"error": "Could not translate the post"})
            return
        finally:
            workers.release()
        self.reply(200, {"text": value})


if __name__ == "__main__":
    ThreadingHTTPServer(("", 8090), Handler).serve_forever()
