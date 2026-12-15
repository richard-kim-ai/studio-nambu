# 추출기 시험 코드 (PoC)

- `extract_plan.py 배치도.pdf` — CAD 벡터 PDF에서 치수(빨간 치수선 + OCR), 축척, 벽 LED 캐비닛, 천정/바닥 LED 격자를 JSON으로 추출
- `extract_quote.py 견적서.png` — 견적서 이미지 OCR(kor+eng) 후 장비 사전 키워드로 분류 (정확도 한계 확인용)
- `pdf_to_dxf.py 도면.pdf` — CAD 벡터 PDF의 검은 선·사각형을 DXF로 변환 (새 현장 화면 `app/new.html`의 도면 넣기용)

필요 패키지: pdfplumber, numpy, pillow, pytesseract (+ tesseract kor 언어팩)
