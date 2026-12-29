from pathlib import Path
from docx import Document
from docx.shared import Cm, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.units import cm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Table, TableStyle
from xml.sax.saxutils import escape

out = Path('output/accords')
out.mkdir(parents=True, exist_ok=True)
pages = [
 [
  ('title', 'Accord de déploiement et de licence ERP'),
  ('sub', 'CODE WAVE SOLUTIONS et PLASTICS TECHNOLOGY SA (PLASTEC)'),
  ('p', 'Projet à compléter et à valider avant signature. Référence de l’accord [à compléter].'),
  ('h', 'Parties'),
  ('p', 'CODE WAVE SOLUTIONS, [forme juridique], dont le siège est situé à [adresse], immatriculée sous le numéro [RNE], matricule fiscal [à compléter], représentée par [nom et fonction], habilité(e) à signer le présent accord, ci-après « le Prestataire ».'),
  ('p', 'PLASTICS TECHNOLOGY SA (PLASTEC), société [forme juridique à confirmer], dont le siège est situé à [adresse], immatriculée sous le numéro [RNE], matricule fiscal [à compléter], représentée par [nom et fonction], habilité(e) à signer le présent accord, ci-après « le Client ».'),
  ('h', 'Article 1 — Objet'),
  ('p', 'Le Prestataire fournit au Client un droit d’utilisation de la solution ERP et les prestations de configuration, d’installation et d’accompagnement définies dans l’annexe. Les parties précisent ensemble les sites concernés, les livrables et le calendrier.'),
  ('h', 'Article 2 — Périmètre'),
  ('p', 'Le périmètre envisagé couvre la chaîne industrielle, de la production aux ressources humaines. Les modules, interfaces et éventuelles fonctions d’intelligence artificielle ou de supervision sont inclus uniquement s’ils figurent dans l’annexe ou un avenant signé. Le raccordement à des machines physiques fait l’objet de spécifications et de vérifications distinctes.'),
  ('h', 'Article 3 — Situation du déploiement'),
  ('p', 'Les parties renseignent dans l’annexe la date de situation, le niveau d’avancement constaté et les travaux restant à réaliser. Cette situation ne vaut pas réception des livrables. Toute modification du périmètre, du prix ou du calendrier est soumise à un accord écrit.'),
 ],
 [
  ('h', 'Article 4 — Obligations du Prestataire'),
  ('p', 'Le Prestataire réalise les prestations convenues avec diligence, configure les modules retenus, documente les procédures convenues et forme les utilisateurs désignés selon le plan annexé. Il informe le Client des difficultés susceptibles d’affecter les délais et propose des mesures correctives.'),
  ('h', 'Article 5 — Obligations du Client'),
  ('p', 'Le Client désigne un interlocuteur, fournit des données exactes et les accès nécessaires, mobilise ses utilisateurs pour les tests et valide les livrables dans les conditions convenues. Il gère les habilitations de ses utilisateurs et signale les anomalies par le canal défini à l’annexe.'),
  ('h', 'Article 6 — Livraison et recette'),
  ('p', 'Pour chaque lot, le Prestataire notifie sa mise à disposition. Le Client dispose de [nombre] jours ouvrés pour réaliser les tests convenus et transmettre un procès-verbal de recette ou une liste motivée des anomalies. Les parties fixent un délai de correction et une nouvelle vérification. La réception est constatée par un procès-verbal signé. Les réserves et leur traitement y sont consignés.'),
  ('h', 'Article 7 — Assistance et maintenance'),
  ('p', 'Après réception, l’assistance et la maintenance sont assurées selon le niveau de service défini en annexe. Les horaires, canaux de contact, délais de prise en charge, exclusions et conditions de mise à jour sont à compléter. Toute intervention hors périmètre fait l’objet d’un devis accepté.'),
  ('h', 'Article 8 — Fonctions d’aide à la décision'),
  ('p', 'Lorsqu’elles sont incluses, les analyses et recommandations assistent les responsables du Client. Les hypothèses, limites et données utilisées doivent être expliquées. Le Client valide les décisions opérationnelles. Aucun pilotage autonome de machine n’est autorisé par le présent accord sans validation technique et contractuelle distincte.'),
 ],
 [
  ('h', 'Article 9 — Prix et paiement'),
  ('p', 'Les prix, taxes applicables, échéances et modalités de paiement figurent dans les documents commerciaux acceptés et rappelés en annexe. Les factures N016 et N017 sont citées comme références à vérifier avec les parties. Leur citation ne constate aucun paiement. Toute prestation complémentaire exige un devis accepté.'),
  ('h', 'Article 10 — Licence et propriété'),
  ('p', 'Sous réserve des conditions financières convenues, le Prestataire accorde au Client un droit d’utilisation non exclusif de la solution pour ses besoins internes, pour la durée et les sites indiqués en annexe. Les droits sur le logiciel et les éléments préexistants restent à leurs titulaires. Les données du Client restent sous son contrôle. Les développements spécifiques et leurs droits éventuels sont définis par écrit.'),
  ('h', 'Article 11 — Confidentialité et données personnelles'),
  ('p', 'Chaque partie protège les informations confidentielles reçues et en limite l’accès aux personnes qui en ont besoin. Cette obligation subsiste pendant [durée] après la fin de l’accord. Les parties déterminent leurs rôles, les finalités, catégories de données, durées de conservation, lieux d’hébergement et mesures de sécurité dans une annexe de traitement adaptée aux obligations applicables en Tunisie.'),
  ('p', 'Le Prestataire traite les données confiées selon les instructions documentées du Client, signale les incidents dans les meilleurs délais et coopère à leur traitement. Tout sous-traitant ultérieur ou transfert hors de Tunisie doit être examiné au regard des autorisations et formalités applicables. Aucune utilisation des données du Client pour entraîner un modèle d’IA n’est prévue sans accord écrit spécifique.'),
 ],
 [
  ('h', 'Article 12 — Durée et fin de l’accord'),
  ('p', 'L’accord prend effet le [date] pour une durée de [durée]. Les conditions de renouvellement sont [à compléter]. En cas de manquement, la partie concernée adresse une notification écrite et accorde un délai de régularisation de [nombre] jours, sous réserve des règles applicables. À la fin de l’accord, les parties organisent la restitution ou la suppression des données selon les délais convenus et les obligations légales de conservation.'),
  ('h', 'Article 13 — Responsabilité et différends'),
  ('p', 'Chaque partie répond de ses obligations conformément au droit applicable. Les limites de responsabilité éventuellement convenues sont [à compléter après validation]. Les parties recherchent une solution amiable pendant [délai] avant de saisir les juridictions compétentes de [ville], sous réserve des règles impératives. Le droit applicable convenu est le droit tunisien.'),
  ('h', 'Annexe — Paramètres à compléter'),
  ('p', 'Sites et modules retenus [à compléter]. Lots, livrables, calendrier et critères de recette [à compléter]. Avancement déclaré de l’installation 70 % à la date du [date], à confirmer conjointement. Travaux restants [à compléter].'),
  ('p', 'Devis et factures acceptés [références, montants et échéances]. Licence, nombre d’utilisateurs, support et contacts [à compléter]. Hébergement, sauvegardes et procédure de sortie [à compléter].'),
  ('p', 'Fait à [ville], le [date], en deux exemplaires ou selon le mode de signature convenu.'),
  ('sig', ''),
 ]
]

doc = Document()
sec = doc.sections[0]
sec.page_width, sec.page_height = Cm(21), Cm(29.7)
sec.top_margin = sec.bottom_margin = Cm(2.1)
sec.left_margin = sec.right_margin = Cm(2.3)
for name in ['Normal', 'Title', 'Heading 1', 'Subtitle']:
 s=doc.styles[name]; s.font.name='Times New Roman'; s.font.color.rgb=RGBColor(0,0,0)
 s._element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'),'Times New Roman')
normal=doc.styles['Normal']; normal.font.size=Pt(11.5)
normal.paragraph_format.space_after=Pt(6); normal.paragraph_format.line_spacing=1.1
doc.styles['Title'].font.size=Pt(19)
doc.styles['Heading 1'].font.size=Pt(14)
doc.styles['Heading 1'].paragraph_format.space_before=Pt(10)
doc.styles['Heading 1'].paragraph_format.space_after=Pt(5)
doc.styles['Subtitle'].font.size=Pt(12)
footer=sec.footer.paragraphs[0]; footer.alignment=WD_ALIGN_PARAGRAPH.CENTER
fld=OxmlElement('w:fldSimple'); fld.set(qn('w:instr'),'PAGE'); footer._p.append(fld)
for pi, page in enumerate(pages):
 if pi: doc.add_page_break()
 for kind, txt in page:
  if kind=='sig':
   table=doc.add_table(rows=1,cols=2); table.style='Table Grid'
   for cell, title in zip(table.rows[0].cells,['Pour CODE WAVE SOLUTIONS','Pour PLASTEC']):
    cell.text=title
    cell.add_paragraph('Nom et fonction [à compléter]')
    cell.add_paragraph('Date [à compléter]')
    cell.add_paragraph('\n\n\nSignature et cachet')
  else:
   p=doc.add_paragraph(txt, style={'title':'Title','sub':'Subtitle','h':'Heading 1','p':'Normal'}[kind])
doc.save(out/'Accord_CODE_WAVE_SOLUTIONS_PLASTEC.docx')

styles={
 'title':ParagraphStyle('title',fontName='Times-Bold',fontSize=19,leading=22,spaceAfter=8),
 'sub':ParagraphStyle('sub',fontName='Times-Italic',fontSize=12,leading=15,spaceAfter=10),
 'h':ParagraphStyle('h',fontName='Times-Bold',fontSize=14,leading=17,spaceBefore=9,spaceAfter=5,keepWithNext=True),
 'p':ParagraphStyle('p',fontName='Times-Roman',fontSize=11.5,leading=15.2,spaceAfter=6),
}
story=[]
for pi,page in enumerate(pages):
 if pi: story.append(PageBreak())
 for kind,txt in page:
  if kind=='sig':
   t=Table([[Paragraph('<b>Pour CODE WAVE SOLUTIONS</b><br/>Nom et fonction [à compléter]<br/>Date [à compléter]<br/><br/><br/>Signature et cachet',styles['p']),Paragraph('<b>Pour PLASTEC</b><br/>Nom et fonction [à compléter]<br/>Date [à compléter]<br/><br/><br/>Signature et cachet',styles['p'])]],colWidths=[8*cm,8*cm])
   t.setStyle(TableStyle([('BOX',(0,0),(-1,-1),0.5,colors.grey),('INNERGRID',(0,0),(-1,-1),0.5,colors.grey),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),8)])); story.append(t)
  else: story.append(Paragraph(escape(txt),styles[kind]))
def pied(c, d):
 c.setFont('Times-Roman',10); c.drawCentredString(A4[0]/2,1.1*cm,str(d.page))
pdf=SimpleDocTemplate(str(out/'Accord_CODE_WAVE_SOLUTIONS_PLASTEC.pdf'),pagesize=A4,leftMargin=2.3*cm,rightMargin=2.3*cm,topMargin=2.1*cm,bottomMargin=2.1*cm)
pdf.build(story,onFirstPage=pied,onLaterPages=pied)
