import subprocess, os
O='/tmp/rec/out'; N='/tmp/rec/narr'; B='/tmp/rec/build'
os.makedirs(B,exist_ok=True)
def dur(p): return float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',p]).decode())
segs=[('s1-home',1.5,'n1'),('s2-sample',1.5,'n2'),('s3-revive',1.5,'n3'),('s4-python',1.4,'n4'),('s5-ritual',None,'n5'),('s6-actions',1.5,'n6'),('s7-kiro',1.8,'n7'),('s8-end',1.0,'n8')]
def run(args): subprocess.run(['ffmpeg','-loglevel','error','-y']+args,check=True)
parts=[];parts_nv=[]
for name,sp,n in segs:
    src=f'{O}/{name}.webm'; d=dur(src)
    if name=='s5-ritual':
        fc=("[0:v]split=3[a][b][c];"
            "[a]trim=0:14,setpts=PTS-STARTPTS[a1];"
            "[b]trim=14:%f,setpts=(PTS-STARTPTS)/7[b1];"
            "[c]trim=%f:%f,setpts=PTS-STARTPTS[c1];"
            "[a1][b1][c1]concat=n=3:v=1:a=0,fps=30,scale=1280:720,format=yuv420p[v]")%(d-9,d-9,d)
    else:
        fc=f"[0:v]setpts=PTS/{sp},fps=30,scale=1280:720,format=yuv420p[v]"
    vid=f'{B}/{name}.v.mp4'
    run(['-i',src,'-filter_complex',fc,'-map','[v]','-c:v','libx264','-crf','20','-preset','medium',vid])
    T=dur(vid); a=dur(f'{N}/{n}.aiff')
    print(name,'video',round(T,1),'narration',round(a,1),'OK' if a+0.5<=T else 'NARRATION TOO LONG')
    if a+0.5>T:
        # hold the last frame so the voice fits
        extra=a+0.9-T
        run(['-i',vid,'-vf',f'tpad=stop_mode=clone:stop_duration={extra}','-c:v','libx264','-crf','20',vid+'.x.mp4']); os.replace(vid+'.x.mp4',vid); T=dur(vid)
    full=f'{B}/{name}.mp4'
    run(['-i',vid,'-i',f'{N}/{n}.aiff','-filter_complex',f'[1:a]adelay=400|400,apad,aresample=44100[a]','-map','0:v','-map','[a]','-t',str(T),'-c:v','copy','-c:a','aac','-b:a','128k',full])
    nv=f'{B}/{name}.nv.mp4'
    run(['-i',vid,'-f','lavfi','-i','anullsrc=r=44100:cl=stereo','-t',str(T),'-map','0:v','-map','1:a','-c:v','copy','-c:a','aac','-b:a','64k',nv])
    parts.append(full);parts_nv.append(nv)
for lst,out in ((parts,'reap-demo.mp4'),(parts_nv,'reap-demo-captions-only.mp4')):
    open(f'{B}/list.txt','w').write(''.join(f"file '{p}'\n" for p in lst))
    run(['-f','concat','-safe','0','-i',f'{B}/list.txt','-c','copy','-movflags','+faststart',f'{B}/{out}'])
    print(out,round(dur(f'{B}/{out}'),1),'s')
