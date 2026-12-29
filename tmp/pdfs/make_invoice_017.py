from pathlib import Path
out=Path(r'D:\supply-chain\output\pdf\Facture_N017_PLASTIC_TECHNOLOGY.pdf')
W,H=595.28,841.89
NAVY=(.10,.22,.36); BLUE=(.13,.43,.79); PALE=(.94,.96,.98); GRID=(.76,.81,.87); WHITE=(1,1,1); DARK=(.13,.16,.20); GRAY=(.40,.45,.51)
pages=[]
def rgb(v): return ' '.join(f'{a:.3f}' for a in v)
def page(): return []
def rect(o,x,y,w,h,fill=None,stroke=None,lw=.5):
    if fill: o.append(rgb(fill)+' rg')
    if stroke: o.append(f'{rgb(stroke)} RG {lw} w')
    o.append(f'{x:.2f} {y:.2f} {w:.2f} {h:.2f} re '+('B' if fill and stroke else 'f' if fill else 'S'))
def line(o,x1,y1,x2,y2,col=GRID,lw=.5): o.append(f'{rgb(col)} RG {lw} w {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S')
def txt(o,x,y,s,size=8,b=False,col=DARK):
    s=s.replace('\\','\\\\').replace('(','\\(').replace(')','\\)')
    o.append(f'{rgb(col)} rg BT /{"F2" if b else "F1"} {size} Tf 1 0 0 1 {x:.2f} {y:.2f} Tm ({s}) Tj ET')
def header(o,subtitle='Installation et configuration réseau · Lot 2'):
    rect(o,50,790,5,5,BLUE); txt(o,60,790,'CODE WAVE SOLUTIONS',15,True,NAVY)
    txt(o,60,775,'Développement logiciel · Automatisation de la supply chain · Tests · Infrastructure',8.2,False,GRAY)
    line(o,50,765,545,765,BLUE,1.3)
    txt(o,55,734,'FACTURE N° N017',19,True,NAVY); txt(o,55,716,subtitle,9,False,BLUE)
def footer(o,num):
    line(o,50,35,545,35,GRID,.45)
    txt(o,55,22,'CODE WAVE SOLUTIONS · Tunis, Tunisie · MF : 1850432/J/A/M/000 · RIB : 12070000003303429528',6.2,False,NAVY)
    txt(o,525,22,str(num),6.2,False,NAVY)
def metadata(o,second=False):
    rows=[('Référence devis','Devis n° 2 · CWS-2026-002','Date','24/11/2026'),('Échéance','Selon conditions du devis','Devise','Dinar tunisien (DT)')]
    widths=[90,197,72,136]
    for r in range(2):
        y=674-r*22; x=50
        for i,w in enumerate(widths):
            rect(o,x,y,w,22,PALE if i in (0,2) else WHITE,GRID,.45)
            txt(o,x+6,y+7,rows[r][i],7.1 if i in (0,2) else 7.5,i in (0,2),NAVY if i in (0,2) else DARK); x+=w
def parties(o):
    txt(o,55,628,'1. Parties',11.5,True,NAVY)
    x=50; top=612; cw=247.5; rh=24; lw=76
    for bx,label in [(x,'Prestataire'),(x+cw,'Client')]: rect(o,bx,top-rh,cw,rh,NAVY,NAVY); txt(o,bx+7,top-16,label,8.5,True,WHITE)
    rows=[('Raison sociale','CODE WAVE SOLUTIONS','Raison sociale','PLASTIC TECHNOLOGY'),('Adresse','Tunis, Tunisie','Activité','Fabrication de produits plastiques'),('Matricule fiscal','1850432/J/A/M/000','Matricule fiscal','')]
    for r,row in enumerate(rows):
        y=top-rh*(r+2); bg=PALE if r%2 else WHITE
        for side in range(2):
            bx=x+side*cw; lab=row[2*side]; val=row[2*side+1]
            rect(o,bx,y,lw,rh,bg,GRID,.45); rect(o,bx+lw,y,cw-lw,rh,bg,GRID,.45)
            txt(o,bx+5,y+8,lab,7,True,NAVY)
            if val: txt(o,bx+lw+6,y+8,val,7.2,False,DARK)
def table(o,y,rows,subtotal_label,subtotal, widths=(28,253,38,45,65,66)):
    x=50; head=23; labels=['Lot','Désignation','Qté','Unité','P.U. HT (DT)','Total HT (DT)']; xx=x
    for w,l in zip(widths,labels): rect(o,xx,y,w,head,NAVY,WHITE,.4); txt(o,xx+4,y+8,l,6.8,True,WHITE); xx+=w
    yy=y-head
    for lot,desc_lines,qty,unit,price,total,h in rows:
        yy-=h; xx=x; bg=PALE if int((y-yy)/24)%2 else WHITE
        for w in widths: rect(o,xx,yy,w,h,bg,GRID,.4); xx+=w
        txt(o,x+8,yy+h/2-2,str(lot),7.2,False,DARK)
        for k,line_text in enumerate(desc_lines): txt(o,x+33,yy+h-12-k*10,line_text,6.75,False,DARK)
        txt(o,x+28+253+7,yy+h/2-2,str(qty),7.0,False,DARK)
        txt(o,x+28+253+38+4,yy+h/2-2,unit,6.7,False,DARK)
        txt(o,x+28+253+38+45+4,yy+h/2-2,price,6.7,False,DARK)
        txt(o,x+28+253+38+45+65+4,yy+h/2-2,total,6.7,False,DARK)
    yy-=20
    rect(o,x,yy,sum(widths),20,PALE,GRID,.45)
    txt(o,x+sum(widths)-215,yy+7,subtotal_label,7.2,True,NAVY)
    txt(o,x+sum(widths)-62,yy+7,subtotal,7.1,True,NAVY)
    return yy

# Page 1: client details and full itemized lines.
o=page(); header(o); metadata(o); parties(o)
txt(o,55,486,'2. Détail des articles et prestations',11.5,True,NAVY)
txt(o,55,466,'Montants exprimés en dinars tunisiens (DT), hors taxes.',7.5,False,GRAY)
txt(o,55,455,'Fourniture du matériel',9,True,NAVY)
materials=[
(1,['Switch PoE 16 ports (TP-Link TL-SG2218P)'],1,'unité','900,000','900,000',24),
(1,['Panneau de brassage Cat 6'],1,'unité','80,000','80,000',24),
(3,['Onduleur Eaton avec batterie d’extension, fourniture et','installation (autonomie cible 2 h selon charge)'],1,'unité','1 200,000','1 200,000',34),
(4,['Prises RJ45 Cat 6'],10,'unité','20,000','200,000',24),
(4,['Fournitures de câblage (câble Cat 6, moulure, cordons)'],1,'forfait','200,000','200,000',24),
]
y=427
bottom=table(o,y,materials,'Sous-total matériel HT','2 580,000')
txt(o,55,bottom-16,'Main-d’œuvre',9,True,NAVY)
labour=[
(1,['Installation, brassage et configuration du switch'],1,'forfait','1 000,000','1 000,000',24),
(2,['Installation et configuration de Windows Server'],1,'forfait','500,000','500,000',24),
(2,['Configuration du serveur : AD DS, DNS, DHCP, partage de','fichiers, sauvegardes et mises à jour'],1,'forfait','500,000','500,000',34),
(5,['Formatage, réinstallation et mise à niveau des postes de','travail'],10,'poste','80,000','800,000',34),
]
y=bottom-40
bottom2=table(o,y,labour,'Sous-total main-d’œuvre HT','2 800,000')
footer(o,1); pages.append(o)

# Page 2: complete financial recap and terms.
o=page(); header(o,'Récapitulatif financier et modalités de règlement'); metadata(o); txt(o,55,628,'3. Récapitulatif financier',11.5,True,NAVY)
xx=95; yy=592; ww=405
fin=[('Sous-total matériel HT','2 580,000'),('Sous-total main-d’œuvre HT','2 800,000'),('Total HT avant remise','5 380,000'),('Remise commerciale','- 758,992'),('Total HT net','4 621,008'),('TVA (19 %)','877,992'),('Timbre fiscal','1,000')]
for i,(lab,val) in enumerate(fin):
    y=yy-i*27; bg=PALE if i%2==0 else WHITE; rect(o,xx,y-27,ww,27,bg,GRID,.45)
    txt(o,xx+10,y-17,lab,8.2,i==4,NAVY if i==4 else DARK); txt(o,xx+330,y-17,val,8.2,i==4,NAVY if i==4 else DARK)
y=yy-7*27-31; rect(o,xx,y-32,ww,32,NAVY,NAVY)
txt(o,xx+10,y-20,'Total TTC à payer',10,True,WHITE); txt(o,xx+321,y-20,'5 500,000',10,True,WHITE)
txt(o,55,y-61,'Arrêtée la présente facture à la somme de cinq millions cinq cent mille dinars tunisiens TTC.',7.5,False,DARK)
txt(o,55,y-83,'Le montant total facturé correspond au montant TTC du devis n° 2 – CWS-2026-002.',7.4,False,GRAY)
txt(o,55,y-123,'4. Modalités de règlement',11.5,True,NAVY)
# Contractual schedule retained from quote.
boxx=50; boxy=y-224; bw=495; rh=30
terms=[('Délai d’intervention','6 à 8 jours ouvrés sur site, planifiés après acceptation du devis.'),('Paiement','Acompte de 30 % à la commande (1 650,000 DT TTC) ; solde de 3 850,000 DT TTC à la réception des travaux.'),('Coordonnées bancaires','Virement bancaire ou chèque à l’ordre de CODE WAVE SOLUTIONS · RIB : 12070000003303429528')]
for i,(lab,val) in enumerate(terms):
    yy=boxy+(len(terms)-1-i)*rh
    rect(o,boxx,yy,120,rh,PALE,GRID,.45); rect(o,boxx+120,yy,bw-120,rh,WHITE,GRID,.45)
    txt(o,boxx+6,yy+11,lab,7.1,True,NAVY)
    if i==1:
        txt(o,boxx+126,yy+17,'Acompte de 30 % à la commande (1 650,000 DT TTC) ; solde de',6.8,False,DARK)
        txt(o,boxx+126,yy+7,'3 850,000 DT TTC à la réception des travaux.',6.8,False,DARK)
    elif i==2:
        txt(o,boxx+126,yy+11,'Virement ou chèque à l’ordre de CODE WAVE SOLUTIONS · RIB : 12070000003303429528',6.4,False,DARK)
    else: txt(o,boxx+126,yy+11,val,6.8,False,DARK)
# note, signature and footer
sign_y=boxy-63
rect(o,50,sign_y+26,247.5,24,NAVY,NAVY); rect(o,297.5,sign_y+26,247.5,24,NAVY,NAVY)
txt(o,60,sign_y+34,'Pour CODE WAVE SOLUTIONS',7.5,True,WHITE); txt(o,308,sign_y+34,'Reçu / Bon pour accord, pour le client',7.2,True,WHITE)
rect(o,50,sign_y-12,247.5,38,WHITE,GRID,.5); rect(o,297.5,sign_y-12,247.5,38,WHITE,GRID,.5)
txt(o,60,sign_y+7,'Hamdi AYADI · date, signature et cachet',7.0,False,GRAY); txt(o,308,sign_y+7,'Nom, fonction, date, signature et cachet',6.9,False,GRAY)
footer(o,2); pages.append(o)

# Assemble a compact two-page PDF.
objects=[b'<< /Type /Catalog /Pages 2 0 R >>',b'']
page_ids=[]
for i,ops in enumerate(pages):
    stream='\n'.join(ops).encode('cp1252'); content_id=4+i*2; page_id=3+i*2
    objects.append(f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W:.2f} {H:.2f}] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> /F2 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >> >> >> /Contents {content_id} 0 R >>'.encode()); page_ids.append(page_id)
    objects.append(b'<< /Length '+str(len(stream)).encode()+b' >>\nstream\n'+stream+b'\nendstream')
objects[1]=f'<< /Type /Pages /Kids [{" ".join(str(p)+" 0 R" for p in page_ids)}] /Count {len(page_ids)} >>'.encode()
with out.open('wb') as f:
    f.write(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'); offsets=[0]
    for i,obj in enumerate(objects,1): offsets.append(f.tell()); f.write(f'{i} 0 obj\n'.encode()+obj+b'\nendobj\n')
    xref=f.tell(); f.write(f'xref\n0 {len(objects)+1}\n0000000000 65535 f \n'.encode())
    for off in offsets[1:]: f.write(f'{off:010d} 00000 n \n'.encode())
    f.write(f'trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
print(out)


