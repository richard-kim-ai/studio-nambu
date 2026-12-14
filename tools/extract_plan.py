"""LED 배치도 PDF → 장면 스펙(JSON) 자동 추출 PoC
1) 빨간 치수선 + 그 옆 숫자(OCR)로 도면 축척(mm/pt) 계산
2) 사각형 객체를 크기로 분류: 얇은 띠 = 벽 LED 캐비닛, 격자 셀 = 천정/바닥 LED 캐비닛
3) 캐비닛 실제 크기, 벽별 수량, 격자 블록(행×열) 산출"""
import sys,json,collections
import pdfplumber,numpy as np,pytesseract
from PIL import Image
path=sys.argv[1]
pg=pdfplumber.open(path).pages[0]
DPI=250;S=DPI/72
img=pg.to_image(resolution=DPI).original.convert('RGB');A=np.array(img).astype(int)
red=(A[:,:,0]>150)&(A[:,:,1]<90)&(A[:,:,2]<90)
# 1) 치수선: 빨간 선 중 긴 것
dims=[]
for l in pg.lines:
    if str(l.get('stroking_color'))!='(1.0, 0.0, 0.0)':continue
    L=max(l['x1']-l['x0'],l['bottom']-l['top'])
    if L<150:continue
    vert=(l['x1']-l['x0'])<1
    cx,cy=(l['x0']+l['x1'])/2,(l['top']+l['bottom'])/2
    # 치수선 근처 빨간 글자 영역 탐색
    if vert: box=[cx-30,cy-60,cx+30,cy+60]
    else:    box=[cx-60,cy-16,cx+60,cy+22]
    x0,y0,x1,y1=[int(v*S) for v in box];m=red[max(0,y0):y1,max(0,x0):x1].copy()
    # 선 자체 제거
    if vert: m[:,max(0,int(cx*S)-x0-4):int(cx*S)-x0+4]=False
    else:    m[max(0,int(cy*S)-y0-2):int(cy*S)-y0+2,:]=False
    ys,xs=np.nonzero(m)
    if len(xs)==0:continue
    crop=img.crop((x0+xs.min()-6,y0+ys.min()-6,x0+xs.max()+6,y0+ys.max()+6))
    best=None
    for rot in(0,90,-90,180):
        t=pytesseract.image_to_string(crop.rotate(rot,expand=True),config='--psm 7 -c tessedit_char_whitelist=0123456789').strip()
        if t.isdigit() and 100<=int(t)<=100000 and (best is None or len(t)>len(best)):best=t
    if best:dims.append({'mm':int(best),'pt':L,'dir':'v' if vert else 'h','mm_per_pt':int(best)/L})
scale=float(np.median([d['mm_per_pt'] for d in dims]))
# 2) 사각형 분류
R=[r for r in pg.rects if str(r.get('stroking_color'))=='0.0']
thin=[r for r in R if min(r['width'],r['height'])<5]
cells=[r for r in R if min(r['width'],r['height'])>=5]
def mm(v):return round(v*scale)
wall=collections.defaultdict(list)
for r in thin:
    key=('x',round(r['x0'])) if r['width']<5 else ('y',round(r['top']))
    wall[key].append(r)
walls=[{'line':k[0]+'='+str(k[1]),'cabinets':len(v),'cabinet_mm':mm(max(v[0]['width'],v[0]['height'])),'length_mm':mm(sum(max(r['width'],r['height']) for r in v))} for k,v in wall.items()]
# 격자 블록: 셀을 연결 요소로 묶기
cells.sort(key=lambda r:(r['top'],r['x0']));blocks=[]
for c in cells:
    for b in blocks:
        if any(abs(c['x0']-o['x0'])<45 and abs(c['top']-o['top'])<35 for o in b):b.append(c);break
    else:blocks.append([c])
grid=[]
for b in blocks:
    xs=sorted(set(round(c['x0']) for c in b));ys=sorted(set(round(c['top']) for c in b))
    grid.append({'cols':len(xs),'rows':len(ys),'cells':len(b),'cabinet_mm':[mm(b[0]['width']),mm(b[0]['height'])],
      'size_mm':[mm(max(c['x1'] for c in b)-min(c['x0'] for c in b)),mm(max(c['bottom'] for c in b)-min(c['top'] for c in b))]})
print(json.dumps({'dimensions':[{k:(round(v,3) if isinstance(v,float) else v) for k,v in d.items()} for d in dims],'mm_per_pt':round(scale,3),'walls':walls,'grid_blocks':grid},ensure_ascii=False,indent=1))
