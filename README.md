# State First — 주(州)부터 고르는 유학 매칭

성적에 대학을 맞추는 대신, 22문항 설문으로 미국 주 / 캐나다 주를 먼저 고르고 그 안에서 대학을 추천하는 프로토타입.

- 단일 파일: `index.html` (HTML + CSS + vanilla JS, 외부 의존성은 Google Fonts뿐)
- 매칭: 예산·국가·성적 하드 필터 → 6개 요소별 중심화 코사인 유사도(각도형) → 1~3순위 가중 평균(×1.5 / ×1.3 / ×1.1) → 인기도 보정
- 선택 문항 2개(`type:'text'`): `dream`(Part 4) 가고 싶은 대학 — 67개 대학 이름·한국어 표기·약칭(토론토대, UofT, UBC, 워털루, 맥길 등, `UNI_ALIAS`)·도시명으로 자동완성(자체 드롭다운). 데이터에 있는 학교를 고르거나 정확히 적으면 `A.dream = {n, matched:true}`, 없는 이름은 적은 그대로 `matched:false` · `note`(Part 5, 500자) 자유 메모 — `A.note`에 저장되고 상담 신청 메모의 초기값으로 들어간다. 둘 다 매칭 점수에는 영향 없음
- 비슷한 학교: 희망 대학이 데이터에 있으면 결과 화면·복사 텍스트에 "OO와 비슷한 학교" 5곳(본인 제외, 국가를 하나만 골랐으면 그 국가 안에서). 유사도 = 1 − √(Σw·(a−b)² / Σw), 즉 특성값 20차원(vibe 4개·규모·한인·네임밸류·치안·교통·사교성·학업 강도·세미나·기숙사·Co-op·연구·역사 캠퍼스·기후 3개·적설, 모두 0~1)의 가중 정규화 유클리드 거리. TOP 8 매칭 점수(`runMatch`)와는 독립이며, 예산·국가 필터를 통과한 학교는 매칭 순위·매칭률도 함께 표기. 데이터에 없는 이름이면 결과 상단에 안내 한 줄만
- 데이터: 대학 67개, 주/도 32개
  - 비용: 2025-26 각 대학 공식 국제학생 학비+필수비용+기숙사·식비(현지 통화). 실행 시 open.er-api.com 환율로 원화 환산 (실패 시 기본값)
  - 입학 난이도: 미국은 최근 합격률, 캐나다는 Maclean's 2025 신입생 평균 입학 성적(≥90 → 도전, ≥87.5 → 적정, 그 외 안정 기준; 대학 단위라 프로그램별 편차 있음) · 규모: 학부 재학생 수 · Co-op: 공식 제도 유무
  - 치안: FBI 도시별 폭력범죄율(2024) / 캐나다 통계청 CMA 폭력범죄심각도지수(2024)
  - 한인 인프라: 광역권 한인 인구(미국 ACS 2020-24, 캐나다 2021 센서스) + 대학별 한국 유학생 수(미공개 시 재학생의 0.6%로 추정)
  - 메트로: 광역권 인구(미국 Census MSA 2025 추계, 캐나다 2021 CMA) + 도시 인구 · 칼리지타운: 전체 재학생 ÷ 도시 인구 · 테크 허브: CBRE Scoring Tech Talent 2024-26 광역권 테크 인력 수와 시장 순위
  - 자연 친화도: 가장 가까운 자연(국립·주립공원, 바다, 스키장)과 국립공원급 대형 자연까지의 차량 시간 + 광역권 인구밀도
  - 기숙사 문화: 미국은 Common Data Set F1 교내 거주 학부생 비율, 캐나다는 대학 기숙사 수용 인원 ÷ 학부 재학생 수
  - 스포츠 직관: NCAA/U SPORTS 리그 수준 + 홈 풋볼 평균 관중(NCAA 2025) · 직접 운동: 학생 1인당 레크리에이션 센터 면적 + 클럽 스포츠 수 · 커리어: PitchBook 2025 학부 창업자 순위 + 학생 단체 수 + 창업 허브
  - 캠퍼스 건축(역사 캠퍼스 지수): 설립 연도 + 사적 등재 건물 수 + 위키백과 기재 건축 양식
  - 네임밸류: 미국은 US News 2027 Best Colleges 종합 순위(National Universities / National Liberal Arts Colleges, LAC는 순위×2.5로 전국 환산), 캐나다는 Maclean's 2026 카테고리 순위(의대·박사/종합/학부 중심을 전국 환산) 60% + US News Best Global Universities 2025-26 세계 순위 40%. 환산 순위를 로그 보간(1위 1.0 … 250위 0.35)
  - 전공 강점: 미국은 US News 2027 학부 프로그램 순위(공학·CS·경영·심리·경제), 캐나다는 Maclean's 2025 프로그램 top 20(공학·CS·경영). STEM=max(공학, CS), 경영, 인문사회=max(심리, 경제; 미국만). 순위 목록 밖이면 추정치를 0.65로 상한. 카드에는 원래 순위를 그대로 표기
  - 예술·일상 취미 동아리, 바이오·디자인 전공 강점 지표는 추정치(적합한 공개 순위 없음)
- 상담 신청: 결과 화면에서 관심 학교를 체크하고 하단 "상담 신청"으로 이름·연락처·학년·메모를 보내면 Firestore `inquiries` 컬렉션에 저장(선택 학교·설문 응답·매칭 결과 포함; 비슷한 학교 카드에서도 관심 학교를 체크할 수 있고, 희망 대학은 `answers.dream`, 비슷한 학교 목록은 `results.similar`로 함께 간다. 관심 학교는 규칙상 12곳까지). 규칙은 `firestore.rules`(생성만 허용, 읽기는 콘솔). 서비스 범위·가격 문구는 `index.html`의 `CONSULT` 객체에서 수정
  - 접수 알림: `functions/index.js`의 `notifyInquiry`(2세대, Node 22, us-central1)가 `inquiries` 생성 시 Slack Incoming Webhook으로 운영 채널에 메시지를 보낸다(이름·연락처·학년·메모·관심 학교·매칭 TOP 8·지역 TOP 3·접수 시각 KST·Firestore 콘솔 링크). 중복 전달 방지용으로 `notifications/<id>` 문서를 쓴다. 필요한 계정 설정: ① 프로젝트를 Blaze 요금제로 전환(함수 배포 조건), ② Slack 앱 만들기(api.slack.com/apps → Create New App → From an app manifest → `functions/slack-app-manifest.json` 붙여넣기 → Install → 알림 채널 선택 → Incoming Webhooks의 URL 복사), ③ `firebase functions:secrets:set SLACK_WEBHOOK_URL`로 URL 저장, ④ `firebase deploy --only functions`. 로컬 확인: `functions/.secret.local`에 `SLACK_WEBHOOK_URL=http://127.0.0.1:8599/hook`을 두고 `cd functions && npm install && npm test`(에뮬레이터에서 문서 생성→함수→가짜 웹훅 수신까지 검사)

- 이용 집계: Firebase Analytics(GA4)로 `survey_start`(첫 문항 답변) · `survey_complete`(결과 화면 도달, 파라미터 `country`·`grade`) · `inquiry_submit`(상담 신청 성공) 이벤트를 보낸다. SDK는 첫 화면이 그려진 뒤 idle 시점에 동적 import되고, `FIREBASE.measurementId`가 비어 있거나 localhost면 전송하지 않는다. 보는 곳: Firebase 콘솔 → Analytics → 이벤트(건수) / 대시보드(활성 사용자 = 대략의 고유 방문자), 실시간은 GA4 Realtime(https://analytics.google.com/analytics/web/#/p570876851/realtime/overview, 최근 30분 이벤트·활성 사용자). GA는 연결돼 있음(속성 `state-first` 570876851, 웹 스트림 `state-first-web`); 다른 프로젝트에서 처음 켤 때는 프로젝트 설정 → 통합 → Google Analytics 사용 설정 → 생긴 `measurementId`(G-…)를 `index.html`의 `FIREBASE`에 넣기

로컬 실행:

```bash
python3 -m http.server 8765
```

브라우저에서 http://localhost:8765 열기.
