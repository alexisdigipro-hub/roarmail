import sys, os, datetime, io, random
d = sys.argv[1]; at = lambda n: os.path.join(d, n)
from reportlab import rl_config; rl_config.useA85 = 0
from reportlab.pdfgen import canvas
from PIL import Image
import docx, openpyxl, pptx
c = canvas.Canvas(at('text.pdf'))
for i in range(3): c.drawString(72, 720, f'Invoice page {i+1}, total 1.234,50 EUR for the shoot of Friday'); c.showPage()
c.save()
random.seed(1); im = Image.frombytes('RGB', (400, 560), bytes(random.randrange(256) for _ in range(400*560*3))); im.save(at('page.jpg'), quality=60)
c = canvas.Canvas(at('scan.pdf'), pageCompression=0)
for i in range(6): im.putpixel((0, 0), (i*40, 0, 0)); im.save(at(f'p{i}.jpg'), quality=60); c.drawImage(at(f'p{i}.jpg'), 0, 0, 595, 842); c.showPage()
c.save()
w = docx.Document(); w.add_paragraph('Συμφωνητικό γυρίσματος & όροι'); t = w.add_table(1, 2); t.cell(0, 0).text = 'Αμοιβή'; t.cell(0, 1).text = '500 €'; w.save(at('w.docx'))
x = openpyxl.Workbook(); s = x.active; s.title = 'Έξοδα'; s.append(['Μέρα', 'Είδος', 'Ποσό']); s.append([datetime.date(2026, 12, 31), 'Γερανός', 350.5]); s['E3'] = 'μακριά'; x.save(at('x.xlsx'))
p = pptx.Presentation(); q = p.slides.add_slide(p.slide_layouts[0]); q.shapes.title.text = 'Treatment'; p.save(at('p.pptx'))
open(at('old.csv'), 'wb').write('Όνομα;Ρόλος\nΜαρία;Κάμερα'.encode('windows-1253'))
open(at('long.txt'), 'w').write('a' * 40000 + 'THE END')
open(at('old.doc'), 'wb').write(b'\xd0\xcf\x11\xe0' + b'\0' * 100)
