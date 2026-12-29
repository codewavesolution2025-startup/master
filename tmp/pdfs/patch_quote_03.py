from pathlib import Path
p=Path(r'D:\supply-chain\tmp\pdfs\make_quote_03.py')
s=p.read_text(encoding='utf-8-sig')
s=s.replace('Devis_03_PLASTIC_TECHNOLOGY.pdf','Devis_03_PLASTICS_TECHNOLOGY_SA.pdf')
s=s.replace("'PLASTIC TECHNOLOGY'","'PLASTICS TECHNOLOGY SA (PLASTEC)'")
s=s.replace("('Matricule fiscal','1850432/J/A/M/000','Matricule fiscal','')","('Matricule fiscal','1850432/J/A/M/000','Matricule fiscal','307172/W/A/M/000')")
Path(r'D:\supply-chain\tmp\pdfs\make_quote_03_final.py').write_text(s,encoding='utf-8')
