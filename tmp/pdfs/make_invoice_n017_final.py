from pathlib import Path
out=Path(r'D:\supply-chain\output\pdf\Facture_N017_PLASTICS_TECHNOLOGY_SA.pdf')
W,H=841.89,595.28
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
# Letterhead and invoice number
rect(50,566,5,5,BLUE); txt(60,566,'CODE WAVE SOLUTIONS',15,True,NAVY)
txt(60,551,'Développement logiciel · Automatisation de la supply chain · Tests · Infrastructure',8.2,False,GRAY)
line(50,542,792,542,BLUE,1.3)
txt(55,514,'FACTURE N° N017',19,True,NAVY)
txt(55,498,'Installation et configuration réseau',9,False,BLUE)
# Reference/date table
meta=[('Référence devis','Devis n° 2 · CWS-2026-002','Date facture','24/11/2026'),('Devise','Dinar tunisien (DT)','Nature','Facturation complète du devis')]
widths=[90,280,80,292]
for r,row in enumerate(meta):
    y=477-r*18; x=50
    for i,w in enumerate(widths):
        rect(x,y,w,18,PALE if i in (0,2) else WHITE,GRID,.4)
        txt(x+6,y+6,row[i],7.1 if i in (0,2) else 7.5,i in (0,2),NAVY if i in (0,2) else DARK); x+=w
# Parties: supplier and customer, with blank client tax ID
labelw=72; top=439; rh=18; cw=371
for x,label in [(50,'Prestataire'),(421,'Client')]: rect(x,top-rh,cw,rh,NAVY,NAVY); txt(x+7,top-13,label,7.8,True,WHITE)
parties=[('Raison sociale','CODE WAVE SOLUTIONS','Raison sociale','PLASTICS TECHNOLOGY SA (PLASTEC)'),('Adresse','Tunis, Tunisie','Activité','Fabrication de produits plastiques'),('Matricule fiscal','1850432/J/A/M/000','Matricule fiscal','307172/W/A/M/000')]
for r,row in enumerate(parties):
    y=top-rh*(r+2); bg=PALE if r%2 else WHITE
    for side in range(2):
        x=50+side*cw; lab=row[2*side]; val=row[2*side+1]
        rect(x,y,labelw,rh,bg,GRID,.4); rect(x+labelw,y,cw-labelw,rh,bg,GRID,.4)
        txt(x+5,y+6,lab,6.6,True,NAVY)
        if val: txt(x+labelw+6,y+6,val,7.0,False,DARK)
# Item detail table
item_top=323
txt(55,346,'Détail des articles et prestations',10,True,NAVY)
txt(570,346,'Montants en DT, hors taxes',7.0,False,GRAY)
cols=[55,28,214,34,48,70,74]
heads=['Catégorie','Lot','Désignation','Qté','Unité','P.U. HT','Total HT']
x0=50; x=x0; header_h=20
for w,label in zip(cols,heads): rect(x,item_top,w,header_h,NAVY,WHITE,.35); txt(x+4,item_top+7,label,6.7,True,WHITE); x+=w
rows=[
('Matériel','1',['Switch PoE 16 ports (TP-Link TL-SG2218P)'],'1','unité','900,000','900,000',20),
('Matériel','1',['Panneau de brassage Cat 6'],'1','unité','80,000','80,000',20),
('Matériel','3',['Onduleur Eaton avec batterie d’extension, fourniture et','installation (autonomie cible 2 h selon charge)'],'1','unité','1 200,000','1 200,000',27),
('Matériel','4',['Prises RJ45 Cat 6'],'10','unité','20,000','200,000',20),
('Matériel','4',['Fournitures de câblage (câble Cat 6, moulure, cordons)'],'1','forfait','200,000','200,000',20),
('Main d’œuvre','1',['Installation, brassage et configuration du switch'],'1','forfait','1 000,000','1 000,000',20),
('Main d’œuvre','2',['Installation et configuration de Windows Server'],'1','forfait','500,000','500,000',20),
('Main d’œuvre','2',['Configuration du serveur : AD DS, DNS, DHCP, partage de','fichiers, sauvegardes, mises à jour'],'1','forfait','500,000','500,000',27),
('Main d’œuvre','5',['Formatage, réinstallation et mise à niveau des postes','de travail'],'10','poste','80,000','800,000',27),
]
y=item_top-header_h
for i,row in enumerate(rows):
    cat,lot,descs,qty,unit,price,total,h=row; y-=h; x=x0; bg=PALE if i%2==0 else WHITE
    for w in cols: rect(x,y,w,h,bg,GRID,.35); x+=w
    txt(x0+4,y+h/2-2,cat,6.1,False,DARK); txt(x0+55+7,y+h/2-2,lot,6.5,False,DARK)
    for k,line_text in enumerate(descs): txt(x0+83,y+h-10-k*8.5,line_text,6.45,False,DARK)
    bases=[x0+55+28+214, x0+55+28+214+34, x0+55+28+214+34+48, x0+55+28+214+34+48+70]
    txt(bases[0]+5,y+h/2-2,qty,6.4,False,DARK); txt(bases[1]+4,y+h/2-2,unit,6.0,False,DARK)
    txt(bases[2]+4,y+h/2-2,price,6.0,False,DARK); txt(bases[3]+4,y+h/2-2,total,6.0,False,DARK)
# Financial recap at right, all amounts complete
sum_x=590; sum_w=202; sum_y=323
rect(sum_x,sum_y, sum_w,20,NAVY,NAVY); txt(sum_x+7,sum_y+7,'Récapitulatif financier',7.6,True,WHITE)
summary=[('Sous-total matériel HT','2 580,000'),('Sous-total main-d’œuvre HT','2 800,000'),('Total HT avant remise','5 380,000'),('Remise commerciale','- 758,992'),('Total HT net','4 621,008'),('TVA (19 %)','877,992'),('Timbre fiscal','1,000')]
sy=sum_y-17
for i,(lab,val) in enumerate(summary):
    yy=sy-i*17; rect(sum_x,yy-17,sum_w,17,PALE if i%2==0 else WHITE,GRID,.35)
    txt(sum_x+5,yy-11,lab,6.1,i==4,NAVY if i==4 else DARK); txt(sum_x+139,yy-11,val,6.0,i==4,NAVY if i==4 else DARK)
end=sy-len(summary)*17
rect(sum_x,end-24,sum_w,24,NAVY,NAVY); txt(sum_x+6,end-15,'TOTAL TTC FACTURÉ',7.4,True,WHITE); txt(sum_x+132,end-15,'5 500,000',7.4,True,WHITE)
# Invoice amount in words and signature lines; no payment terms or payment methods.
txt(55,75,'Arrêtée la présente facture à la somme de cinq millions cinq cent mille dinars tunisiens TTC.',7.1,False,DARK)
line(50,60,792,60,GRID,.45)
txt(55,45,'Pour CODE WAVE SOLUTIONS : Hamdi AYADI · date, signature et cachet',6.8,False,GRAY)
txt(455,45,'Pour PLASTIC TECHNOLOGY : nom, fonction, date et cachet',6.8,False,GRAY)
# PDF objects
content='\n'.join(ops).encode('cp1252')
objs=[b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W:.2f} {H:.2f}] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> /F2 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >> >> >> /Contents 4 0 R >>'.encode(),b'<< /Length '+str(len(content)).encode()+b' >>\nstream\n'+content+b'\nendstream']
with out.open('wb') as f:
    f.write(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'); offsets=[0]
    for i,obj in enumerate(objs,1): offsets.append(f.tell()); f.write(f'{i} 0 obj\n'.encode()+obj+b'\nendobj\n')
    xref=f.tell(); f.write(f'xref\n0 {len(objs)+1}\n0000000000 65535 f \n'.encode())
    for off in offsets[1:]: f.write(f'{off:010d} 00000 n \n'.encode())
    f.write(f'trailer\n<< /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
print(out)




