# 현재 진행 현황 — 2026-12-22

기능 구현은 끝났고 출시 준비와 UI 전면 개편이 남아 있다. 12-21에 지도 중심 UI 시안(`design/proposal.html`)을 확정했고, 12-22에 1단계(토큰·다크 모드), 2단계(2·3호선 정돈 노선도), 3단계(화면 골격 분리·전체 화면 지도·노선 칩·역 시트·사진 핀·첫 사용 카드), 4단계(기록 탭 목록/사진 보기·전체 화면 상세·수정·확인 대화상자·뒤로가기 처리), 5단계(내 정보 재배치·확인 대화상자), 6단계 중 브라우저 부분(통합 테스트 16개, 4개 폭 × 라이트·다크 시각 점검, 방문 역 133곳 성능 점검, 결함 2건 수정)을 적용했다. Android 에뮬레이터 검증(`test:android` 7개)도 개발 PC에서 통과했다. 남은 것은 실기기 확인과 7단계(나머지 노선 정돈). `develop`(`7328435`) 기준 `feat/ui-redesign` 브랜치에서 0단계 기준선 검사를 통과했다(tsc, lint, build, line-map:check, test:line-map, test:sharing, test:local 12개).

- [UI 개편 적용 계획](UI-REDESIGN-PLAN-2026-12-21.md)
- [출시 체크리스트](LAUNCH-CHECKLIST-2026-10-26.md)
- [기술 구성과 출시 준비](TECHNOLOGY-AND-LAUNCH-2026-11-19.md)

---

## 2026-11-17 출시 준비 현황

PR #4에 최신 기기 저장 커밋 `c1f5a4a`를 반영하고 Application checks 전체 통과 후 `develop`에 병합했다(병합 커밋 `cd7aef8`). JDK 21·Android SDK를 준비하고 디버그 APK·출시 서명 APK·AAB 빌드를 완료했다. APK 서명과 ZIP/64비트 ELF의 16KB 정렬, AAB 서명을 검증했다. PR #6의 Android 빌드와 Application checks도 통과했다. 새 앱의 업로드 키는 저장소 밖에 보관한다. 가상 Android 검증 7개를 통과했다. 실제 두 휴대폰 검증·운영 공유 서버·개인정보/지원 안내·광고·스토어 제출은 남아 있다.

- [Android 빌드·서명·실기기 점검](ANDROID-RELEASE.md)
- [실기기 검증 항목과 대기 상태](ANDROID-DEVICE-QA.md)
- Android 35 에뮬레이터와 Chromium 상대를 이용한 7개 검증이 통과했다. SQLite/사진 저장·재시작·덮어 설치·암호화 백업/복원·WebRTC 공유·연결 해제 후 독립 작성을 확인했다. 첫 실행 시 사진 테이블이 생성되지 않는 Android 오류도 수정했다. [검증 결과](https://github.com/nemo9nemo/dongne-baljachwi/actions/runs/44104286386). OS 사진 선택기, 외부 백업 보관과 실제 두 휴대폰·다른 통신망은 별도 검증이 필요하다.
- [최신 기능 CI](https://github.com/nemo9nemo/dongne-baljachwi/actions/runs/44097183503)

## 운영 공유 서버 배포 준비

공유 서버 전용 Docker 이미지, Railway 단일 프로세스/상태 확인 설정과 영구 볼륨 실행 경로를 준비했다. 실제 컨테이너의 Origin·코드 승인, 재시작 뒤 승인 상태 보존, 해제 뒤 재시작/상대 통지 검증 3개와 기존 공유 서버 회귀 8개를 통과했다. [컨테이너 CI](https://github.com/nemo9nemo/dongne-baljachwi/actions/runs/44102302118)도 통과했다. Railway 계정 연결은 아직 확인되지 않았으며 운영 서비스·HTTPS 주소·유료 플랜을 생성하지 않았다. 계정 연결 후 적용 플랜과 남은 크레딧을 확인하고 영구 볼륨·공개 도메인·앱 연결을 검증한다.

- [배포 파일·설정·요금·남은 완료 기준](SHARING-DEPLOY.md)

## 2026-10-20 기기 저장 구현

기본 실제 앱을 로그인 없는 기기 저장 모드로 전환했다. 기록·사진 CRUD, 암호화 백업/복원, 1:1 코드 승인과 실제 WebRTC 공유, 연결 해제 후 각자 개인 맵 전환을 구현했다. 브라우저 통합 12개와 연결 서버 검사 8개를 통과했다. Android 프로젝트와 네이티브 저장 경로도 추가했으며 APK/AAB 빌드·실기기 검증·운영 연결 서버 배포·광고 연동은 남아 있다.

- [현재 구현·검증·실행 방법](IMPLEMENTATION-2026-10-20.md)
- [기기 공유·개인 맵 전환 계약](specs/17-device-sharing-and-personal-fork.md)

## 2026-10-19 서버 기반 구현 이력

노선도 1차 개선과 저장 안정성 D01–D04를 보존하고, 개인 공간·운영 정리 코드·조회 복구·검색·연월 이동·작성 편의 D05–D15를 로컬에 통합했다. 기존 공동 기록은 이동/복사하지 않는다. 실제 운영 적용은 Supabase 연결 확인 후 진행해야 한다.

- [당시 구현·검증·운영 상태](IMPLEMENTATION-2026-10-19.md)
- [개인 공간·검색 계약](specs/16-personal-spaces-and-search.md)
- [디자인 목업](../design/mockup.html)
- D16–D21 선택 기능은 후속 백로그다.

아래 진행률·완료 표는 2026-08-28 당시의 이력이며 현재 전체 완료율로 사용하지 않는다.


---

2026-08-28 당시 진행률·완료 표는 [archive/PROGRESS-2026-08.md](archive/PROGRESS-2026-08.md)로 옮겼다. 현재 전체 완료율로 사용하지 않는다.
