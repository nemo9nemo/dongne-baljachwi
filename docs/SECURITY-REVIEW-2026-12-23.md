# 보안 점검 — 2026-12-23

대상: `feat/ui-redesign`의 첫 출시 구성(기기 저장, 공유 숨김, Android 앱 + 웹 처리방침).
아래는 실제로 명령을 돌리거나 코드를 읽어 확인한 결과만 적는다. 외부 침투 테스트나 실기기 검사는 하지 않았다.

## 결론

출시를 막는 보안 결함은 찾지 못했다. 의존성 취약점은 `npm audit fix`로 앱에 들어가는 패키지 0건이 됐고,
공유 서버는 공유를 켜기 전에 보완할 점이 있다(아래 5장).

## 1. 비밀값 노출 — 문제 없음

- `.env.local`의 5개 값(Supabase URL·anon·service_role, 카카오, TAGO)을 실제 값으로 `dist/`, Android 웹 자산,
  출시 APK(1261개 항목), AAB(1270개 항목)에서 찾았다. 하나도 없다. JWT 형태 문자열도 없다.
- 서명 키·암호는 저장소 밖(`~/.config/dongne-baljachwi/android-signing/`)에 있고, git 이력에도 키·JWT가 없다.
- **조치:** `.gitignore`가 `*.local`만 막고 있어 `.env`·`.env.production` 같은 이름은 실수로 커밋될 수 있었다.
  `.env`, `.env.*`(예시 파일 제외)를 추가했다.

## 2. Android 설정 — 문제 없음

출시 APK의 매니페스트(`aapt2 dump`)로 확인했다.

- 디버그 가능 아님, 평문 HTTP 허용 없음(targetSdk 36 기본), `allowMixedContent: false`.
- 권한은 `INTERNET`뿐(생체 인증 권한은 이전에 제거).
- `allowBackup=false`와 백업·기기 이전 제외 규칙 — 클라우드로 기록이나 토큰이 복제되지 않는다.
- 외부에 열린 구성요소는 런처 화면과 AndroidX 프로필 수신기(`DUMP` 권한 필요)뿐. FileProvider는 비공개이고
  `cache/backups/`만 공유한다.
- WebView 원격 디버깅은 Capacitor가 디버그 빌드에서만 켠다.

## 3. 화면 입력 처리(XSS) — 문제 없음

- `src/local`, `src/lib`, `src/privacy`에 `innerHTML`·`dangerouslySetInnerHTML`·`eval`·`window.open`이 없다.
  기록·공유받은 맵의 글은 React 텍스트로만 그린다.
- 링크·이미지 주소는 앱이 만든 `blob:` 주소뿐이다.
- **조치:** `vercel.json`에 보안 헤더를 추가했다 — `nosniff`, `Referrer-Policy`, 다른 사이트가 페이지를 틀에 넣지
  못하게 하는 `frame-ancestors 'self'`, `object-src 'none'`, 카메라·마이크·위치 차단. 배포 전이라 실제 응답
  헤더는 확인하지 못했다. 스크립트 출처까지 제한하는 전체 CSP는 넣지 않았다(아래 6장).

## 4. 백업 암호화·사진 — 문제 없음

- AES-256-GCM, 파일마다 무작위 salt 16바이트·IV 12바이트, 헤더를 추가 인증 데이터로 묶는다. 키는
  PBKDF2-SHA256 31만 회, 암호 8자 이상.
- 복원은 크기 상한, 형식 표지, 목록·사진 개수 일치, 사진마다 SHA-256 대조, 남는 바이트 거부까지 검사하고
  모두 새 ID로 들여온다. 조작된 파일은 거부된다.
- 사진은 JPEG·PNG·WebP만 받고 캔버스로 다시 인코딩해 위치 등 EXIF를 지운다.
- 참고: PBKDF2 반복은 현재 OWASP 권고(60만 회)보다 낮다. 형식 버전을 올리며 바꿔야 해서 이번에는 두었다.

## 5. 공유 서버 — 첫 출시에서는 꺼져 있음, 켜기 전 보완

확인한 좋은 점: 코드·토큰은 해시로만 저장하고 시간 일정 비교, 코드 48비트·10분 만료·참여 시 상대 승인과
확인 문구, Origin 검사, 요청 본문 32KB 상한, IP·방별 요청 제한, 받은 기록·사진은 형식과 해시를 검사한다.

공유를 켜기 전에 할 일:

1. 요청 제한이 소켓 IP 기준이라 프록시 뒤에 두면 모든 사용자가 한 IP로 묶인다. 배포 구조에 맞게 신뢰할
   프록시 헤더를 정해야 한다.
2. 전체 방 2000개 상한은 여러 IP에서 방을 만들면 다른 사용자가 공유를 못 하게 막을 수 있다.
3. TURN 비밀은 서버 환경 변수에만 둔다.

## 6. 의존성 — 조치함

- 점검 전: 12건(심각 2, 높음 5, 보통 5). 앱에 들어가는 패키지 중에는 `react-router` 7.18.2(높음, 예전
  Supabase 화면에서만 사용)와 빌드 도구 `vite`(심각, Windows 개발 서버의 편집기 열기 기능)가 있었다.
- `npm audit fix` 후 `react-router` 7.18.8, `vite` 8.4.5. **앱 의존성 취약점 0건**(`npm audit --omit=dev`).
- 남은 6건은 모두 `@capacitor/cli`(빌드 도구)가 쓰는 `tar`·`plist`·`glob`·`minimatch`다. 우리 프로젝트
  파일만 다루므로 영향이 작고, 자동 수정안은 Capacitor를 0.0.113으로 내리는 잘못된 안이라 적용하지 않았다.
  Capacitor CLI 새 버전이 나오면 올린다.

## 남은 위험(설계상 선택)

- 기기 안 SQLite는 암호화하지 않는다. 앱 전용 저장소라 다른 앱은 못 읽지만, 루팅된 기기나 잠금이 풀린
  기기를 가진 사람은 읽을 수 있다. 처리방침에 맞게 적혀 있다.
- 스크립트 출처를 제한하는 전체 CSP는 아직 없다. 지금은 외부 스크립트를 싣지 않지만, 광고 SDK를 넣을 때
  출처 목록과 함께 정하는 편이 안전하다.

## 확인한 검사

`tsc -b`, `lint`(기존 경고 1건), `build`, `test:local` 18개, `test:sharing` 8개, `test:line-map` 10개,
`test:design` 3개, `android:apk` 후 `test:android` 8개 — 의존성 수정 뒤 모두 통과.
