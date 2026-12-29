from pathlib import Path
p=Path(r'D:\supply-chain\tmp\pdfs\make_invoice.py')
lines=p.read_text(encoding='utf-8-sig').splitlines()
out=[]
for line in lines:
    line=line.replace("out=root/'output/pdf/Facture_N016_PLASTEC_Technologie.pdf'", "out=root/'output/pdf/Facture_N016_PLASTICS_TECHNOLOGY_SA.pdf'")
    line=line.replace('PLASTEC TECHNOLOGIE','PLASTICS TECHNOLOGY SA (PLASTEC)')
    out.append(line)
    if 'pdfstr("Matricule fiscal")' in line:
        out.append('        ops.append(f\'0.12 0.16 0.22 rg BT /F1 7 Tf {641*sx:.2f} {(1403-477)*sy:.2f} Td {pdfstr("307172/W/A/M/000")} Tj ET\')')
Path(r'D:\supply-chain\tmp\pdfs\make_invoice_n016_final.py').write_text('\n'.join(out)+'\n',encoding='utf-8')

p=Path(r'D:\supply-chain\tmp\pdfs\make_invoice_017_onepage.py')
s=p.read_text(encoding='utf-8-sig')
s=s.replace('Facture_N017_PLASTIC_TECHNOLOGY_1page.pdf','Facture_N017_PLASTICS_TECHNOLOGY_SA.pdf')
s=s.replace("'PLASTIC TECHNOLOGY'","'PLASTICS TECHNOLOGY SA (PLASTEC)'")
s=s.replace("('Matricule fiscal','')","('Matricule fiscal','307172/W/A/M/000')")
Path(r'D:\supply-chain\tmp\pdfs\make_invoice_n017_final.py').write_text(s,encoding='utf-8')
