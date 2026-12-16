"""Build a local review reel from the actual input, object detections and a new render."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import cv2 as cv
import numpy as np

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("reference", type=Path)
parser.add_argument("study", type=Path)
parser.add_argument("render", type=Path)
parser.add_argument("out", type=Path)
parser.add_argument("--label", default="Reference")
args = parser.parse_args()
profile = json.loads((args.study / "style.json").read_text())
source = profile['source']
rows = json.loads((args.study / "objects.json").read_text())
with args.reference.open('rb') as file:
    digest = hashlib.sha256()
    for block in iter(lambda: file.read(1048576), b''):
        digest.update(block)
if digest.hexdigest() != source['sha256']:
    raise ValueError("Source digest differs from the measured reference")
if len(rows) < 2 or len(rows) != source['frames']:
    raise ValueError("Expected a video study with matching object observations")
cap = cv.VideoCapture(str(args.reference))
cap.set(cv.CAP_PROP_POS_FRAMES, source['startFrame'])
movie = cv.VideoCapture(str(args.render))
frames = int(movie.get(cv.CAP_PROP_FRAME_COUNT))
fps = movie.get(cv.CAP_PROP_FPS)
if frames < 2 or fps <= 0:
    raise ValueError("Expected an animated result")
w,h = source['raster']
ratio = min(330/w,576/h)
rw,rh = round(w*ratio), round(h*ratio)
white, mint, gray = (255,249,244), (194,230,74), (199,177,161)


def label(text, x, y, size=.64, ink=white):
    cv.putText(board, text, (x,y), cv.FONT_HERSHEY_SIMPLEX, size, ink, 1, cv.LINE_AA)


def read(stream):
    ok, frame = stream.read()
    if not ok:
        raise ValueError("Video ended before its advertised length")
    return frame


args.out.parent.mkdir(parents=True,exist_ok=True)
with subprocess.Popen(['ffmpeg','-loglevel','error','-n','-f','rawvideo','-pixel_format','bgr24',
                       '-video_size','1792x768','-framerate',str(fps),'-i','-','-pix_fmt','yuv420p',
                       '-c:v','libx264','-crf','16','-movflags','+faststart',str(args.out)],
                      stdin=subprocess.PIPE) as encoder:
    source_index = -1
    for i in range(frames):
        index = round(i/(frames-1)*(len(rows)-1))
        while source_index < index:
            ref = read(cap)
            source_index += 1
        board=np.full((768,1792,3),(42,24,15),np.uint8)
        label("STYLE LAB    /    OBJECT TRANSFER",34,44,.84)
        label("01    "+args.label,34,91,.64,mint)
        label("02    Inferred parts",394,91,.64,mint)
        label("03    New vector scene",736,91,.64,mint)
        x0,y0=34+(330-rw)//2,109+(576-rh)//2
        board[y0:y0+rh,x0:x0+rw]=cv.resize(ref,(rw,rh),interpolation=cv.INTER_AREA)
        board[109:685,736:1760]=cv.resize(read(movie),(1024,576),interpolation=cv.INTER_AREA)
        board[109:685,390:720]=(29,15,8)
        bodies=[o for o in rows[index] if o['role']=='compound']
        for obj in bodies:
            x,y,a,b=obj['box']
            x,y=int(390+(330-rw)/2+x*ratio),int(y0+y*ratio)
            a,b=round(a*ratio),round(b*ratio)
            cv.rectangle(board,(x,y),(x+a,y+b),gray,1)
            for u,v,r in obj['parts']:
                cv.circle(board,(int(x+u*a),int(y+v*b)),max(2,int(r*min(a,b)/2)),mint,1,cv.LINE_AA)
            label(str(len(obj['parts'])),x+a+3,y+12,.43)
        t=(source['startFrame']+index)/source['fps']
        label(f"{t:.2f} s   /   frame {source['startFrame']+index}",34,726,.61,gray)
        label(f"{len(bodies)} candidates",394,726,.61,gray)
        label(f"Frame {i} of {frames}    /    aligned by elapsed fraction",736,726,.61,gray)
        cv.line(board,(34,750),(34+round(1726*i/(frames-1)),750),mint,3)
        encoder.stdin.write(board.tobytes())
if encoder.returncode:
    raise SystemExit(encoder.returncode)
