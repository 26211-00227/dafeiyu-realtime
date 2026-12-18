"""Pipe notes from stdin to an Office document on stdout. Never execute formulas."""
import json
import sys
from io import BytesIO

def build(kind, text):
    lines = [s.strip()[:500] for s in text.splitlines() if s.strip()][:200]
    if not lines:
        raise ValueError("empty")
    title, *body = lines
    stream = BytesIO()
    if kind == "docx":
        from docx import Document
        from docx.shared import RGBColor, Pt
        doc = Document()
        h = doc.add_heading(title, 0)
        h.runs[0].font.color.rgb = RGBColor.from_string("17534C")
        for line in body:
            p = doc.add_paragraph(line)
            p.paragraph_format.line_spacing = 1.5
            p.paragraph_format.space_after = Pt(8)
        doc.save(stream)
    elif kind == "xlsx":
        import re
        from openpyxl import Workbook
        from openpyxl.styles import PatternFill, Font, Alignment
        from openpyxl.utils import get_column_letter
        doc = Workbook()
        sheet = doc.active
        sheet.title = "白璃笔记"
        sheet.freeze_panes = "A2"
        for i,line in enumerate(lines,1):
            for j,s in enumerate(re.split("[，,\\t]",line)[:36],1):
                c=sheet.cell(i,j)
                c.value=s.strip()
                c.data_type="s"
                c.font=Font(name="Microsoft YaHei",bold=i==1,color="FFFFFF" if i==1 else "173635")
                c.fill=PatternFill("solid",fgColor="195A53" if i==1 else "EEF6F4" if i%2==0 else "FFFFFF")
                c.alignment=Alignment(wrap_text=True,vertical="center")
                sheet.column_dimensions[get_column_letter(j)].width=32
        doc.save(stream)
    elif kind=="pptx":
        from pptx import Presentation
        from pptx.util import Inches, Pt
        from pptx.dml.color import RGBColor
        from textwrap import wrap
        doc=Presentation()
        doc.slide_width=Inches(13.33)
        parts=[chunk for line in body for chunk in wrap(line,28)]
        for i in range(0,max(len(parts),1),6):
            slide=doc.slides.add_slide(doc.slide_layouts[6])
            bg=slide.background.fill
            bg.solid()
            bg.fore_color.rgb=RGBColor.from_string("F6F5ED")
            for y,txt,pt in [(.45,f"DAFEIYUN    /    {1+i//6:02}",13),(1,title[:24],32),(2.25,"\n".join(parts[i:i+6]),23)]:
                box=slide.shapes.add_textbox(Inches(.85), Inches(y), Inches(11.7), Inches(4.9 if y>2 else 1))
                box.text_frame.text=txt
                for p in box.text_frame.paragraphs:
                    p.font.name="Microsoft YaHei"
                    p.font.size=Pt(pt)
                    p.font.color.rgb=RGBColor.from_string("17534C" if y<2 else "293D40")
                    p.space_after=Pt(12)
        doc.save(stream)
    else:
        raise ValueError("format")
    return stream.getvalue()

if __name__=="__main__":
    request=json.loads(sys.stdin.buffer.read())
    sys.stdout.buffer.write(build(request["kind"],request["text"]))
