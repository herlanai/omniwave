"""Private MLX worker. Only the explicit install command can access the Hub."""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import wave
from time import sleep
from tempfile import TemporaryDirectory
from http.client import HTTPException
from urllib.request import Request, urlopen

MODELS = {
    'asr': ('mlx-community/nemotron-3.5-asr-streaming-0.6b-8bit', '7279359e4481b5e9e185a318bd618e429c6d86cd'),
    'mt': ('netprojects/Hy-MT3-1.8B-MLX-4bit', 'a572655f84438b228263a278e4da57e79c3a3806'),
    'tts': ('mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-4bit', '08c72cad5e2fd0f41730c8bd1f28149585e46361'),
}
WEIGHTS = {
    'asr': (755598923, 'a64a4da048e7d28dde4cd4ff61ce59308a63314bb5563e73e06c24aae50ea941'),
    'mt': (1007776125, 'f97304e9768fff5052717965f787af81f3336beaabd01d731f20761f4cf6968b'),
    'tts': (1006772520, '4ab02a20be381700f6e73dbb5efdc424cadf9f1d0652cbffd662872ea41e296a'),
    'tts/speech_tokenizer': (682293092, '836b7b357f5ea43e889936a3709af68dfe3751881acefe4ecf0dbd30ba571258'),
}
root = Path(sys.argv[1])
models = {}


def fetch_weight(key, url, dest, size, digest, completed):
    # Use a stable temporary path so cancel, app restart and network changes
    # can all resume the same immutable revision. Verify before publication.
    part = dest.with_suffix('.part')
    if not dest.exists():
        for attempt in range(5):
            start = part.stat().st_size if part.exists() else 0
            if start == size:
                break
            try:
                req = Request(url, headers={'Range': f'bytes={start}-', 'Accept-Encoding': 'identity'})
                with urlopen(req, timeout=40) as res:
                    if res.status == 200:
                        start = 0
                    elif res.status != 206 or res.headers.get('Content-Range') != f'bytes {start}-{size-1}/{size}':
                        raise ValueError('unexpected range')
                    with part.open('ab' if start else 'wb') as out:
                        while start < size:
                            data = res.read(min(256 * 1024, size - start))
                            if not data:
                                raise OSError('unexpected end of file')
                            out.write(data)
                            start += len(data)
                            print(f'{key}:{(completed + start) // 1000000}', flush=True)
                break
            except (OSError, HTTPException):
                if attempt == 4:
                    raise
                sleep(1 + attempt)
    path = dest if dest.exists() else part
    with path.open('rb') as f:
        if path.stat().st_size != size or hashlib.file_digest(f, 'sha256').hexdigest() != digest:
            path.unlink()
            raise ValueError('invalid model checksum')
    if path == part:
        part.replace(dest)


def install():
    from huggingface_hub import snapshot_download
    completed = 0
    for key, (repo, revision) in MODELS.items():
        print(key, flush=True)
        snapshot_download(repo, revision=revision, local_dir=root / key,
                          ignore_patterns=['*.py', '*.safetensors', '.gitattributes'], max_workers=3)
        for folder, (size, digest) in WEIGHTS.items():
            if folder.split('/')[0] != key:
                continue
            dest = root / folder / 'model.safetensors'
            url = f'https://huggingface.co/{repo}/resolve/{revision}/{dest.relative_to(root / key)}'
            fetch_weight(key, url, dest, size, digest, completed)
            completed += size
    print('verify', flush=True)
    os.environ['HF_HUB_OFFLINE'] = '1'
    # Verify actual inference (including the speech tokenizer) before the
    # settings panel enables this backend. No user media enters this check.
    with TemporaryDirectory() as tmp:
        sample = Path(tmp) / 'check.wav'
        with wave.open(str(sample), 'wb') as f:
            f.setparams((1, 2, 16000, 0, 'NONE', ''))
            f.writeframes(bytes(32000))
        run('asr', str(sample))
    if len(base64.b64decode(run('tts', run('mt', 'Hello.')))) <= 44:
        raise ValueError('speech check failed')


def model(key):
    if key not in models:
        path = str(root / key)
        if key == 'asr':
            from mlx_audio.stt import load
            models[key] = load(path)
        elif key == 'tts':
            from mlx_audio.tts import load
            models[key] = load(path)
        elif key == 'mt':
            from mlx_lm import load
            models[key] = load(path, tokenizer_config={'trust_remote_code': False})
    return models[key]


def run(key, text, voice='Vivian'):
    engine = model(key)
    if key == 'asr':
        result = engine.generate(text, language='en-US', chunk_duration=2.0)
        return json.dumps({'segments': [
            {'start': s.start, 'end': s.end, 'text': s.text.strip()}
            for s in result.sentences if s.text.strip()
        ]}, ensure_ascii=False)
    if key == 'mt':
        from mlx_lm import generate
        mt, tokenizer = engine
        prompt = '将以下文本翻译为简体中文，注意只需要输出翻译后的结果，不要额外解释：\n\n' + text
        tokens = tokenizer.apply_chat_template(
            [{'role': 'user', 'content': prompt}], add_generation_prompt=True, tokenize=False)
        result = generate(mt, tokenizer, prompt=tokens, max_tokens=256).strip()
        if not result:
            raise ValueError('empty translation')
        return result
    if key == 'tts':
        import numpy as np
        buf = io.BytesIO()
        with wave.open(buf, 'wb') as wav:
            wav.setparams((1, 2, engine.sample_rate, 0, 'NONE', ''))
            for part in engine.generate(text=' '.join(text.split()), voice=voice,
                                        lang_code='chinese', max_tokens=min(300, 45 + len(text)*5)):
                samples = np.asarray(part.audio, dtype=np.float32)
                wav.writeframes((samples.clip(-1, 1) * 32767).astype('<i2').tobytes())
        return base64.b64encode(buf.getvalue()).decode('ascii')
    raise ValueError('invalid operation')


if __name__ == '__main__':
    if sys.argv[2] == 'install':
        install()
    else:
        os.environ['HF_HUB_OFFLINE'] = '1'
        output, sys.stdout = sys.stdout, sys.stderr
        for line in sys.stdin:
            try:
                req = json.loads(line)
                response = {'value': run(req['op'], req['text'], req.get('voice') or 'Vivian')}
            except Exception as exc:
                response = {'error': type(exc).__name__}
            print(json.dumps(response, ensure_ascii=False), file=output, flush=True)
