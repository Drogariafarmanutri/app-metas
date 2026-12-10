import math, random, subprocess, os, shutil, glob
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W=H=480; FPS=24
VERDE=(50,117,61); VERDE2=(30,84,42); CREME=(255,248,230); OURO=(255,196,40); VERM=(226,68,68); AZUL=(60,140,230); ROSA=(240,120,170)
def fonte(sz, bold=True):
    for p in ["/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf","/usr/share/fonts/truetype/google-fonts/ofl/opensans/OpenSans[wdth,wght].ttf"]:
        if os.path.exists(p): return ImageFont.truetype(p, sz)
    return ImageFont.load_default()
F_G=fonte(54); F_M=fonte(30); F_P=fonte(22)
def ease(t): t=max(0,min(1,t)); return 1-(1-t)**3
def bg(d, t):
    d.rectangle([0,0,W,H], fill=VERDE)
    for i in range(8):  # raios suaves
        a=i*math.pi/4+t*0.4
        d.polygon([(W/2,H*0.62),(W/2+math.cos(a-0.12)*600,H*0.62+math.sin(a-0.12)*600),(W/2+math.cos(a+0.12)*600,H*0.62+math.sin(a+0.12)*600)], fill=VERDE2)
def caixa(img, d, cx, cy, tampa_up, tilt, ganhou_luz):
    # corpo
    w=170; h=120
    x0,x1=cx-w/2,cx+w/2; y0,y1=cy,cy+h
    if ganhou_luz>0:  # luz saindo
        glow=Image.new("RGBA",(W,H),(0,0,0,0)); g=ImageDraw.Draw(glow)
        r=int(40+ganhou_luz*170)
        g.ellipse([cx-r,cy-r*0.9,cx+r,cy+r*0.9], fill=(255,230,120,int(150*ganhou_luz)))
        glow=glow.filter(ImageFilter.GaussianBlur(22)); img.alpha_composite(glow)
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
    img.alpha_composite(lid, (int(cx-lid.width/2), int(ty-lid.height/2+40)))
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
def gerar(nome, ganhou):
    dest=f"fr_{nome}"; shutil.rmtree(dest, ignore_errors=True); os.makedirs(dest)
    total=int(FPS*4.2)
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
            d=caixa(img,d,cx,cy+10,90+ (t-1.5)*8,38,(1.0 if ganhou else 0.15))
            if ganhou:
                # troféu/estrela subindo
                sy=cy-20-u*90
                estrela(d,cx,sy,52+8*math.sin(t*8),OURO); estrela(d,cx,sy,30,(255,236,150))
                for (vx,vy,cor,ph,sz) in conf:
                    tt=t-1.5
                    x=cx+vx*170*tt+math.sin(ph+tt*5)*12; y=cy-30-vy*95*tt+ 190*tt*tt
                    if 0<=x<=W and y<H: d.rectangle([x,y,x+sz,y+sz*0.6], fill=cor)
                p=ease((t-1.9)/0.5)
                if p>0:
                    s="PRÊMIO!"; texto_central(d,s,60-int((1-p)*30)+0,F_G,CREME)
                    texto_central(d,"Você ganhou desconto!",398,F_M,OURO)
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
        texto_central(d,"FARMANUTRI",448,F_P,CREME,False) if t>=1.2 or True else None
        img.convert("RGB").save(f"{dest}/f{f:04d}.png")
    out=f"{nome}.mp4"
    subprocess.run(["ffmpeg","-y","-loglevel","error","-framerate",str(FPS),"-i",f"{dest}/f%04d.png","-vf","format=yuv420p","-c:v","libx264","-profile:v","baseline","-level","3.0","-crf","30","-preset","slow","-movflags","+faststart","-an",out],check=True)
    print(out, os.path.getsize(out)//1024,"KB")
gerar("ganhou",True); gerar("vazia",False)
