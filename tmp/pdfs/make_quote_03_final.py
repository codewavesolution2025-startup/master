from pathlib import Path
out=Path(r'D:\supply-chain\output\pdf\Devis_03_PLASTICS_TECHNOLOGY_SA.pdf')
W,H=595.28,841.89
ops=[]
NAVY=(.10,.22,.36); BLUE=(.13,.43,.79); PALE=(.94,.96,.98); GRID=(.76,.81,.87); WHITE=(1,1,1); DARK=(.13,.16,.20); GRAY=(.40,.45,.51)
def rgb(v): return ' '.join(f'{a:.3f}' for a in v)
def rect(x,y,w,h,fill=None,stroke=None,lw=.5):
    if fill: ops.append(rgb(fill)+' rg')
    if stroke: ops.append(f'{rgb(stroke)} RG {lw} w')
    ops.append(f'{x:.2f} {y:.2f} {w:.2f} {h:.2f} re '+('B' if fill and stroke else 'f' if fill else 'S'))
def line(x1,y1,x2,y2,col=GRID,lw=.5): ops.append(f'{rgb(col)} RG {lw} w {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S')
def txt(x,y,s,size=8,b=False,col=DARK):
    s=s.replace('\\','\\\\').replace('(','\\(').replace(')','\\)')
    ops.append(f'{rgb(col)} rg BT /{"F2" if b else "F1"} {size} Tf 1 0 0 1 {x:.2f} {y:.2f} Tm ({s}) Tj ET')
# header
rect(50,790,5,5,BLUE); txt(60,790,'CODE WAVE SOLUTIONS',15,True,NAVY)
txt(60,775,'Développement logiciel · Automatisation de la supply chain · Tests · Infrastructure',8.2,False,GRAY)
line(50,765,545,765,BLUE,1.3)
txt(55,734,'DEVIS N° 3',19,True,NAVY)
txt(55,716,'Installation et configuration réseau',9,False,BLUE)
# reference and date
meta=[('Référence','CWS-2026-003','Date d’émission','20/12/2026'),('Validité','30 jours','Devise','Dinar tunisien (DT)')]
widths=[75,180,85,155]
for r,row in enumerate(meta):
    y=674-r*22; x=50
    for i,w in enumerate(widths):
        rect(x,y,w,22,PALE if i in (0,2) else WHITE,GRID,.45)
        txt(x+6,y+7,row[i],7.1 if i in (0,2) else 7.6,i in (0,2),NAVY if i in (0,2) else DARK); x+=w
# Parties
txt(55,628,'1. Parties',11.5,True,NAVY)
left=50; top=612; cw=247.5; rowh=21; labelw=76
for bx,label in [(left,'Prestataire'),(left+cw,'Client')]: rect(bx,top-rowh,cw,rowh,NAVY,NAVY); txt(bx+7,top-15,label,8.5,True,WHITE)
party_rows=[('Raison sociale','CODE WAVE SOLUTIONS','Raison sociale','PLASTICS TECHNOLOGY SA (PLASTEC)'),('Adresse','Tunis, Tunisie','Activité','Fabrication de produits plastiques'),('Matricule fiscal','1850432/J/A/M/000','Matricule fiscal','307172/W/A/M/000')]
for i,row in enumerate(party_rows):
    y=top-rowh*(i+2); bg=PALE if i%2 else WHITE
    for side in range(2):
        bx=left+side*cw; lab=row[2*side]; val=row[2*side+1]
        rect(bx,y,labelw,rowh,bg,GRID,.45); rect(bx+labelw,y,cw-labelw,rowh,bg,GRID,.45)
        txt(bx+5,y+7,lab,7,True,NAVY)
        if val: txt(bx+labelw+6,y+7,val,7.1,False,DARK)
# items
text_y=490
txt(55,text_y,'2. Détail des articles et prestations',11.5,True,NAVY)
txt(55,text_y-17,'Montants exprimés en dinars tunisiens (DT), hors taxes.',7.5,False,GRAY)
cols=[29,210,40,58,79,79]; heads=['Lot','Désignation','Qté','Unité','P.U. HT (DT)','Total HT (DT)']
x0=50; y=446; hh=23; xx=x0
for w,lab in zip(cols,heads): rect(xx,y,w,hh,NAVY,WHITE,.4); txt(xx+4,y+8,lab,6.8,True,WHITE); xx+=w
rows=[
(1,['Fourniture switch Gigabit RJ45 16 ports'],1,'unité','600,000','600,000',30),
(2,['Fourniture prises RJ45 Cat 6'],17,'forfait','240,000','230,000',30),
(3,['Fournitures de câblage (350 m câble Cat 6, 100 m moulure,','10 cordons 0,5 m)'],1,'forfait','500,000','500,000',37),
(4,['Fourniture armoire réseau 19" murale 9U (usine)'],1,'unité','350,000','350,000',30),
(5,['Installation, brassage et configuration des switches, prises','RJ45 et moulures'],1,'forfait','900,000','900,000',37),
]
y-=hh
for i,(lot,desc,qty,unit,price,total,h) in enumerate(rows):
    y-=h; bg=PALE if i%2==0 else WHITE; xx=x0
    for w in cols: rect(xx,y,w,h,bg,GRID,.4); xx+=w
    txt(x0+10,y+h/2-2,str(lot),7.2,False,DARK)
    for k,line_text in enumerate(desc): txt(x0+34,y+h-12-k*10,line_text,7.0,False,DARK)
    xx=x0+29+210
    txt(xx+8,y+h/2-2,str(qty),7.0,False,DARK); xx+=40
    txt(xx+5,y+h/2-2,unit,6.8,False,DARK); xx+=58
    txt(xx+5,y+h/2-2,price,6.8,False,DARK); xx+=79
    txt(xx+5,y+h/2-2,total,6.8,False,DARK)
# totals block
x=315; y=230; w=230
rect(x,y,w,22,NAVY,NAVY); txt(x+7,y+7,'3. Récapitulatif financier',8.5,True,WHITE)
for i,(lab,val) in enumerate([('Total HT','2 580,000'),('TVA (19 %)','490,200'),('Timbre fiscal','1,000')]):
    yy=y-20*(i+1); rect(x,yy,w,20,PALE if i%2==0 else WHITE,GRID,.45); txt(x+7,yy+7,lab,7.8,False,DARK); txt(x+166,yy+7,val,7.8,False,DARK)
rect(x,y-102,w,24,NAVY,NAVY); txt(x+7,y-94,'Total TTC',8.7,True,WHITE); txt(x+157,y-94,'3 071,200',8.7,True,WHITE)
# amount in words and notes
line(50,125,545,125,GRID,.45)
txt(55,107,'Arrêté le présent devis à la somme de trois millions soixante et onze mille deux cents dinars tunisiens TTC.',7.1,False,DARK)
txt(55,86,'Offre valable 30 jours à compter de sa date d’émission.',7.1,False,GRAY)
# signature/acceptance boxes
rect(50,49,247.5,25,NAVY,NAVY); rect(297.5,49,247.5,25,NAVY,NAVY)
txt(60,58,'Pour CODE WAVE SOLUTIONS',7.4,True,WHITE); txt(308,58,'Bon pour accord, pour le client',7.4,True,WHITE)
rect(50,22,247.5,27,WHITE,GRID,.45); rect(297.5,22,247.5,27,WHITE,GRID,.45)
txt(60,32,'Hamdi AYADI · date, signature et cachet',6.8,False,GRAY); txt(308,32,'Nom, fonction, date, signature et cachet',6.8,False,GRAY)
# PDF assembly
content='\n'.join(ops).encode('cp1252')
objs=[b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W:.2f} {H:.2f}] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> /F2 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >> >> >> /Contents 4 0 R >>'.encode(),b'<< /Length '+str(len(content)).encode()+b' >>\nstream\n'+content+b'\nendstream']
with out.open('wb') as f:
    f.write(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'); offsets=[0]
    for i,obj in enumerate(objs,1): offsets.append(f.tell()); f.write(f'{i} 0 obj\n'.encode()+obj+b'\nendobj\n')
    xref=f.tell(); f.write(f'xref\n0 {len(objs)+1}\n0000000000 65535 f \n'.encode())
    for off in offsets[1:]: f.write(f'{off:010d} 00000 n \n'.encode())
    f.write(f'trailer\n<< /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
print(out)

