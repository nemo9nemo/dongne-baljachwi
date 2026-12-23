# 👣 동네 발자취

다녀온 역을 지하철 노선도에 채워 가며 사진과 일기로 추억을 남기는 개인 기록 앱.
로그인 없이 기록과 사진을 휴대폰 안에만 저장하고, 다녀온 역이 노선도 위에 노랗게 채워진다.

<p>
  <img src="docs/store/screenshots/01-map.png" width="200" alt="노선도 지도 화면">
  <img src="docs/store/screenshots/02-station-sheet.png" width="200" alt="역 시트와 방문 스탬프">
  <img src="docs/store/screenshots/03-records.png" width="200" alt="기록 목록">
  <img src="docs/store/screenshots/06-map-dark.png" width="200" alt="다크 모드 지도">
</p>

## 주요 기능

- **노선도 지도** — 수도권 1~9호선과 광역·경전철 646역을 수평·수직·45°로 정돈한 직접 그린 노선도. 확대하면 다녀온 역이 사진 핀으로 바뀐다.
- **기록** — 역마다 사진·장소·이야기·기분·날씨·태그를 남기고, 목록/사진 보기와 검색으로 돌아본다.
- **기기 저장** — 회원가입 없음. Android는 SQLite와 앱 전용 사진 파일, 웹은 IndexedDB. 사진의 위치 정보(EXIF)는 저장 전에 지운다.
- **암호화 백업** — 글과 사진 전체를 AES-256-GCM 파일로 백업하고, 다른 기기에서 복원한다(같은 맵에 합치고 중복은 건너뜀).
- **화면 모드** — 시스템/라이트/다크.
- **1:1 공유** — 코드·승인 후 WebRTC로 맵을 공유한다. 운영 공유 서버 배포 전이라 첫 출시 빌드에서는 숨긴다.

## 기술 스택

| 항목 | 결정 |
|---|---|
| 프레임워크 | Vite + React + TypeScript (SPA) |
| 앱 | Capacitor 8 Android |
| 기기 저장 | Android: SQLite + 앱 전용 사진 파일 / 브라우저: IndexedDB |
| 노선도 | 직접 그린 SVG + 빌드 스크립트가 만드는 좌표 데이터 |
| 역 좌표 원본 | 전국도시철도역사정보표준데이터 (공공데이터포털) |
| 공유 | 코드·승인·WebRTC, 소규모 연결 서버(`scripts/sharing`) |
| 기존 서버 앱 | `VITE_STORAGE_BACKEND=supabase`로 보존 |

## 시작하기

```bash
npm install
npm run dev
```

기록 없이 열면 "어느 역에서 시작할까요?" 카드가 나온다.

### 주요 스크립트

| 명령 | 설명 |
|---|---|
| `npm run dev` / `npm run build` | 개발 서버 / 타입 검사 + 프로덕션 빌드 |
| `npm run lint` | oxlint |
| `npm run test:local` | 실제 앱 저장·백업·복원·두 브라우저 공유 통합 테스트 |
| `npm run test:line-map` | 노선도 정돈 회귀 테스트 |
| `npm run line-map:build` / `line-map:check` | 노선도 좌표 생성 / 산출물·정합성 검사 |
| `npm run test:design` | 라이트·다크 색 대비 검사 |
| `npm run test:sharing` | 공유 연결 서버 권한·만료·요청 제한 |
| `npm run android:apk` / `android:release` | 디버그 APK / 서명된 출시 AAB·APK |
| `npm run test:android` | 에뮬레이터 자동 검증 ([설정](docs/ANDROID-DEVICE-QA.md)) |
| `npm run share:server` | 독립 공유 연결 서버 ([배포](docs/SHARING-DEPLOY.md)) |

## 현재 상태

기능과 UI 개편(지도 중심 화면, 연노랑 포인트, 다크 모드)은 끝났고 출시를 준비 중이다.
남은 일은 웹 배포와 개인정보 처리방침 URL 등록, Play Console 등록, 비공개 테스트, 실기기 확인이다.
자세한 내용은 [진행 현황](docs/PROGRESS.md)을 본다.

## 문서

- [`docs/PROGRESS.md`](docs/PROGRESS.md) — 진행 현황
- [`docs/PRD.md`](docs/PRD.md) — 기획 원문
- [`docs/specs/`](docs/specs) — 기능별 상세 스펙 (노선도 정돈은 [15번](docs/specs/15-reference-style-line-map.md))
- [`docs/decisions/`](docs/decisions) — 되돌리기 어려운 결정 기록 (ADR)
- [`docs/RELEASE-QA-2026-12-22.md`](docs/RELEASE-QA-2026-12-22.md) · [`docs/SECURITY-REVIEW-2026-12-23.md`](docs/SECURITY-REVIEW-2026-12-23.md) · [`docs/QA-REVIEW-2026-12-23.md`](docs/QA-REVIEW-2026-12-23.md) — 출시 점검·보안·코드 리뷰
- [`docs/store/LISTING.md`](docs/store/LISTING.md) — 스토어 등록 자료
- [`privacy.html`](privacy.html) — 개인정보 처리방침

## 협업 구조

작업은 6개 역할로 나뉜다 (`.claude/agents/`): 기획자 · 개발자(프론트) · 개발자(백엔드) ·
디자이너 · QA · API 테스터. 작업 흐름과 공통 규약은 [`CLAUDE.md`](CLAUDE.md) 참고.
