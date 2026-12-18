"""Build the optional private phrase library for immediate gestures.

No sample or phrase leaves this machine. The program needs the same voice
reference, transcription and local models as voicepack.py. Requires ffmpeg.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import base64
import json
import subprocess
import wave

import numpy as np
import sherpa_onnx as sh


def export_mp3(path, normalize=True):
    filters = ['-af', 'highpass=f=74,lowpass=f=10200,loudnorm=I=-18:TP=-1.5:LRA=11,aresample=24000'] if normalize else []
    mp3=path.with_suffix('.mp3')
    subprocess.run(['ffmpeg','-v','error','-y','-i',str(path),*filters,'-b:a','88k' if normalize else '112k',str(mp3)],check=True)
    return base64.b64encode(mp3.read_bytes()).decode('ascii')


def main():
    parser=argparse.ArgumentParser()
    for k in ('model','vocos','reference'):
        parser.add_argument('--'+k,required=True,type=Path)
    parser.add_argument('--text',required=True)
    parser.add_argument('--output',type=Path,default=Path(__file__).resolve().parents[1]/'web/assets')
    args=parser.parse_args()
    model=args.model
    with wave.open(str(args.reference)) as audio:
        if (audio.getframerate(),audio.getnchannels(),audio.getsampwidth())!=(24000,1,2):
            raise ValueError('Expected a 24 kHz mono 16-bit WAV')
        samples=np.frombuffer(audio.readframes(audio.getnframes()),dtype='<i2').astype(np.float32)/32768
    names=subprocess.check_output(['node',str(Path(__file__).with_name('voice_lines.mjs'))])
    phrases=json.loads(names)
    zip_voice=sh.OfflineTtsZipvoiceModelConfig(
        tokens=str(model/'tokens.txt'),encoder=str(model/'encoder.int8.onnx'),
        decoder=str(model/'decoder.int8.onnx'),vocoder=str(args.vocos),
        data_dir=str(model/'espeak-ng-data'),lexicon=str(model/'lexicon.txt'))
    conf=sh.OfflineTtsModelConfig(zipvoice=zip_voice,debug=False,num_threads=2)
    engine=sh.OfflineTts(sh.OfflineTtsConfig(model=conf))
    bank={}
    with TemporaryDirectory() as space:
        source=Path(space)/'sample.wav'
        source.write_bytes(args.reference.read_bytes())
        original=export_mp3(source,False)
        for i,line in enumerate(phrases):
            cfg=sh.GenerationConfig()
            cfg.speed=.88
            cfg.reference_audio=samples
            cfg.reference_sample_rate=24000
            cfg.reference_text=args.text
            cfg.num_steps=4
            result=engine.generate(line,cfg)
            if not len(result.samples):
                raise ValueError('No audio was generated for phrase '+str(i))
            path=Path(space)/'speech.wav'
            sh.write_wave(str(path),result.samples,result.sample_rate)
            bank[line]=export_mp3(path)
            print(i+1,'/',len(phrases),flush=True)
    args.output.mkdir(exist_ok=True,parents=True)
    for filename,key,value in [('baili-lines','lines',bank),('reference-audio','reference',original)]:
        out='// Private. Do not commit.\nexport const '+key+'='+json.dumps(value,ensure_ascii=False)+';\n'
        (args.output/(filename+'.js')).write_text(out,encoding='utf8')


if __name__=='__main__':
    main()
