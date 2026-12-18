"""Build the web-only voice pack from a local, permissioned voice reference.
See the README for assets. Audio stays in the build directory. No requests are made here.
"""
from pathlib import Path
import base64, hashlib, json, wave, argparse, zlib
import numpy as np
import kaldi_native_fbank as kn

def features(path):
    with wave.open(str(path)) as f:
        assert f.getframerate() == 24000 and f.getnchannels() == 1 and f.getsampwidth() == 2
        a = np.frombuffer(f.readframes(f.getnframes()), dtype='<i2').astype(np.float32) / 32768.
    assert 24000 < len(a) < 240000
    a *= max(1, .1 / max(1.e-6, np.sqrt((a*a).mean())))
    frame = kn.FrameExtractionOptions()
    frame.samp_freq, frame.frame_length_ms, frame.frame_shift_ms = 24000, 42, 10
    frame.window_type = 'hanning'
    opts = kn.MelBanksOptions()
    opts.num_bins, opts.low_freq, opts.high_freq = 100, 0, 12000
    opts.is_librosa, opts.use_slaney_mel_scale, opts.norm = True, False, ''
    be = kn.MelBanks(opts, frame).get_matrix()
    cfg = kn.StftConfig(1024, 256, 1024, "hann", True)
    stft = kn.Stft(cfg).compute(a)
    amp = np.hypot(stft.real, stft.imag).reshape(-1,513)
    return (.1 * np.log(amp @ be.T + 1e-10)).astype('<f4').tobytes()

def lexicon(model):
    tokens = {k:int(v) for k,v in (line.split('\t') for line in (model/'tokens.txt').read_text().splitlines())}
    keys = dict((p,[tokens[p]]) for p in '.,!?; ')
    for line in (model/'lexicon.txt').read_text().splitlines():
        k,*parts = line.split()
        ids = [tokens[t] for t in parts if t in tokens]
        if ids and len(k) < 9:
            keys[k] = ids
    return keys

def main():
    parser=argparse.ArgumentParser()
    for key in ('model','vocos','reference','ort','out'):
        parser.add_argument('--'+key, type=Path, required=True)
    parser.add_argument('--text', required=True, help='phonetic transcript of the prompt')
    args=parser.parse_args()
    out = args.out
    out.mkdir(parents=True,exist_ok=True)
    files = {'runtime':args.ort/'ort.wasm.bundle.min.mjs','wasm':args.ort/'ort-wasm-simd-threaded.wasm',
             'encoder':args.model/'encoder.int8.onnx','decoder':args.model/'decoder.int8.onnx','synth':args.vocos,
             'reference':features(args.reference),'vocabulary':json.dumps([args.text,lexicon(args.model)],ensure_ascii=False,separators=(',',':')).encode()}
    manifest=[]
    for name, source in files.items():
        raw = source.read_bytes() if isinstance(source,Path) else source
        compressed=zlib.compress(raw,2)
        parts=[]
        for i in range(0,len(compressed),6*1024*1024):
            file=f'{name}-{len(parts)}.js'
            parts.append(file)
            code=b'globalThis.__bailiPart="'+base64.b64encode(compressed[i:i+6*1024*1024])+b'";\n'
            (out/file).write_bytes(code)
        manifest.append(dict(key=name,parts=parts,size=len(raw),sha=hashlib.sha256(raw).hexdigest()))
        print(name,len(raw),len(compressed),flush=True)
    (out/'pack.js').write_text('globalThis.__bailiPart='+json.dumps(manifest)+';\n')

if __name__ == '__main__':
    main()
