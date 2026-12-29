import struct,zlib,re,os
from pathlib import Path

root=Path(r'D:\supply-chain')
pages=[root/'tmp/pdfs/facture-1.png',root/'tmp/pdfs/facture-2.png']
out=root/'output/pdf/Facture_N016_PLASTICS_TECHNOLOGY_SA.pdf'
out.parent.mkdir(parents=True,exist_ok=True)

def read_png(path):
    data=path.read_bytes(); assert data[:8]==b'\x89PNG\r\n\x1a\n'
    pos=8; chunks=[]
    while pos<len(data):
        n=struct.unpack('>I',data[pos:pos+4])[0]; typ=data[pos+4:pos+8]; chunk=data[pos+8:pos+8+n]; pos+=12+n
        if typ==b'IHDR': w,h,depth,ct,comp,filt,inter=struct.unpack('>IIBBBBB',chunk)
        elif typ==b'IDAT': chunks.append(chunk)
        elif typ==b'IEND': break
    assert depth==8 and ct in (2,6) and inter==0, (depth,ct,inter)
    bpp=3 if ct==2 else 4; raw=zlib.decompress(b''.join(chunks)); stride=w*bpp
    rows=[]; prev=bytearray(stride); offset=0
    for y in range(h):
        ft=raw[offset]; offset+=1; scan=bytearray(raw[offset:offset+stride]); offset+=stride
        for x in range(stride):
            a=scan[x-bpp] if x>=bpp else 0; b=prev[x]; c=prev[x-bpp] if x>=bpp else 0
            if ft==1: scan[x]=(scan[x]+a)&255
            elif ft==2: scan[x]=(scan[x]+b)&255
            elif ft==3: scan[x]=(scan[x]+((a+b)//2))&255
            elif ft==4:
                p=a+b-c; pa=abs(p-a); pb=abs(p-b); pc=abs(p-c); pr=a if pa<=pb and pa<=pc else (b if pb<=pc else c); scan[x]=(scan[x]+pr)&255
            elif ft!=0: raise ValueError(ft)
        if ct==2: rows.append(bytes(scan))
        else: rows.append(bytes(v for i,v in enumerate(scan) if i%4!=3))
        prev=scan
    return w,h,b''.join(rows)

def pdfstr(s):
    return '('+s.replace('\\','\\\\').replace('(','\\(').replace(')','\\)')+')'

objs=[]
def add(b): objs.append(b); return len(objs)
cat_id=add(b'')
pages_id=add(b'')
page_ids=[]
for i,p in enumerate(pages):
    w,h,rgb=read_png(p); iw=595.28; ih=841.89; sx=iw/w; sy=ih/h
    image_id=add(b'<< /Type /XObject /Subtype /Image /Width '+str(w).encode()+b' /Height '+str(h).encode()+b' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length '+str(len(zlib.compress(rgb,6))).encode()+b' >>\nstream\n'+zlib.compress(rgb,6)+b'\nendstream')
    ops=[f'q {iw:.2f} 0 0 {ih:.2f} 0 0 cm /Im{i} Do Q']
    if i==0:
        # White out original invoice heading; replace with the requested identifier.
        x,y,ww,hh=95*sx,(1403-202)*sy,350*sx,50*sy
        ops.append(f'1 1 1 rg {x:.2f} {y:.2f} {ww:.2f} {hh:.2f} re f')
        ops.append(f'0.10 0.20 0.34 rg BT /F1 18 Tf {96*sx:.2f} {(1403-190)*sy:.2f} Td {pdfstr("FACTURE N° N016")} Tj ET')
        # Update the displayed client name in the existing client cell.
        x,y,ww,hh=638*sx,(1403-423)*sy,225*sx,31*sy
        ops.append(f'1 1 1 rg {x:.2f} {y:.2f} {ww:.2f} {hh:.2f} re f')
        ops.append(f'0.12 0.16 0.22 rg BT /F1 8 Tf {641*sx:.2f} {(1403-411)*sy:.2f} Td {pdfstr("PLASTICS TECHNOLOGY SA (PLASTEC)")} Tj ET')
        # Use the first blank client row for a fill-in fiscal-ID line.
        ops.append(f'0.12 0.16 0.22 rg BT /F1 7 Tf {509*sx:.2f} {(1403-477)*sy:.2f} Td {pdfstr("Matricule fiscal")} Tj ET')
        ops.append(f'0.12 0.16 0.22 rg BT /F1 7 Tf {641*sx:.2f} {(1403-477)*sy:.2f} Td {pdfstr("307172/W/A/M/000")} Tj ET')
    stream='\n'.join(ops).encode('cp1252')
    content_id=add(b'<< /Length '+str(len(stream)).encode()+b' >>\nstream\n'+stream+b'\nendstream')
    page_id=add(f'<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 {iw:.2f} {ih:.2f}] /Resources << /XObject << /Im{i} {image_id} 0 R >> /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >> >> >> /Contents {content_id} 0 R >>'.encode())
    page_ids.append(page_id)
objs[cat_id-1]=f'<< /Type /Catalog /Pages {pages_id} 0 R >>'.encode()
objs[pages_id-1]=f'<< /Type /Pages /Kids [{" ".join(str(x)+" 0 R" for x in page_ids)}] /Count {len(page_ids)} >>'.encode()
with out.open('wb') as f:
    f.write(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'); offsets=[0]
    for i,o in enumerate(objs,1): offsets.append(f.tell()); f.write(f'{i} 0 obj\n'.encode()+o+b'\nendobj\n')
    xref=f.tell(); f.write(f'xref\n0 {len(objs)+1}\n0000000000 65535 f \n'.encode())
    for off in offsets[1:]: f.write(f'{off:010d} 00000 n \n'.encode())
    f.write(f'trailer\n<< /Size {len(objs)+1} /Root {cat_id} 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
print(out)

