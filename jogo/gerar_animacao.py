import math, random, subprocess, os, shutil, glob
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W=H=480; FPS=24
VERDE=(50,117,61); VERDE2=(30,84,42); CREME=(255,248,230); OURO=(255,196,40); VERM=(226,68,68); AZUL=(60,140,230); ROSA=(240,120,170)
def fonte(sz, bold=True):
    for p in ["/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf","/usr/share/fonts/truetype/google-fonts/ofl/opensans/OpenSans[wdth,wght].ttf"]:
        if os.path.exists(p): return ImageFont.truetype(p, sz)
    return ImageFont.load_default()
import numpy as np
RAIZ=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..")
def carregar_logo(alt=175):
    im=Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"logo-animacao.png")).convert("RGBA")
    im=im.crop(im.getchannel("A").getbbox())          # tira a margem transparente
    return im.resize((int(im.width*alt/im.height),alt), Image.LANCZOS)
LOGO=carregar_logo(180)
def logo_giro(angulo, t):
    c=abs(math.cos(angulo)); w=max(3,int(LOGO.width*c)); l=LOGO.resize((w,LOGO.height), Image.BILINEAR)
    # brilho que varre o logo (faixa branca diagonal limitada ao desenho)
    band=Image.new("L",l.size,0); bd=ImageDraw.Draw(band); pos=((t*1.1)%1.6-0.3)*(l.width+l.height)
    bd.polygon([(pos-30,0),(pos+10,0),(pos+10-l.height,l.height),(pos-30-l.height,l.height)],fill=170)
    sh=Image.new("RGBA",l.size,(255,255,255,0)); sh.putalpha(Image.fromarray((np.asarray(band).astype(int)*np.asarray(l.split()[3]).astype(int)//255).astype("uint8")))
    l=l.copy(); l.alpha_composite(sh); return l
def faiscas(d, cx, cy, t, n=9):
    for k in range(n):
        ph=k*1.37; r=135+25*math.sin(ph*3); a=ph+t*1.3
        x=cx+math.cos(a)*r*1.0; y=cy+math.sin(a)*r*0.78
        tam=6+7*abs(math.sin(t*5+ph*4))
        d.polygon([(x,y-tam*1.6),(x+tam*0.35,y-tam*0.35),(x+tam*1.6,y),(x+tam*0.35,y+tam*0.35),(x,y+tam*1.6),(x-tam*0.35,y+tam*0.35),(x-tam*1.6,y),(x-tam*0.35,y-tam*0.35)],fill=(255,244,190,230))
F_G=fonte(54); F_M=fonte(30); F_P=fonte(22)
def ease(t): t=max(0,min(1,t)); return 1-(1-t)**3
def bg(d, t):
    d.rectangle([0,0,W,H], fill=VERDE)
    for i in range(8):  # raios suaves
        a=i*math.pi/4+t*0.4
        d.polygon([(W/2,H*0.62),(W/2+math.cos(a-0.12)*600,H*0.62+math.sin(a-0.12)*600),(W/2+math.cos(a+0.12)*600,H*0.62+math.sin(a+0.12)*600)], fill=VERDE2)
def caixa(img, d, cx, cy, tampa_up, tilt, ganhou_luz, meio=None, tampa_dx=0):
    # corpo
    w=170; h=120
    x0,x1=cx-w/2,cx+w/2; y0,y1=cy,cy+h
    if ganhou_luz>0:  # luz saindo
        glow=Image.new("RGBA",(W,H),(0,0,0,0)); g=ImageDraw.Draw(glow)
        r=int(40+ganhou_luz*170)
        g.ellipse([cx-r,cy-r*0.9,cx+r,cy+r*0.9], fill=(255,230,120,int(150*ganhou_luz)))
        glow=glow.filter(ImageFilter.GaussianBlur(22)); img.alpha_composite(glow)
        d=ImageDraw.Draw(img)
    if meio: meio(img)
    d=ImageDraw.Draw(img)
    d.rounded_rectangle([x0,y0,x1,y1], 10, fill=VERM)
    d.rectangle([cx-14,y0,cx+14,y1], fill=OURO)
    # tampa
    ty=y0-34-tampa_up
    ang=tilt
    lid=Image.new("RGBA",(220,80),(0,0,0,0)); ld=ImageDraw.Draw(lid)
    ld.rounded_rectangle([10,22,210,66], 10, fill=(240,90,90)); ld.rectangle([96,22,124,66], fill=OURO)
    ld.ellipse([70,0,110,34], outline=OURO, width=8); ld.ellipse([110,0,150,34], outline=OURO, width=8)
    lid=lid.rotate(ang, resample=Image.BICUBIC, expand=True)
    img.alpha_composite(lid, (int(cx-lid.width/2+tampa_dx), int(ty-lid.height/2+40))) if -300<ty<H+50 and abs(tampa_dx)<330 else None
    return ImageDraw.Draw(img)
def texto_central(d, s, y, f, cor, sombra=True):
    bb=d.textbbox((0,0),s,font=f); x=(W-(bb[2]-bb[0]))/2
    if sombra: d.text((x+2,y+3),s,font=f,fill=(0,0,0,90))
    d.text((x,y),s,font=f,fill=cor)
def estrela(d, x, y, r, cor):
    pts=[]
    for i in range(10):
        a=-math.pi/2+i*math.pi/5; rr=r if i%2==0 else r*0.45
        pts.append((x+math.cos(a)*rr,y+math.sin(a)*rr))
    d.polygon(pts, fill=cor)
random.seed(7)
conf=[(random.uniform(-1,1), random.uniform(1.4,3.2), random.choice([OURO,ROSA,AZUL,CREME,VERM]), random.uniform(0,6.28), random.randint(5,10)) for _ in range(70)]
def gerar(nome, ganhou, linha1="Você ganhou desconto", linha2="na próxima compra!"):
    dest=f"fr_{nome}"; shutil.rmtree(dest, ignore_errors=True); os.makedirs(dest)
    total=int(FPS*(5.6 if ganhou else 4.2))
    for f in range(total):
        t=f/FPS
        img=Image.new("RGBA",(W,H)); d=ImageDraw.Draw(img); bg(d,t)
        cx,cy=W/2,250
        if t<1.0:   # balança
            tilt=math.sin(t*26)*7*(0.4+t); dx=math.sin(t*26)*6*t
            d=caixa(img,d,cx+dx,cy+10,0,tilt*0.4,0)
            texto_central(d,"Abrindo a caixa...",60,F_M,CREME)
        elif t<1.5: # tampa voa
            u=ease((t-1.0)/0.5)
            d=caixa(img,d,cx,cy+10,u*90,u*38,u if ganhou else 0.15*u)
            if ganhou: texto_central(d,"Abrindo a caixa...",60,F_M,CREME)
        else:
            u=ease((t-1.5)/0.6)
            def meio(im, t=t):
                if not ganhou: return
                tt=t-1.5; sub=ease(tt/0.9)
                ang=2*math.pi*2.5*ease(min(1,tt/2.9))          # gira 2,5 voltas e desacelera
                ang=ang if tt<2.9 else 2*math.pi*2.5+math.pi*0 # termina de frente? 2,5 voltas = de costas; ajusta abaixo
                ang=2*math.pi*3*ease(min(1,tt/2.9))            # 3 voltas: termina de frente
                cyl=290-sub*118
                pulso=0.65+0.35*math.sin(t*6)
                g=Image.new("RGBA",(W,H),(0,0,0,0)); gd=ImageDraw.Draw(g); R=int(120+25*pulso)
                gd.ellipse([cx-R,cyl-R,cx+R,cyl+R],fill=(255,252,225,int(110*sub*pulso+30*sub)))
                g=g.filter(ImageFilter.GaussianBlur(26)); im.alpha_composite(g)
                l=logo_giro(ang,t); im.alpha_composite(l,(int(cx-l.width/2),int(cyl-l.height/2)))
                faiscas(ImageDraw.Draw(im),cx,cyl,t) if sub>0.5 else None
            if ganhou:   # a tampa sai voando para o lado e libera o logo
                tt=t-1.5; d=caixa(img,d,cx,cy+10,90+tt*520,38+tt*260,0.45,meio,tampa_dx=tt*330)
            else: d=caixa(img,d,cx,cy+10,90+(t-1.5)*8,38,0.15,meio)
            if ganhou:
                pass
                p=ease((t-1.9)/0.5)
                if p>0:
                    s="PRÊMIO!"; texto_central(d,s,16-int((1-p)*20),F_G,CREME)
                    texto_central(d,linha1,386,fonte(29),OURO); texto_central(d,linha2,420,fonte(29),OURO)
            else:
                # fumacinha e carinha triste
                fum=Image.new("RGBA",(W,H),(0,0,0,0)); fd=ImageDraw.Draw(fum)
                for k in range(6):
                    tt=(t-1.5)*1.0+k*0.18
                    r=14+tt*20; y=cy-10-tt*60; x=cx+math.sin(tt*5+k)*30
                    fd.ellipse([x-r,y-r,x+r,y+r], fill=(235,245,235,max(0,int(120-tt*40))))
                fum=fum.filter(ImageFilter.GaussianBlur(5)); img.alpha_composite(fum); d=ImageDraw.Draw(img)
                texto_central(d,"Vazia desta vez",60,F_G if False else fonte(44),CREME)
                texto_central(d,"Toda compra dá nova chance!",400,F_P,OURO)
        # marca
        texto_central(d,"FARMANUTRI",448,F_P,CREME,False) if not ganhou else None if t>=1.2 or True else None
        img.convert("RGB").save(f"{dest}/f{f:04d}.png")
    out=f"{nome}.mp4"
    subprocess.run(["ffmpeg","-y","-loglevel","error","-framerate",str(FPS),"-i",f"{dest}/f%04d.png","-vf","format=yuv420p","-c:v","libx264","-profile:v","baseline","-level","3.0","-crf","30","-preset","slow","-movflags","+faststart","-an","_mudo.mp4"],check=True)
    import gerar_som; gerar_som.gerar_wav(ganhou,"_som.wav",total/FPS)   # trilha sonora sintetizada
    subprocess.run(["ffmpeg","-y","-loglevel","error","-i","_mudo.mp4","-i","_som.wav","-c:v","copy","-c:a","aac","-b:a","64k","-ar","44100","-ac","1","-shortest","-movflags","+faststart",out],check=True)
    os.remove("_mudo.mp4"); os.remove("_som.wav")
    shutil.rmtree(dest, ignore_errors=True)
    print(out, os.path.getsize(out)//1024,"KB")
import sys
if len(sys.argv)>1:   # python gerar_animacao.py 5 10 ...  -> ganhou-5.mp4, ganhou-10.mp4 (desconto de X%)
    for x in sys.argv[1:]:
        gerar(f"ganhou-{x}", True, f"Você ganhou desconto de {x}%", "na próxima compra!")
else:
    gerar("ganhou",True); gerar("vazia",False)
