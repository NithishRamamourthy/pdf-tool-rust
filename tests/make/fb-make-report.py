"""Makes scripts/fixtures/report.pdf: a heading, bold and italic text, a table, a photo, a second page
turned 90 degrees and a third page with dark text boxes (one hides text, one is only drawn over a blank area)."""
import os, sys
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
here = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')
c = canvas.Canvas(os.path.join(here, 'report.pdf'), pagesize=A4)
c.setTitle('Quarterly Report'); c.setAuthor('Jane Doe'); c.setSubject('Sales'); c.setCreator('ReportWriter 3.1')
W, H = A4
c.setFont('Helvetica-Bold', 22); c.drawString(60, H - 80, 'Quarterly Report')
c.setFont('Helvetica', 11); c.drawString(60, H - 110, 'Sales grew in every region this quarter. The north region led the year.')
c.setFont('Helvetica-Bold', 11); c.drawString(60, H - 128, 'Important:'); c.setFont('Helvetica-Oblique', 11); c.drawString(122, H - 128, 'figures are in thousands of dollars.')
c.setFont('Helvetica-Bold', 15); c.drawString(60, H - 165, 'Sales by region')
rows = [('Region', 'Q1', 'Q2', 'Total'), ('North', '1,200', '1,350', '2,550'), ('South', '980', '1,010', '1,990'), ('East', '760', '845', '1,605'), ('West', '1,105', '990', '2,095')]
y = H - 195
for i, r in enumerate(rows):
    c.setFont('Helvetica-Bold' if i == 0 else 'Helvetica', 11)
    for j, v in enumerate(r):
        x = 60 + j * 110
        if j: c.drawRightString(x + 80, y, v)
        else: c.drawString(x, y, v)
    y -= 20
c.drawImage(os.path.join(here, 'photo.jpg'), 60, H - 520, width=240, height=180)
c.setFont('Helvetica', 11); c.drawString(60, H - 545, 'The team at the spring offsite. Call 0412 345 678 or write to jane.doe@example.com.')
c.showPage()
c.setPageRotation(90); c.setFont('Helvetica-Bold', 18); c.drawString(60, 500, 'Appendix'); c.setFont('Helvetica', 11); c.drawString(60, 470, 'This page is turned sideways.'); c.showPage()
c.setPageRotation(0); c.setFont('Helvetica', 11); c.drawString(60, H - 80, 'Account number 12345678 is hidden below.')
c.drawString(60, H - 120, 'Secret: the code word is PELICAN.')
c.setFillColorRGB(0, 0, 0); c.rect(55, H - 126, 260, 18, fill=1, stroke=0)
c.rect(60, H - 200, 200, 20, fill=1, stroke=0)
c.showPage(); c.save(); print('ok')
