"""견적서(이미지) → 품목 표 자동 추출 PoC: OCR(kor+eng) 후 행 단위로 묶고, 장비 사전으로 분류"""
import sys,re,json,pytesseract
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGB');W,H=im.size
im=im.resize((W*2,H*2))
d=pytesseract.image_to_data(im,lang='kor+eng',config='--psm 6',output_type=pytesseract.Output.DICT)
rows={}
for i,t in enumerate(d['text']):
    if not t.strip():continue
    key=(d['block_num'][i],d['par_num'][i],d['line_num'][i])
    rows.setdefault(key,[]).append((d['left'][i],t))
LIB=[('wall_led',r'Led Display(?!.*플렉)|백월'),('flex_led',r'플렉시블|플렉'),('floor_led',r'Floor|바닥'),('ceil_led',r'천정'),
 ('processor',r'Processor|novastar'),('moving_head',r'무빙|beam'),('par',r'PAR'),('led_bar',r'LED ?bar'),('cob',r'COB'),
 ('gimbal_light',r'짐볼'),('white_panel',r'WHITE|PANEL'),('hazer',r'헤이저머신|1500W'),('fog',r'포그 ?머신|2000W')]
out=[]
for k in sorted(rows):
    line=' '.join(t for _,t in sorted(rows[k]))
    nums=[int(x.replace(',','')) for x in re.findall(r'\d{1,3}(?:,\d{3})+',line)]
    typ=next((t for t,p in LIB if re.search(p,line,re.I)),None)
    if typ and nums:
        qty=re.search(r'\s(\d{1,3})\s+(?:식|EA|품|box)',line)
        out.append({'type':typ,'qty':int(qty.group(1)) if qty else None,'unit_price':nums[0] if len(nums)>1 else None,'amount':nums[-1],'raw':line[:70]})
print(json.dumps(out,ensure_ascii=False,indent=1))
