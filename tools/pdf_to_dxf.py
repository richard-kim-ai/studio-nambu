"""CAD 벡터 PDF → DXF 변환 (새 현장 화면의 '도면 넣기'에 넣을 수 있게).
검은 선으로 그린 사각형·직선·꺾은선만 옮긴다. 치수선(빨강·초록)과 글자는 뺀다.
PDF에는 축척이 없으므로 좌표 단위는 pt 그대로이며, 격자 수(열×단)와 비율을 읽는 용도다.

사용: python3 tools/pdf_to_dxf.py 도면.pdf [출력.dxf]     (필요 패키지: pdfplumber)"""
import sys, pdfplumber

src = sys.argv[1]
dst = sys.argv[2] if len(sys.argv) > 2 else src.rsplit('.', 1)[0] + '.dxf'
black = lambda o: str(o.get('stroking_color')) in ('0.0', '0', '(0.0, 0.0, 0.0)', '[0.0]', '(0,)', '(0.0,)')
out = ['0', 'SECTION', '2', 'ENTITIES']
with pdfplumber.open(src) as pdf:
    for n, pg in enumerate(pdf.pages):
        ox = n * (float(pg.width) + 50)  # 여러 쪽은 옆으로 늘어놓는다
        pt = lambda x, y: (str(round(float(x) + ox, 3)), str(round(-float(y), 3)))
        for r in pg.rects:
            if not black(r): continue
            out += ['0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1']
            for x, y in [(r['x0'], r['top']), (r['x1'], r['top']), (r['x1'], r['bottom']), (r['x0'], r['bottom'])]:
                px, py = pt(x, y); out += ['10', px, '20', py]
        for l in pg.lines:
            if not black(l): continue
            (ax, ay), (bx, by) = pt(l['x0'], l['top']), pt(l['x1'], l['bottom'])
            out += ['0', 'LINE', '8', '0', '10', ax, '20', ay, '11', bx, '21', by]
        for c in pg.curves:
            if not black(c): continue
            for a, b in zip(c['pts'], c['pts'][1:]):
                (ax, ay), (bx, by) = pt(*a), pt(*b)
                out += ['0', 'LINE', '8', '0', '10', ax, '20', ay, '11', bx, '21', by]
out += ['0', 'ENDSEC', '0', 'EOF']
open(dst, 'w').write('\n'.join(out) + '\n')
print(dst)
