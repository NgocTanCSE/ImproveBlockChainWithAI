#!/usr/bin/env python3
"""
Convert ACADEMIC_PAPER.md to a professional Word document ACADEMIC_PAPER_WORK.docx.
Matches Eureka and IEEE academic standards:
- Times New Roman typography, 11pt body text, 1.25 line spacing
- Cleanly formatted mathematical equations in Cambria Math
- Structured tables with borders and header shading
- Embedded figures with centered alignment and captions
"""

import os
import re
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement, parse_xml

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MD_PATH = os.path.join(PROJECT_ROOT, "ACADEMIC_PAPER.md")
DOCX_PATH = os.path.join(PROJECT_ROOT, "ACADEMIC_PAPER_WORK.docx")


def set_cell_margins(cell, top=100, bottom=100, left=150, right=150):
    """Set inner padding for table cell."""
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcMar = OxmlElement('w:tcMar')
    for m, val in [('top', top), ('bottom', bottom), ('left', left), ('right', right)]:
        node = OxmlElement(f'w:{m}')
        node.set(qn('w:w'), str(val))
        node.set(qn('w:type'), 'dxa')
        tcMar.append(node)
    tcPr.append(tcMar)


def add_math_paragraph(doc, raw_latex, eq_number):
    """Format and add a centered display equation with equation numbering."""
    # Clean latex commands for readable unicode math display
    clean = raw_latex
    replacements = [
        (r'\langle', '⟨'), (r'\rangle', '⟩'),
        (r'\in', ' ∈ '), (r'\forall', '∀ '), (r'\exists', '∃ '),
        (r'\ge', ' ≥ '), (r'\le', ' ≤ '), (r'\neq', ' ≠ '),
        (r'\wedge', ' ∧ '), (r'\vee', ' ∨ '), (r'\implies', ' ⟹ '),
        (r'\iff', ' ⟺ '), (r'\equiv', ' ≡ '), (r'\subset', ' ⊂ '),
        (r'\cdot', ' · '), (r'\times', ' × '), (r'\to', ' → '),
        (r'\mathbb{N}', 'ℕ'), (r'\mathbb{R}', 'ℝ'), (r'\mathcal{T}', '𝒯'),
        (r'\mathcal{B}', 'ℬ'), (r'\mathcal{M}', 'ℳ'), (r'\mathcal{A}', '𝒜'),
        (r'\Phi', 'Φ'), (r'\tau', 'τ'), (r'\mu', 'μ'), (r'\sigma', 'σ'),
        (r'\mathbf{x}', '𝐱'), (r'\mathbb{P}', 'ℙ'),
        (r'\text{risk}', 'risk'), (r'\text{Alert}', 'Alert'),
        (r'\text{Cascade}', 'Cascade'), (r'\text{Base}', 'Base'),
        (r'\text{RF}', 'RF'), (r'\text{XGB}', 'XGB'),
        (r'\text{BlockTransfer}', 'BlockTransfer'), (r'\text{TRUE}', 'TRUE'),
        (r'\text{CRITICAL}', 'CRITICAL'), (r'\text{FPR}', 'FPR'),
        (r'\text{src}', 'src'), (r'\text{dst}', 'dst'), (r'\text{data}', 'data'),
        (r'\text{Attributions}', 'Attributions'), (r'\text{SHAP}', 'SHAP'),
        (r'\text{AgentRules}', 'AgentRules'), (r'\text{ContextLog}', 'ContextLog'),
        (r'\text{LLM}', 'LLM'), (r'\text{ms}', 'ms'),
        (r'\\frac{\\partial \\, \\text{risk}}{\\partial s_h} = w > 0', '∂risk / ∂s_h = w > 0'),
        (r'\\frac{\\partial \\, \\text{risk}}{\\partial s_m} = (1 - w) \\cdot 100 > 0', '∂risk / ∂s_m = (1 - w) · 100 > 0'),
    ]
    for old, new in replacements:
        clean = clean.replace(old, new)
    
    # Strip remaining curly braces and backslashes
    clean = re.sub(r'[{}\\]', '', clean)
    clean = re.sub(r'\s+', ' ', clean).strip()

    # Create 1-row, 2-column table for aligned equation + numbering
    tbl = doc.add_table(rows=1, cols=2)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    
    # Left cell: Equation
    c1 = tbl.cell(0, 0)
    c1.width = Inches(5.8)
    p1 = c1.paragraphs[0]
    p1.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r1 = p1.add_run(clean)
    r1.font.name = 'Cambria Math'
    r1.font.size = Pt(11)
    r1.font.italic = True
    r1.font.color.rgb = RGBColor(10, 37, 64)

    # Right cell: Number
    c2 = tbl.cell(0, 1)
    c2.width = Inches(0.7)
    p2 = c2.paragraphs[0]
    p2.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    r2 = p2.add_run(f"({eq_number})")
    r2.font.name = 'Times New Roman'
    r2.font.size = Pt(11)
    r2.font.bold = True
    r2.font.color.rgb = RGBColor(26, 54, 93)

    # Remove borders
    for c in [c1, c2]:
        tcPr = c._tc.get_or_add_tcPr()
        tcBorders = OxmlElement('w:tcBorders')
        for b in ['top', 'left', 'bottom', 'right']:
            node = OxmlElement(f'w:{b}')
            node.set(qn('w:val'), 'none')
            tcBorders.append(node)
        tcPr.append(tcBorders)
    
    # Empty line after math table
    p_after = doc.add_paragraph()
    p_after.paragraph_format.space_before = Pt(2)
    p_after.paragraph_format.space_after = Pt(4)


def add_inline_math_runs(paragraph, text):
    """Parse text and render inline math $...$ in Cambria Math italic."""
    parts = re.split(r'(?<!\$)\$([^\$\n]+?)\$(?!\$)', text)
    for idx, part in enumerate(parts):
        if not part:
            continue
        if idx % 2 == 1:
            # Inline math
            clean = part
            repl = [
                (r'\ge', '≥'), (r'\le', '≤'), (r'\in', '∈'), (r'\forall', '∀'),
                (r'\pm', '±'), (r'\mu', 'μ'), (r'\sigma', 'σ'), (r'\approx', '≈'),
                (r'\tau', 'τ'), (r'\Phi', 'Φ'), (r'\mathcal{T}', '𝒯'),
                (r'\mathcal{B}', 'ℬ'), (r'\mathcal{M}', 'ℳ'),
                (r'\text{risk}', 'risk'), (r'\text{Alert}', 'Alert'),
                (r'\text{Cascade}', 'Cascade'), (r'\text{Base}', 'Base'),
                (r'\to', '→'), (r'\ll', '≪'), (r'\_', '_'),
            ]
            for o, n in repl:
                clean = clean.replace(o, n)
            clean = clean.replace('{', '').replace('}', '').replace('\\', '')
            
            run = paragraph.add_run(clean)
            run.font.name = 'Cambria Math'
            run.font.italic = True
            run.font.size = Pt(10.5)
            run.font.color.rgb = RGBColor(26, 54, 93)
        else:
            # Regular text - handle bold and italic
            sub_parts = re.split(r'(\*\*.*?\*\*|\*.*?\*)', part)
            for sp in sub_parts:
                if sp.startswith('**') and sp.endswith('**'):
                    r = paragraph.add_run(sp[2:-2])
                    r.font.name = 'Times New Roman'
                    r.font.bold = True
                    r.font.size = Pt(11)
                elif sp.startswith('*') and sp.endswith('*'):
                    r = paragraph.add_run(sp[1:-1])
                    r.font.name = 'Times New Roman'
                    r.font.italic = True
                    r.font.size = Pt(11)
                else:
                    r = paragraph.add_run(sp)
                    r.font.name = 'Times New Roman'
                    r.font.size = Pt(11)


def generate_docx():
    with open(MD_PATH, "r", encoding="utf-8") as f:
        md_text = f.read()

    doc = Document()

    # Document margins: 1 inch (2.54 cm)
    for section in doc.sections:
        section.top_margin = Inches(1.0)
        section.bottom_margin = Inches(1.0)
        section.left_margin = Inches(1.0)
        section.right_margin = Inches(1.0)

    # Base Normal Style
    normal_style = doc.styles['Normal']
    normal_style.font.name = 'Times New Roman'
    normal_style.font.size = Pt(11)
    normal_style.paragraph_format.line_spacing = 1.25
    normal_style.paragraph_format.space_after = Pt(6)

    # Extract display math first to preserve indices
    display_math_blocks = []
    def save_display(m):
        display_math_blocks.append(m.group(1).strip())
        return f"===DISPLAY_MATH_{len(display_math_blocks)-1}==="

    md_clean = re.sub(r'\$\$(.+?)\$\$', save_display, md_text, flags=re.DOTALL)

    lines = md_clean.split('\n')
    i = 0
    in_table = False
    table_lines = []
    eq_counter = 1

    while i < len(lines):
        line = lines[i].strip()

        # Handle Table
        if line.startswith('|') and '|' in line[1:]:
            table_lines.append(line)
            in_table = True
            i += 1
            continue
        elif in_table:
            # End of table, process it
            if table_lines:
                rows_data = []
                for tl in table_lines:
                    # Skip delimiter row like |---|---|
                    if re.match(r'^\|[\s\-:|]+\|$', tl):
                        continue
                    cells = [c.strip() for c in tl.strip('|').split('|')]
                    rows_data.append(cells)
                
                if rows_data:
                    n_cols = max(len(r) for r in rows_data)
                    tbl = doc.add_table(rows=len(rows_data), cols=n_cols)
                    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
                    
                    for r_idx, r_data in enumerate(rows_data):
                        row = tbl.rows[r_idx]
                        for c_idx in range(n_cols):
                            cell = row.cells[c_idx]
                            set_cell_margins(cell, top=80, bottom=80, left=120, right=120)
                            val = r_data[c_idx] if c_idx < len(r_data) else ""
                            p = cell.paragraphs[0]
                            p.paragraph_format.space_before = Pt(2)
                            p.paragraph_format.space_after = Pt(2)
                            p.paragraph_format.line_spacing = 1.15
                            
                            if r_idx == 0:
                                # Header
                                add_inline_math_runs(p, val)
                                for run in p.runs:
                                    run.font.bold = True
                                    run.font.color.rgb = RGBColor(26, 54, 93)
                            else:
                                add_inline_math_runs(p, val)
            
            table_lines = []
            in_table = False
            # continue processing current non-table line

        # Skip empty lines
        if not line:
            i += 1
            continue

        # Display math placeholder
        if line.startswith("===DISPLAY_MATH_") and line.endswith("==="):
            m_idx = int(re.search(r'\d+', line).group())
            raw_math = display_math_blocks[m_idx]
            add_math_paragraph(doc, raw_math, eq_counter)
            eq_counter += 1
            i += 1
            continue

        # Headings
        if line.startswith('# '):
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_before = Pt(14)
            p.paragraph_format.space_after = Pt(8)
            run = p.add_run(line[2:].strip())
            run.font.name = 'Times New Roman'
            run.font.size = Pt(15)
            run.font.bold = True
            run.font.color.rgb = RGBColor(10, 37, 64)
            i += 1
            continue

        if line.startswith('## '):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(12)
            p.paragraph_format.space_after = Pt(6)
            run = p.add_run(line[3:].strip())
            run.font.name = 'Times New Roman'
            run.font.size = Pt(13)
            run.font.bold = True
            run.font.color.rgb = RGBColor(26, 54, 93)
            i += 1
            continue

        if line.startswith('### '):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(10)
            p.paragraph_format.space_after = Pt(4)
            run = p.add_run(line[4:].strip())
            run.font.name = 'Times New Roman'
            run.font.size = Pt(11.5)
            run.font.bold = True
            run.font.color.rgb = RGBColor(45, 55, 72)
            i += 1
            continue

        # Images: ![Figure N](path)
        img_match = re.match(r'!\[(Figure \d+[^\]]*)\]\((.*?)\)', line)
        if img_match:
            fig_title = img_match.group(1)
            img_rel_path = img_match.group(2)
            img_full_path = os.path.join(PROJECT_ROOT, img_rel_path)
            
            if os.path.exists(img_full_path):
                p_img = doc.add_paragraph()
                p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p_img.paragraph_format.space_before = Pt(10)
                p_img.paragraph_format.space_after = Pt(4)
                p_img.add_run().add_picture(img_full_path, width=Inches(5.8))
                
                # Check if next line is caption like *Figure N...*
                caption = fig_title
                if i + 1 < len(lines) and lines[i+1].strip().startswith('*Figure'):
                    caption = lines[i+1].strip().strip('*')
                    i += 1
                
                p_cap = doc.add_paragraph()
                p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p_cap.paragraph_format.space_before = Pt(2)
                p_cap.paragraph_format.space_after = Pt(10)
                r_cap = p_cap.add_run(caption)
                r_cap.font.name = 'Times New Roman'
                r_cap.font.italic = True
                r_cap.font.size = Pt(9.5)
                r_cap.font.color.rgb = RGBColor(74, 85, 104)
            i += 1
            continue

        # Table caption: **Bảng N...**
        if line.startswith('**Bảng') and line.endswith('**'):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(10)
            p.paragraph_format.space_after = Pt(4)
            run = p.add_run(line.strip('*'))
            run.font.name = 'Times New Roman'
            run.font.bold = True
            run.font.size = Pt(10.5)
            run.font.color.rgb = RGBColor(26, 54, 93)
            i += 1
            continue

        # Standard paragraph
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(6)
        p.paragraph_format.line_spacing = 1.25
        p.paragraph_format.first_line_indent = Inches(0.3)
        add_inline_math_runs(p, line)
        i += 1

    doc.save(DOCX_PATH)
    size = os.path.getsize(DOCX_PATH)
    print(f"\n=== DOCX GENERATION COMPLETED ===")
    print(f"Output: {DOCX_PATH}")
    print(f"Size: {size / 1024:.1f} KB")


if __name__ == "__main__":
    generate_docx()
