#!/usr/bin/env python3
"""
Convert ACADEMIC_PAPER.md to an official Eureka / Scopus-standard Academic PDF.
Matches the formatting and academic standards of MauThamKhao.pdf:
- Times New Roman typography, 11.5pt, 1.35 line height, 2.5cm margins
- Native MathML rendering via WeasyPrint (equations jump out of code blocks into proper math)
- Display math with centered alignment and right-aligned equation numbers (1), (2)...
- Inline math ($...$) rendered as smooth mathematical notation
- Eureka 28th Edition (2026) Anonymous Manuscript cover page
- Academic 3-line tables (Booktabs style)
- High-resolution figures with standardized figure captions
"""

import os
import re
import markdown
import latex2mathml.converter
from weasyprint import HTML

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(BASE_DIR)
MD_PATH = os.path.join(PROJECT_ROOT, "ACADEMIC_PAPER.md")
PDF_PATH = os.path.join(PROJECT_ROOT, "ACADEMIC_PAPER.pdf")

CSS_STYLE = """
@page {
    size: A4;
    margin: 2.5cm 2.0cm 2.5cm 2.5cm;
    @bottom-center {
        content: counter(page);
        font-family: "Times New Roman", "DejaVu Serif", serif;
        font-size: 10pt;
        color: #333333;
    }
    @top-right {
        content: "Euréka 2026 — Anonymous Manuscript";
        font-family: "Times New Roman", "DejaVu Serif", serif;
        font-size: 8.5pt;
        color: #777777;
        font-style: italic;
    }
}

@page:first {
    @top-right { content: none; }
    @bottom-center { content: none; }
}

body {
    font-family: "Times New Roman", "DejaVu Serif", "Liberation Serif", serif;
    font-size: 11.5pt;
    line-height: 1.38;
    color: #111111;
    background: #ffffff;
    text-align: justify;
    text-justify: inter-word;
}

/* Cover page elements */
.cover-container {
    text-align: center;
    padding-top: 2.0cm;
    height: 22.5cm;
    page-break-after: always;
}
.cover-award-header {
    font-size: 13.5pt;
    font-weight: bold;
    letter-spacing: 0.5px;
    color: #1A365D;
    line-height: 1.45;
    margin-bottom: 2.2cm;
}
.cover-report-type {
    font-size: 14.5pt;
    font-weight: bold;
    color: #2D3748;
    margin-bottom: 2.2cm;
    letter-spacing: 1px;
}
.cover-title {
    font-size: 16.5pt;
    font-weight: bold;
    color: #0A2540;
    line-height: 1.38;
    margin-bottom: 2.5cm;
    padding: 0 0.5cm;
    text-transform: uppercase;
}
.cover-field {
    font-size: 12pt;
    font-weight: bold;
    color: #2D3748;
    margin-bottom: 1.8cm;
}
.cover-anonymous {
    font-size: 12pt;
    font-weight: bold;
    color: #C53030;
    letter-spacing: 1px;
    margin-bottom: 2.5cm;
    line-height: 1.4;
}
.cover-year {
    font-size: 13pt;
    font-weight: bold;
    color: #2D3748;
}

/* Headings */
h1 {
    font-size: 16pt;
    font-weight: bold;
    color: #0A2540;
    margin-top: 22pt;
    margin-bottom: 10pt;
    line-height: 1.25;
    page-break-after: avoid;
}

h2 {
    font-size: 13.5pt;
    font-weight: bold;
    color: #1A365D;
    margin-top: 18pt;
    margin-bottom: 8pt;
    border-bottom: 1px solid #CBD5E0;
    padding-bottom: 3pt;
    page-break-after: avoid;
}

h3 {
    font-size: 12pt;
    font-weight: bold;
    color: #2D3748;
    margin-top: 14pt;
    margin-bottom: 6pt;
    page-break-after: avoid;
}

h4 {
    font-size: 11.5pt;
    font-weight: bold;
    color: #4A5568;
    margin-top: 10pt;
    margin-bottom: 4pt;
    page-break-after: avoid;
}

p {
    margin-top: 0;
    margin-bottom: 8pt;
    text-indent: 0.8cm;
}

p.no-indent {
    text-indent: 0;
}

/* Academic Tables (Booktabs style) */
table {
    width: 100%;
    border-collapse: collapse;
    margin: 12pt 0;
    font-size: 9.8pt;
    line-height: 1.3;
    page-break-inside: avoid;
}

th, td {
    padding: 5pt 7pt;
    text-align: left;
    vertical-align: middle;
}

thead tr:first-child th {
    border-top: 2.0pt solid #111111;
    border-bottom: 1.2pt solid #111111;
    font-weight: bold;
    background-color: #F7FAFC;
    color: #1A365D;
}

tbody tr:last-child td {
    border-bottom: 2.0pt solid #111111;
}

tbody tr:nth-child(even) {
    background-color: #F8FAFC;
}

tbody td {
    border-bottom: 0.5pt solid #E2E8F0;
}

.table-caption {
    font-size: 10.5pt;
    font-weight: bold;
    color: #1A365D;
    margin-top: 12pt;
    margin-bottom: 4pt;
    text-align: left;
    page-break-after: avoid;
}

/* Figures */
figure {
    margin: 14pt auto;
    text-align: center;
    page-break-inside: avoid;
}

figure img {
    max-width: 95%;
    max-height: 13.5cm;
    height: auto;
    display: block;
    margin: 0 auto;
    border: 0.5pt solid #CBD5E0;
    border-radius: 2px;
}

.figure-caption {
    font-size: 10pt;
    font-style: italic;
    color: #4A5568;
    margin-top: 6pt;
    text-align: center;
    page-break-before: avoid;
}

/* Math Styles */
.math-display {
    width: 100%;
    margin: 12pt 0;
    page-break-inside: avoid;
}

.math-table {
    width: 100%;
    border-collapse: collapse;
    border: none !important;
}

.math-table tr, .math-table td {
    border: none !important;
    background: transparent !important;
    padding: 4pt 0 !important;
}

.math-cell {
    text-align: center !important;
    vertical-align: middle;
}

.math-eqno {
    width: 50px;
    text-align: right !important;
    font-family: "Times New Roman", serif;
    font-size: 11pt;
    font-weight: bold;
    color: #1A365D;
    vertical-align: middle;
}

.math-inline {
    display: inline;
}

math {
    font-family: "Cambria Math", "DejaVu Serif", "Times New Roman", serif;
    font-size: 11.5pt;
}

/* Lists */
ul, ol {
    margin-top: 0;
    margin-bottom: 8pt;
    padding-left: 1.2cm;
}

li {
    margin-bottom: 3pt;
}

/* Page break helper */
.page-break {
    page-break-before: always;
}

hr {
    border: none;
    border-top: 0.8pt solid #CBD5E0;
    margin: 16pt 0;
}
"""

HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<title>Blockchain AI Sentinel — Scientific Research Report</title>
<style>
{css}
</style>
</head>
<body>
{body}
</body>
</html>"""


def process_math_and_markdown(md_text):
    """
    Carefully extract display math and inline math, convert to MathML,
    and prevent markdown from destroying equations.
    """
    # Step 1: Extract display math blocks ($$...$$)
    display_blocks = []
    def save_display(m):
        raw = m.group(1).strip()
        display_blocks.append(raw)
        return f"DIVMATHBLOCKXYZ{len(display_blocks)-1}DIV"

    md_text = re.sub(r"\$\$(.+?)\$\$", save_display, md_text, flags=re.DOTALL)

    # Step 2: Convert inline math ($...$)
    def convert_inline(m):
        latex = m.group(1).strip()
        try:
            mathml = latex2mathml.converter.convert(latex)
            return f'<span class="math-inline">{mathml}</span>'
        except Exception:
            return f"${latex}$"

    md_text = re.sub(r"(?<!\$)\$([^\$\n]+?)\$(?!\$)", convert_inline, md_text)

    # Step 3: Format cover page (ZERO leading indentation so markdown won't treat it as code block)
    cover_match = re.search(
        r"# GIẢI THƯỞNG SINH VIÊN NGHIÊN CỨU KHOA HỌC EURÉKA — LẦN THỨ 28, NĂM 2026\s+"
        r"## BÁO CÁO NGHIÊN CỨU KHOA HỌC\s+"
        r"# (.*?)\s+"
        r"\*\*LĨNH VỰC:\*\*\s*(.*?)\s+"
        r"\*\*BẢN BÁO CÁO GIẤU TÊN ĐỂ PHẢN BIỆN KHOA HỌC.*?\*\*\s+"
        r"\*\*NĂM THỰC HIỆN:\*\*\s*(.*?)\s+---",
        md_text,
        re.DOTALL
    )

    if cover_match:
        title = cover_match.group(1).strip()
        field = cover_match.group(2).strip()
        year = cover_match.group(3).strip()

        cover_html = (
            '<div class="cover-container">\n'
            '<div class="cover-award-header">'
            'GIẢI THƯỞNG SINH VIÊN NGHIÊN CỨU KHOA HỌC EURÉKA<br>'
            f'LẦN THỨ 28 - NĂM {year}'
            '</div>\n'
            '<div class="cover-report-type">'
            'BÁO CÁO NGHIÊN CỨU KHOA HỌC'
            '</div>\n'
            f'<div class="cover-title">{title}</div>\n'
            f'<div class="cover-field">LĨNH VỰC: {field.upper()}</div>\n'
            '<div class="cover-anonymous">'
            'BẢN BÁO CÁO GIẤU TÊN ĐỂ PHẢN BIỆN KHOA HỌC<br>'
            '(ANONYMOUS MANUSCRIPT FOR SCIENTIFIC REVIEW)'
            '</div>\n'
            f'<div class="cover-year">{year}</div>\n'
            '</div>\n'
        )
        md_text = md_text[:cover_match.start()] + cover_html + md_text[cover_match.end():]

    # Step 4: Convert Markdown image syntax to figures with captions
    md_text = re.sub(
        r'!\[(Figure \d+[^\]]*)\]\((.*?)\)\s*\n\*(Figure \d+[^*]*)\*',
        lambda m: f'<figure><img src="{m.group(2)}" alt="{m.group(1)}"><div class="figure-caption">{m.group(3)}</div></figure>',
        md_text
    )
    md_text = re.sub(
        r'!\[(Figure \d+[^\]]*)\]\((.*?)\)',
        lambda m: f'<figure><img src="{m.group(2)}" alt="{m.group(1)}"><div class="figure-caption">{m.group(1)}</div></figure>',
        md_text
    )

    # Step 5: Convert table captions
    md_text = re.sub(
        r'^\*\*(Bảng \d+\..*?)\*\*',
        r'<div class="table-caption">\1</div>',
        md_text,
        flags=re.MULTILINE
    )

    # Step 6: Convert via markdown parser
    md = markdown.Markdown(
        extensions=[
            "tables",
            "fenced_code",
            "attr_list",
            "def_list",
        ]
    )
    html_body = md.convert(md_text)

    # Step 7: Restore display math with MathML and equation numbers
    eq_counter = 1
    for idx, raw_latex in enumerate(display_blocks):
        placeholder = f"DIVMATHBLOCKXYZ{idx}DIV"
        try:
            mathml = latex2mathml.converter.convert(raw_latex)
            display_html = (
                f'<div class="math-display">'
                f'<table class="math-table"><tr>'
                f'<td class="math-cell">{mathml}</td>'
                f'<td class="math-eqno">({eq_counter})</td>'
                f'</tr></table></div>'
            )
            eq_counter += 1
        except Exception as e:
            display_html = f'<div class="math-display"><code>{raw_latex}</code></div>'

        # Replace wrapped in <p> or plain
        html_body = html_body.replace(f"<p>{placeholder}</p>", display_html)
        html_body = html_body.replace(placeholder, display_html)

    # Clean up extra <p> tags around block elements
    html_body = re.sub(r'<p>(<figure>.*?</figure>)</p>', r'\1', html_body, flags=re.DOTALL)
    html_body = re.sub(r'<p>(<div class="table-caption">.*?</div>)</p>', r'\1', html_body, flags=re.DOTALL)
    html_body = re.sub(r'<p>(<div class="math-display">.*?</div>)</p>', r'\1', html_body, flags=re.DOTALL)

    return HTML_TEMPLATE.format(css=CSS_STYLE, body=html_body)


def main():
    print(f"Reading markdown from: {MD_PATH}")
    with open(MD_PATH, "r", encoding="utf-8") as f:
        md_content = f.read()

    print("Converting Markdown and LaTeX math to HTML with MathML...")
    html_content = process_math_and_markdown(md_content)

    # Save debug HTML
    debug_html_path = os.path.join(PROJECT_ROOT, "ACADEMIC_PAPER_RENDERED.html")
    with open(debug_html_path, "w", encoding="utf-8") as f:
        f.write(html_content)
    print(f"Debug HTML written to: {debug_html_path}")

    print("Compiling PDF with WeasyPrint...")
    html_doc = HTML(string=html_content, base_url=PROJECT_ROOT)
    html_doc.write_pdf(
        PDF_PATH,
        presentational_hints=True,
    )

    size = os.path.getsize(PDF_PATH)
    rendered_doc = html_doc.render()
    page_count = len(rendered_doc.pages)

    print(f"\n=== PDF GENERATION COMPLETED ===")
    print(f"Output: {PDF_PATH}")
    print(f"Size: {size / 1024:.1f} KB")
    print(f"Total Pages: {page_count} (Reference target: ~20-24 pages)")


if __name__ == "__main__":
    main()
